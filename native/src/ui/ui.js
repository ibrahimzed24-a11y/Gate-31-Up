'use strict';
// Gate 31 two-deck window. Real values only: every number shown is read from the decoded audio, the analyzer, the planner or the audio worklet.
import { planMix64FromAudio, toSchedule } from '../lib/mix';
import { BeatMap, makeBeatLoop } from '../lib/loops';
import { makeCue, convertSamples } from '../engine/cues';
import { library as libMod } from '../../vendor/g31-loops-library.js';
import { renderDeckPanels, renderLatency, renderMixPlan } from './trackpanels';
import { driftInit, driftStep } from '../lib/mix/drift';
import * as loopsLib from '../lib/loops';
import { createLoopController } from '../loop-ui';
import { buildTransition } from './transition';

const ANALYSIS_SR = 22050, $ = (id) => document.getElementById(id);
const E2E = new URLSearchParams(location.search).has('e2e');
let L = null, saveTimer = null, lastGaps = 0, ctx, mixer, analyzer = null, drift = driftInit(), lastDriftAt = 0, pending = false, lastState = null, e2eSeconds = 0;
const decks = [0, 1].map((i) => ({ i, name: ['A', 'B'][i], mono: null, rate: 0, analysis: null, report: '', map: null, cues: [null, null, null, null], loop: null, file: null, peaks: null }));
const log = (m) => { $('log').textContent = m; };

async function loadAnalyzer() {
  const src = await window.g31.analyzerSource(); if (!src) return null;
  const mod = { exports: {} }; new Function('module', 'exports', src)(mod, mod.exports); return mod.exports;
}
async function startAudio() {
  ctx = E2E ? new OfflineAudioContext(2, Math.ceil(48000 * e2eSeconds), 48000) : new AudioContext({ latencyHint: 'interactive' });
  if (!E2E) { ctx.resume().catch(() => {}); ctx.onstatechange = () => updateLatency(); }
  mixer = new G31Mixer(ctx); await mixer.init('engine/mixer-worklet.js'); mixer.setSplit(false);
  analyzer = await loadAnalyzer(); updateLatency();
}
function updateLatency() { if (!ctx) return; renderLatency($('lat'), ctx, { gaps: lastGaps }); }
const fmt = (s) => { const m = Math.floor(s / 60); return `${m}:${(s - m * 60).toFixed(1).padStart(4, '0')}`; };

