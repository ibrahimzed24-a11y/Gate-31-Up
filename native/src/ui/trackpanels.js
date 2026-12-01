// DOM version of the ui-arranger panels (patches 4 and 5). All logic and wording come from the pure view-models in lib/panels (model.ts, editModel.ts);
// this file only builds elements. Text is always set with textContent: analyzer and file-tag strings never become HTML.
import { genreView, gridView, cueRow, latencyView, snapshotFromContext, mixPlanView } from '../lib/panels/model';
import { CUE_TYPES, addCueAtPlayhead, moveCueByMs, moveCueByBeats, relabelCue, removeCue, nudgeGridMs, setDownbeatAt, setBeatsPerBar, unlockGrid, gridLockText } from '../lib/panels/editModel';

const h = (tag, props = {}, kids = []) => { const e = document.createElement(tag); for (const [k, v] of Object.entries(props)) { if (k === 'text') e.textContent = v; else if (k === 'onclick' || k === 'onchange') e[k] = v; else e.setAttribute(k, v); } for (const c of [].concat(kids)) if (c) e.append(c); return e; };
const rows = (r) => h('dl', { class: 'pdl' }, r.flatMap(([k, v]) => [h('dt', { text: k }), h('dd', { text: v })]));
const sec = (title, ...kids) => h('section', { class: 'panel' }, [h('h5', { text: title }), ...kids]);
const btn = (label, fn, aria) => h('button', Object.assign({ type: 'button', class: 'tiny', text: label, onclick: fn }, aria ? { 'aria-label': aria } : {}));

/** ctx: { lib, d, playheadLibSample(), onChange() }  (lib is the renderer's Library; positions are integer samples at the library rate) */
export function renderDeckPanels(root, { lib, d, playheadLibSample, onChange }) {
  root.replaceChildren();
  const t = d.libId && lib.get(d.libId);
  if (!t) { root.append(h('p', { class: 'dim', text: 'No track in the library yet.' })); return; }
  const o = t.analysis || d.analysis;
  let msg = null;
  const go = (r) => { msg = r; if (r.ok) onChange(); else renderDeckPanels(root, { lib, d, playheadLibSample, onChange }); };
  const status = () => msg && h('p', { class: 'dim', role: 'status', text: (msg.ok ? '' : 'Not done: ') + msg.message });

  if (o) {
    const g = genreView(o);
    root.append(sec('GENRE', g.primary === null ? h('p', { class: 'dim', text: g.note }) : rows([['Primary', `${g.primary} (${g.confidence})`], ['Secondary', g.secondary], ['Subgenres', g.subgenres], ['Characteristics', g.characteristics], ['Evidence', g.evidence.join('; ')], ['Note', g.note || '']])));
    const gv = gridView(o);
    root.append(sec('BEAT GRID: ' + gv.status.toUpperCase(), h('ul', {}, gv.lines.map((l) => h('li', { text: l })))));
  } else root.append(sec('GENRE AND BEAT GRID', h('p', { class: 'dim', text: 'Not analysed.' })));

  // cue list and edit controls
  const snap = h('input', { type: 'checkbox', id: 'snap' + d.i }); snap.checked = d.snapCue !== false; snap.onchange = () => { d.snapCue = snap.checked; };
  root.append(sec('EDIT CUES',
    h('div', { class: 'row' }, [btn('ADD CUE AT PLAYHEAD', () => go(addCueAtPlayhead(lib, d.libId, playheadLibSample(), 'user', snap.checked))), h('label', {}, [snap, ' snap to beat'])]),
    t.cues.length === 0 ? h('p', { class: 'dim', text: 'No cues yet.' }) : h('ul', {}, t.cues.map((c) => {
      const typeSel = h('select', { 'aria-label': `Type of ${c.cueId}` }, [...new Set([c.type, ...CUE_TYPES])].map((x) => h('option', { text: x }))); typeSel.value = c.type; typeSel.onchange = () => go(relabelCue(lib, d.libId, c.cueId, { type: typeSel.value }));
      return h('li', {}, [h('span', { text: cueRow({ ...c, phrasePosition: null }) + (c.meta && c.meta.origin === 'manual' ? ' (yours)' : '') }),
        btn('-1 beat', () => go(moveCueByBeats(lib, d.libId, c.cueId, -1)), `Move ${c.cueId} one beat earlier`), btn('+1 beat', () => go(moveCueByBeats(lib, d.libId, c.cueId, 1)), `Move ${c.cueId} one beat later`),
        btn('-1 ms', () => go(moveCueByMs(lib, d.libId, c.cueId, -1)), `Move ${c.cueId} 1 ms earlier`), btn('+1 ms', () => go(moveCueByMs(lib, d.libId, c.cueId, 1)), `Move ${c.cueId} 1 ms later`),
        typeSel, btn('DELETE', () => go(removeCue(lib, d.libId, c.cueId)), `Delete ${c.cueId}`)]);
    })), status()));
  // grid edit
  root.append(sec('EDIT BEAT GRID', h('p', { class: 'dim', text: gridLockText(t) }),
    h('div', { class: 'row' }, [...[-10, -1, 1, 10].map((x) => btn((x > 0 ? '+' : '') + x + ' ms', () => go(nudgeGridMs(lib, d.libId, x)), `Move the grid ${x} ms`)), btn('BAR 1 AT PLAYHEAD', () => go(setDownbeatAt(lib, d.libId, playheadLibSample()))),
      ...[3, 4, 6].map((n) => btn(n + '/4', () => go(setBeatsPerBar(lib, d.libId, n)))), (() => { const b = btn('UNLOCK', () => go(unlockGrid(lib, d.libId))); b.disabled = !t.gridLockedByUser; return b; })()]), status()));
}

export function renderLatency(root, ctx, extra) {
  const s = Object.assign(snapshotFromContext(ctx), { bufferFrames: 128, underruns: extra.gaps, userOffsetMs: 0 });
  const v = latencyView(s); root.replaceChildren(sec('AUDIO LATENCY', rows(v.rows), h('p', { class: 'dim', text: `Status: ${v.status}. Underruns are gaps in the audio clock seen by the engine (dropped blocks); slow-but-on-time callbacks are not counted.` })));
  return v;
}
export function renderMixPlan(root, plan, nameA, nameB) {
  if (!plan.ok) { root.replaceChildren(sec('MIX PLAN', h('p', { text: 'Refused: ' + plan.reason }))); return; }
  const v = mixPlanView(plan, nameA, nameB);
  root.replaceChildren(sec('MIX PLAN', rows(v.fields), ...v.warnings.map((w) => h('p', { class: 'dim', role: 'status', text: w }))));
}