const libSaveNow = async () => { if (!L) return; const r = await window.g31.libSave(L.toJSON()); if (!r.ok) log('Library not saved: ' + r.reason); };
const libCommit = () => { clearTimeout(saveTimer); saveTimer = setTimeout(libSaveNow, 150); };
function cuesFromLib(d) {
  d.cues = [null, null, null, null]; const t = L && L.get(d.libId); if (!t) return;
  for (const c of t.cues) { const n = /^hc(\d)$/.exec(c.cueId); if (n && +n[1] >= 1 && +n[1] <= 4) d.cues[+n[1] - 1] = Object.assign({}, c, { samplePosition: convertSamples(c.samplePosition, c.sampleRate, d.rate), sampleRate: d.rate }); }
}
/** after any library edit: take cues and grid back from the library so the waveform, the loop snapping and the planner use the edited values */
function afterEdit(d) {
  const t = L.get(d.libId); cuesFromLib(d);
  if (t && t.analysis && d.analysis) { d.analysis.beatgrid = JSON.parse(JSON.stringify(t.analysis.beatgrid)); const g = d.analysis.beatgrid.value; if (g && g.beatsSamples.length >= 2) d.map = new BeatMap(g.beatsSamples.map((x) => convertSamples(x, ANALYSIS_SR, d.rate)), d.rate); }
  libCommit(); render(d.i); showPanels(d);
}
function showPanels(d) { renderDeckPanels($('tp' + d.i), { lib: L, d, playheadLibSample: () => Math.max(0, Math.min(d.m22.length - 1, convertSamples(Math.round(d.pos || 0), d.rate, ANALYSIS_SR))), onChange: () => afterEdit(d) }); }
async function loadDeck(i, file) {
  const d = decks[i]; log(`Deck ${d.name}: decoding ${file.name} ...`);
  const bytes = file.bytes; d.libId = `${file.name}:${bytes.byteLength}`; const ab = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
  const dec = await ctx.decodeAudioData(ab);
  d.rate = dec.sampleRate; d.file = { name: file.name, size: bytes.byteLength };
  const ch = dec.numberOfChannels, mono = new Float32Array(dec.length);
  for (let c = 0; c < ch; c++) { const x = dec.getChannelData(c); for (let k = 0; k < mono.length; k++) mono[k] += x[k] / ch; }
  d.mono = mono; d.duration = dec.duration;
  // analysis input: mono 22050 Hz
  const off = new OfflineAudioContext(1, Math.ceil(dec.duration * ANALYSIS_SR), ANALYSIS_SR), src = off.createBufferSource(); src.buffer = dec; src.connect(off.destination); src.start();
  const m22 = (await off.startRendering()).getChannelData(0);
  d.m22 = m22; d.analysis = null; d.map = null; d.report = 'Analyzer not available.';
  if (analyzer && analyzer.analyzeFile) {
    const t0 = performance.now(); d.analysis = await analyzer.analyzeFile(m22, ANALYSIS_SR, file.name);
    d.report = analyzer.generateAnalysisReport(d.analysis) + `\n(analysis ${(performance.now() - t0).toFixed(0)} ms)`;
    const g = d.analysis.beatgrid && d.analysis.beatgrid.value;
    if (g && g.beatsSamples.length >= 2) d.map = new BeatMap(g.beatsSamples.map((s) => convertSamples(s, ANALYSIS_SR, d.rate)), d.rate);
  }
  const bpm = d.analysis && d.analysis.tempo.value ? d.analysis.tempo.value.bpm : 120, first = d.map ? d.map.beats[0] : 0;
  mixer.load(i, mono, d.rate, bpm, first);
  if (!L.get(d.libId)) L.add({ id: d.libId, file: { path: file.path || file.name, name: file.name, sizeBytes: bytes.byteLength, mtimeMs: 0 }, audio: { sampleRate: ANALYSIS_SR, durationSamples: m22.length, channels: 1 }, tags: { title: file.name } });
  if (d.analysis) { try { d.analysis.trackId = d.libId; L.setAnalysis(d.libId, JSON.parse(JSON.stringify(d.analysis))); } catch (e) { log('Library did not store the analysis: ' + e.message); } }
  cuesFromLib(d); libCommit();
  d.loop = null; setupLoops(d); d.pos = 0; computePeaks(d); render(i); showPanels(d); await mixer.sync();
  log(`Deck ${d.name}: loaded ${file.name} (${fmt(d.duration)}, ${d.rate} Hz)`);
}
function setupLoops(d) {
  const i = d.i, deck = { setLoop: (l) => mixer.setLoop(i, true, l.startSample, l.endSample), loopOff: () => mixer.setLoop(i, false), reloop: () => { const l = d.loopCtl.state().loop; if (l) { mixer.seek(i, l.startSample); mixer.setLoop(i, true, l.startSample, l.endSample); } } };
  d.loopCtl = createLoopController({ loops: loopsLib, deck, getPlayheadSample: () => d.pos || 0, getBeatMap: () => d.map, durationSamples: d.mono.length, sampleRate: d.rate, xfade: 0,
    onState: (st) => { d.loop = st.active ? st.loop : null; $('loopmsg' + i).textContent = st.error || ''; document.querySelectorAll(`#deck${i} [data-loop^="beat:"]`).forEach((el) => el.classList.toggle('on', !!(st.active && st.loop && st.loop.beats === Number(el.dataset.loop.slice(5))))); const sn = document.querySelector(`#deck${i} [data-loop="snap"]`); if (sn) sn.textContent = 'snap ' + (st.snap ? 'on' : 'off'); render(i); } });
}
function computePeaks(d) { const W = 1000, step = Math.max(1, Math.floor(d.mono.length / W)); d.peaks = new Float32Array(W * 2); for (let x = 0; x < W; x++) { let mn = 0, mx = 0; for (let k = x * step; k < (x + 1) * step && k < d.mono.length; k++) { const v = d.mono[k]; if (v < mn) mn = v; if (v > mx) mx = v; } d.peaks[2 * x] = mn; d.peaks[2 * x + 1] = mx; } }

function render(i) {
  const d = decks[i], c = $('wave' + i), g = c.getContext('2d'), W = c.width, H = c.height;
  g.fillStyle = '#0d0f12'; g.fillRect(0, 0, W, H);
  if (!d.peaks) { $('info' + i).textContent = 'No file'; return; }
  const len = d.mono.length, X = (s) => s / len * W;
  if (d.loop) { g.fillStyle = 'rgba(255,170,0,0.25)'; g.fillRect(X(d.loop.startSample), 0, X(d.loop.endSample) - X(d.loop.startSample), H); }
  g.fillStyle = '#4da3ff'; for (let x = 0; x < W; x++) { const k = Math.floor(x / W * 1000); g.fillRect(x, H / 2 + d.peaks[2 * k] * H / 2, 1, Math.max(1, (d.peaks[2 * k + 1] - d.peaks[2 * k]) * H / 2)); }
  if (d.map) { g.fillStyle = 'rgba(255,255,255,0.18)'; const b = d.map.beats; for (let k = 0; k < b.length; k += 4) g.fillRect(X(b[k]), 0, 1, H); }
  d.cues.forEach((q, n) => { if (q) { g.fillStyle = '#ff5a5a'; g.fillRect(X(q.samplePosition), 0, 2, H); g.fillText(String(n + 1), X(q.samplePosition) + 3, 10); } });
  if (d.window) { g.strokeStyle = '#7fe08a'; g.strokeRect(X(d.window[0]), 1, X(d.window[1]) - X(d.window[0]), H - 2); }
  g.fillStyle = '#fff'; g.fillRect(X(d.pos || 0), 0, 2, H);
  $('info' + i).textContent = `${d.file.name}  ${fmt((d.pos || 0) / d.rate)} / ${fmt(d.duration)}  ${d.playing ? 'PLAYING' : 'stopped'}${d.loop ? '  LOOP ' + d.loop.beats + ' beats' : ''}`;
  $('report' + i).textContent = d.report;
  d.cues.forEach((q, n) => { const b = $(`cue${i}_${n}`); b.textContent = q ? `${n + 1}  ${fmt(q.samplePosition / d.rate)}` : `${n + 1}  set`; b.classList.toggle('set', !!q); });
}
async function poll() {
  if (pending || !mixer || E2E) return; pending = true;
  try { const st = await mixer.state(); lastState = st; if (st.gaps !== lastGaps) { lastGaps = st.gaps; updateLatency(); } for (const d of decks) { d.pos = st.pos[d.i]; d.playing = st.playing[d.i]; render(d.i); } if (st.pendingStart >= 0 || (st.playing[0] && st.playing[1])) showSync(st); } finally { pending = false; }
}
function showSync(st) {
  const bm = decks[0].analysis && decks[0].analysis.tempo.value ? 60000 / decks[0].analysis.tempo.value.bpm : 500, now = performance.now();
  if (st.playing[0] && st.playing[1] && now - lastDriftAt >= bm) { lastDriftAt = now; drift = driftStep(drift, st.errBeats * bm); }
  $('sync2') && ($('sync2').textContent = `drift monitor (v4, observing only, the worklet loop does the correcting): ${drift.status}, trim ${(drift.trim * 100).toFixed(3)} %`);
  const bpmMs = decks[0].analysis && decks[0].analysis.tempo.value ? 60000 / decks[0].analysis.tempo.value.bpm : 500; $('sync').textContent = `sync: phase error ${(st.errBeats * bpmMs).toFixed(2)} ms, B speed ${st.speed[1].toFixed(4)}${st.pendingStart >= 0 ? ', B start scheduled' : ''}`; }

function transport(i) { const d = decks[i]; if (!d.mono) return; if (d.playing) { mixer.post({ type: 'pause', deck: i }); mixer.cancel(); $('tstatus').textContent = 'Transition cancelled (a deck was paused)'; } else mixer.play(i, 1, undefined); d.playing = !d.playing; render(i); }
function cueBtn(i, n, clear) {
  const d = decks[i]; if (!d.mono) return; const id = 'hc' + (n + 1), t = L.get(d.libId), has = t.cues.some((c) => c.cueId === id);
  if (clear) { if (has) L.removeCue(d.libId, id); afterEdit(d); return; }
  if (d.cues[n]) { mixer.seek(i, d.cues[n].samplePosition); d.pos = d.cues[n].samplePosition; render(i); return; }
  let p = Math.round(d.pos || 0); if (d.map && $('quant').checked) p = d.map.nearestBeatSample(p);
  // stored in the library at the analysis rate (integer samples of the audio the analyzer saw); shown at the deck rate
  try { L.addCueAt(d.libId, id, 'user', Math.min(d.m22.length - 1, convertSamples(p, d.rate, ANALYSIS_SR)), { snap: false, label: 'hot cue ' + (n + 1) }); } catch (e) { log('Cue not set: ' + e.message); return; }
  afterEdit(d);
}
function loopBtn(i, a) { const d = decks[i]; if (d.loopCtl) d.loopCtl.run(a); }
function seekClick(i, ev) { const d = decks[i]; if (!d.mono) return; const r = ev.target.getBoundingClientRect(), p = Math.round((ev.clientX - r.left) / r.width * d.mono.length); mixer.seek(i, p); d.pos = p; render(i); }

function plan() {
  const [A, B] = decks; if (!A.analysis || !B.analysis) return { ok: false, reason: 'Load and analyse both decks first' };
  return planMix64FromAudio(A.analysis, B.analysis, A.m22, B.m22);
}
function showPlanner(p) { renderMixPlan($('planner'), p, decks[0].file && decks[0].file.name, decks[1].file && decks[1].file.name); }
async function transition() {
  $('tstatus').textContent = 'Planning (rendering six leaving orders) ...'; await new Promise((r) => setTimeout(r, 30));
  const p = plan(); showPlanner(p); const ts = $('tstatus');
  if (!p.ok) { ts.textContent = 'Transition refused: ' + p.reason; return { ok: false, reason: p.reason }; }
  const sch = toSchedule(p), st = await mixer.state();
  const t = buildTransition(st, sch, p, decks[0].rate);
  if (!t.ok) { ts.textContent = 'Transition refused: ' + t.reason; return t; }
  mixer.setGrid(0, p.sync.bpmA, t.startSampleA); mixer.setGrid(1, p.sync.bpmB, t.startSampleB);
  for (const [k, deck] of [['A', 0], ['B', 1]]) for (const lane of ['low', 'mid', 'high', 'gain']) mixer.setLane(deck, lane, t.lanes[k][lane][0], t.lanes[k][lane][1]);
  mixer.startAt(1, t.startFrame, t.startSampleB, t.rateB); mixer.setSync(true, 0);
  decks[0].window = [t.startSampleA, t.startSampleA + sch.windowSamplesA * decks[0].rate / sch.sampleRate]; render(0);
  ts.textContent = `Transition scheduled: starts in ${t.secondsUntil.toFixed(1)} s (A ${fmt(t.startSampleA / decks[0].rate)}), 64 bars, B at ${t.rateB.toFixed(4)}x, A leaves by EQ cuts in order ${p.order.join(' > ')}. Warnings: ${p.warnings.join(' | ') || 'none'}. Mix sync error over the window (from grids): max ${p.sync.maxBeatErrorMs.toFixed(2)} ms.`;
  return { ok: true, t, p };
}
async function openDialog(i) { const f = await window.g31.openAudio(); if (f) await loadDeck(i, f); }

async function init() {
  document.querySelectorAll('[data-act]').forEach((b) => { const [a, i, n] = b.dataset.act.split(':'); b.onclick = () => { if (a === 'open') openDialog(+i); else if (a === 'play') transport(+i); else if (a === 'cue') cueBtn(+i, +n); else if (a === 'tr') transition(); }; b.oncontextmenu = (e) => { e.preventDefault(); if (a === 'cue') cueBtn(+i, +n, true); }; });
  document.querySelectorAll('[data-loop]').forEach((el) => { el.onclick = () => loopBtn(+el.closest('.deck').id.slice(4), el.dataset.loop); });
  const li = await window.g31.libInfo();
  try { L = li.json ? libMod.Library.fromJSON(li.json) : new libMod.Library(); } catch (e) { L = new libMod.Library(); li.error = 'library in memory only: ' + e.message; }
  $('libmsg').textContent = `Library: ${li.source}, ${li.size} tracks${li.error ? ', ERROR: ' + li.error : ''}${li.recovered && li.recovered.length ? ' | RECOVERED: ' + li.recovered.map((r) => r.reason + ' (kept as ' + r.movedTo + ')').join('; ') : ''}`;
  [0, 1].forEach((i) => { $('wave' + i).onclick = (e) => seekClick(i, e); });
  if (!E2E) { await startAudio(); setInterval(poll, 50); }
}
window.__g31 = { showPlanner, getLib: () => L, afterEdit, showPanels, libSaveNow, decks, loadDeck, transition, plan, startAudio, setE2eSeconds: (s) => { e2eSeconds = s; }, getCtx: () => ctx, getMixer: () => mixer, render, cueBtn, loopBtn, E2E };
window.__ready = init();
