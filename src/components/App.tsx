'use client';
import { xfadeFix, statusWithPin, PIN_MS, PinnedNotice } from '../engine/xfadefix';
let pinned: PinnedNotice | null = null;
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { HelpersSettings } from './HelpersSettings';
import { midi, targets, actions } from '../engine/midi';
import { perf } from '../engine/perf';
import { STATUS_LABEL } from '../engine/profile';
import { PRESETS } from '../engine/presets';
import { gridAsync } from '../engine/gridClient';
import { saveItems, loadItems, saveCrates, loadCrates, clearAll, persistInfo } from '../engine/store';
import { Engine, Deck, TrackMeta, FxType, makeDemo, LoopSlot } from '../engine/engine';
import { autoCuePoints, phrasePoints } from '../engine/autocue';
import { keyStyle, ALL_KEYS } from '../engine/keycolor';
import { GenreChip, GenreFilter, genreKey } from './GenreChip';
import { CAMELOT_KEYS, keyDeltaSemis, stepCamelot } from '../engine/setkey';
import { AutoDjTrack, autoDjOnManualTransport, pickNext, transitionSeconds } from '../engine/autodj';
import { exposeStudioDebug } from './StudioView';
import { drawBandColumn, computeBands } from '../engine/bands';
import { GRID_VERSION } from '../engine/beatgrid';
import { ArrangerView } from './ArrangerView';
import { TapTempo } from '../engine/taptempo';
import { LivePluginStrip } from './LivePluginStrip';
import { PLUGIN_DEFS, PLUGIN_ORDER, newPlugin, type PluginFire, type PluginInstance } from '../engine/plugins';
import { Tip } from './Tip';
import { Splitter, loadLayout, saveLayout } from './Splitter';
import { buildBackup, downloadBlob, restoreBackup } from '../engine/backup';
import { Headphones } from './Headphones';
import { LiveTransition } from './LiveTransition';
import { deckMix, type TransitionSnapshot } from '../engine/livetrans';
import { LiveTransitionRunner } from '../engine/livetrans';

const engine = new Engine();
if (typeof window !== 'undefined') (window as unknown as { __g31: Engine }).__g31 = engine; // debug/verification handle (read-only use)
if (typeof window !== 'undefined') (window as any).__midi = midi;
if (typeof window !== 'undefined') (window as any).__dj = engine;
if (typeof window !== 'undefined') exposeStudioDebug(engine);
type SyncMode = 'full' | 'tempo' | 'off';
type Theme = 'light' | 'dark';
import { readTags, trackLabel } from '../engine/tags';
import { genreFromTag, analyseGenre } from '../engine/genre';
import { vocalPresence } from '../engine/vocalout';
import { importPipeline } from '../engine/importpipe';
import { detectKey } from '../analysis/analysis';
const Cover = ({ m }: { m: TrackMeta }) => m.art ? <img className="g-art" src={m.art} alt="" /> : <span className="g-art g-art0" aria-hidden="true">{(m.artist || m.title || m.name || '?').trim().charAt(0).toUpperCase()}</span>;
interface Item { meta: TrackMeta; file?: File; demo?: 'house' | 'techno'; playlist: string; }
const demoBufs: Record<string, AudioBuffer> = {};
const fmt = (s: number) => { s = Math.max(0, s); const m = Math.floor(s / 60); return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`; };
const LOGO = <svg viewBox="0 0 64 64" width="30" height="30" aria-hidden><path d="M14 52V30a18 18 0 0 1 36 0v22" fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" /><rect x="24" y="30" width="4.5" height="22" rx="2.2" fill="currentColor" /><rect x="31" y="22" width="4.5" height="30" rx="2.2" fill="var(--accent)" /><rect x="38" y="34" width="4.5" height="18" rx="2.2" fill="currentColor" /></svg>;

function Wave({ deck, snap, idx }: { deck: () => Deck | null; snap?: () => TransitionSnapshot | null; idx?: 0 | 1 }) {
    const zoom = useRef<HTMLCanvasElement>(null), over = useRef<HTMLCanvasElement>(null);
    // view: free scroll + zoom. While Follow is on the view centres on the playhead; a manual scroll turns it off until "Follow" is pressed again.
    const view = useRef({ follow: true, center: 0, span: 8 }); const [follow, setFollowUi] = useState(true);
    const setFollow = (v: boolean) => { view.current.follow = v; setFollowUi(v); };
    useEffect(() => {
        let raf = 0; let colors: { t: number; wave: string; ink: string; accent: string } | null = null; let ovCache: { key: unknown; w: number; h: number; wave: string; ink: string; cv: HTMLCanvasElement } | null = null;
        const draw = () => {
            raf = requestAnimationFrame(draw);
            const d = deck(), m = d && d.meta;
            for (const cv of [zoom.current, over.current]) if (cv) { const w = cv.clientWidth, h = cv.clientHeight, dpr = window.devicePixelRatio || 1; if (cv.width !== Math.floor(w * dpr)) { cv.width = Math.floor(w * dpr); cv.height = Math.floor(h * dpr); } }
            const z = zoom.current, o = over.current; if (!z || !o) return;
            const nowMs = performance.now(); if (!colors || nowMs - colors.t > 500) { const cs = getComputedStyle(z); colors = { t: nowMs, wave: cs.getPropertyValue('--wave').trim() || '#4a525e', ink: cs.getPropertyValue('--ink').trim() || '#333', accent: cs.getPropertyValue('--accent').trim() || '#4FC8F0' }; }
            const { wave, ink, accent } = colors;
            const zc = z.getContext('2d')!, oc = o.getContext('2d')!;
            zc.clearRect(0, 0, z.width, z.height); oc.clearRect(0, 0, o.width, o.height);
            if (!d || !m) return;
            const pp = d.pos(), hi = m.hi, span = view.current.span, W = z.width, H = z.height, mid = H / 2;
            if (view.current.follow) view.current.center = pp; view.current.center = Math.max(0, Math.min(m.duration, view.current.center));
            const p = view.current.center, phx = ((pp - p) / span + 0.5) * W;
            zc.fillStyle = wave;
            const bd = m.bands;
            // band heights follow what the deck is really doing right now: EQ and kills, the filter, and channel x crossfader level (so manual moves and auto transitions both show)
            const mx = deckMix(d), db = (v: number) => Math.pow(10, v / 20);
            let gn: [number, number, number] = [db(mx.eqDb.low), db(mx.eqDb.mid), db(mx.eqDb.high)];
            if (mx.filterHz !== null) { const f = mx.filterHz, c = (v: number) => Math.max(0, Math.min(1, v));
                if (d.filt.type === 'lowpass') gn = [gn[0], gn[1] * c(f / 2500), gn[2] * c(f / 8000) ** 2];
                else if (d.filt.type === 'highpass') gn = [gn[0] * c(120 / f) ** 2, gn[1] * c(1000 / f), gn[2]]; }
            const sn = snap ? snap() : null;
            if (sn && idx !== undefined) { const OW = o.width, OH = o.height, inv = sn.from === idx ? 'out' : 'in', bh = Math.max(3, Math.round(OH * 0.18));
                oc.globalAlpha = 0.25; oc.fillStyle = ink; oc.fillRect(0, OH - bh, OW, bh); oc.globalAlpha = 0.95; oc.fillStyle = accent;
                oc.fillRect(0, OH - bh, OW * (sn.phase === 'running' ? sn.progress : 0), bh);
                oc.font = `${Math.round(10 * (window.devicePixelRatio || 1))}px sans-serif`; oc.fillText(sn.phase === 'armed' ? `transition ${inv} in ${Math.max(0, sn.secondsToStart).toFixed(1)}s` : `transition ${inv} ${Math.round(sn.progress * 100)}%`, 6, OH - bh - 4); oc.globalAlpha = 1; }
            const lvl = Math.min(1, Math.max(0, mx.gain / 0.9)) ** 0.5; gn = [gn[0] * lvl, gn[1] * lvl, gn[2] * lvl];
            for (let x = 0; x < W; x += 2) { const t = p + ((x / W) - 0.5) * span, i = Math.floor(t * 100); if (i < 0 || i >= hi.length) continue; zc.globalAlpha = x < phx ? 0.55 : 1;
                if (bd && i < bd.low.length) drawBandColumn(zc, x, 2, mid, mid * 0.95, [bd.low[i], bd.mid[i], bd.high[i]], gn); else { const a = Math.max(1, hi[i] * mid * 0.95); zc.fillRect(x, mid - a, 1.6, a * 2); } }
            zc.globalAlpha = 1;
            const bl = d.beatLen();
            const ev = m.grid?.beat_events;
            if (ev && ev.length > 1) {
                let lo = 0, hi2 = ev.length; while (lo < hi2) { const q = (lo + hi2) >> 1; if (ev[q].time_seconds < p - span / 2) lo = q + 1; else hi2 = q; }
                zc.font = `${Math.round(10 * (window.devicePixelRatio || 1))}px sans-serif`;
                for (let k = lo; k < ev.length && ev[k].time_seconds <= p + span / 2; k++) {
                    const b = ev[k], x = ((b.time_seconds - p) / span + 0.5) * W, bar = b.beat_in_bar === 1, bw = Math.max(1, Math.round(W / 700));
                    zc.globalAlpha = bar ? 0.95 : 0.55; zc.fillStyle = bar ? accent : ink; zc.fillRect(x - (bar ? bw : bw / 2), bar ? 0 : H * 0.12, bar ? bw * 2 : bw, bar ? H : H * 0.76);
                    if (bar) { zc.globalAlpha = 0.9; zc.fillStyle = accent; zc.fillText(String(b.bar_index + 1), x + bw * 3, H * 0.12); }
                }
                zc.globalAlpha = 1;
            } else if (bl) { const k0 = Math.ceil((p - span / 2 - m.firstBeat) / bl), k1 = Math.floor((p + span / 2 - m.firstBeat) / bl); for (let k = k0; k <= k1; k++) { const t = m.firstBeat + k * bl, x = ((t - p) / span + 0.5) * W; zc.globalAlpha = k % 4 === 0 ? 0.8 : 0.45; zc.fillStyle = k % 4 === 0 ? accent : ink; zc.fillRect(x, 0, k % 4 === 0 ? 2 : 1, H); } zc.globalAlpha = 1; }
            if (d.loop.on) { const x1 = ((d.loop.start - p) / span + 0.5) * W, x2 = ((d.loop.end - p) / span + 0.5) * W; zc.fillStyle = 'rgba(255,176,32,.22)'; zc.fillRect(x1, 0, x2 - x1, H); }
            for (const c of d.phraseCues()) { const x = ((c.t - p) / span + 0.5) * W; if (x < -2 || x > W + 2) continue; zc.fillStyle = 'rgba(255,255,255,.9)'; zc.fillRect(x - 1, 0, 3, H * 0.6); zc.fillStyle = 'rgba(0,0,0,.55)'; zc.fillRect(x + 2, 0, 22, 12); zc.fillStyle = '#fff'; zc.font = 'bold 10px sans-serif'; zc.fillText(String(c.bar), x + 4, 10); }
            d.cues.forEach((c, i) => { if (c === null) return; const x = ((c - p) / span + 0.5) * W; zc.fillStyle = ['#ff5470', '#ffb020', '#34d399', accent][i]; zc.fillRect(x, 0, 3, H); });
            zc.fillStyle = accent; if (phx > -4 && phx < W + 4) zc.fillRect(phx - 1, 0, 2, H);
            const OW = o.width, OH = o.height;
            // the overview (whole-track waveform + bar ticks) only changes with the track or the canvas size, so it is drawn once into a cache and blitted per frame
            if (!ovCache || ovCache.key !== m || ovCache.w !== OW || ovCache.h !== OH || ovCache.wave !== wave || ovCache.ink !== ink) {
                const cv = document.createElement('canvas'); cv.width = OW; cv.height = OH; const bc = cv.getContext('2d')!;
                if (ev && ev.length > 1) { bc.fillStyle = ink; bc.globalAlpha = 0.28; for (const b of ev) if (b.beat_in_bar === 1 && b.bar_index % 4 === 0) bc.fillRect((b.time_seconds / m.duration) * OW, 0, 1, OH * 0.22); }
                const per = hi.length / OW; bc.fillStyle = wave; bc.globalAlpha = .7;
                for (let x = 0; x < OW; x++) { let mx = 0; const s0 = Math.floor(x * per), e = Math.max(s0 + 1, Math.floor((x + 1) * per)); for (let i = s0; i < e; i += Math.max(1, Math.floor((e - s0) / 4))) mx = Math.max(mx, hi[i] || 0); const a = Math.max(1, mx * OH * 0.48); bc.fillRect(x, OH / 2 - a, 1, a * 2); }
                ovCache = { key: m, w: OW, h: OH, wave, ink, cv };
            }
            oc.globalAlpha = 1; oc.drawImage(ovCache.cv, 0, 0); oc.fillStyle = accent; oc.fillRect((pp / m.duration) * OW - 1, 0, 2, OH);
            if (!view.current.follow) { oc.globalAlpha = 0.9; oc.strokeStyle = accent; oc.lineWidth = Math.max(1, OH * 0.06); const vx0 = ((p - span / 2) / m.duration) * OW, vx1 = ((p + span / 2) / m.duration) * OW; oc.strokeRect(vx0, 1, Math.max(3, vx1 - vx0), OH - 2); oc.globalAlpha = 1; }
        };
        raf = requestAnimationFrame(draw); return () => cancelAnimationFrame(raf);
    }, [deck]);
    const seek = (e: React.PointerEvent) => { const d = deck(); if (!d || !d.meta) return; const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); d.seek(((e.clientX - r.left) / r.width) * d.meta.duration); };
    const ptrs = useRef(new Map<number, { x: number }>()); const pinch = useRef<{ d: number; span: number } | null>(null);
    const manual = (sec: number) => { const d = deck(); if (!d || !d.meta) return; const v = view.current; if (v.follow) { v.follow = false; v.center = d.pos(); setFollowUi(false); } v.center = Math.max(0, Math.min(d.meta.duration, v.center + sec)); };
    const zoomBy = (f: number) => { const v = view.current; v.span = Math.max(1.5, Math.min(90, v.span * f)); };
    useEffect(() => {
        const el = zoom.current; if (!el) return;
        const onWheel = (e: WheelEvent) => { e.preventDefault(); const v = view.current;
            if (e.ctrlKey || e.metaKey) { zoomBy(Math.exp(e.deltaY * 0.01)); return; }
            const dx = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY; manual((dx / Math.max(1, el.clientWidth)) * v.span); };
        el.addEventListener('wheel', onWheel, { passive: false }); return () => el.removeEventListener('wheel', onWheel);
    }, [deck]);
    const zDown = (e: React.PointerEvent<HTMLCanvasElement>) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); ptrs.current.set(e.pointerId, { x: e.clientX }); if (ptrs.current.size === 2) { const [a, b] = [...ptrs.current.values()]; pinch.current = { d: Math.abs(a.x - b.x) || 1, span: view.current.span }; } };
    const zMove = (e: React.PointerEvent<HTMLCanvasElement>) => { const pt = ptrs.current.get(e.pointerId); if (!pt) return; const w = e.currentTarget.clientWidth || 1;
        if (ptrs.current.size === 2 && pinch.current) { pt.x = e.clientX; const [a, b] = [...ptrs.current.values()]; const dist = Math.abs(a.x - b.x) || 1; view.current.span = Math.max(1.5, Math.min(90, pinch.current.span * (pinch.current.d / dist))); return; }
        const dx = e.clientX - pt.x; pt.x = e.clientX; if (dx) manual((-dx / w) * view.current.span); };
    const zUp = (e: React.PointerEvent<HTMLCanvasElement>) => { ptrs.current.delete(e.pointerId); if (ptrs.current.size < 2) pinch.current = null; };
    return <div className="g-wave"><canvas ref={zoom} className="g-zoom" style={{ touchAction: 'pan-y' }} onPointerDown={zDown} onPointerMove={zMove} onPointerUp={zUp} onPointerCancel={zUp} aria-label="Waveform: drag or scroll sideways to look around, pinch or Ctrl+scroll to zoom" /><canvas ref={over} className="g-over" onPointerDown={seek} aria-label="Track overview, tap to seek" />
        <div className="g-wctl" role="group" aria-label="Waveform view"><button type="button" className="g-btn tiny" aria-label="Zoom out" onClick={() => zoomBy(1.4)}>−</button><button type="button" className="g-btn tiny" aria-label="Zoom in" onClick={() => zoomBy(1 / 1.4)}>+</button>
            <button type="button" className={'g-btn tiny' + (follow ? ' on' : '')} aria-pressed={follow} onClick={() => setFollow(!follow)}>{follow ? 'Following' : 'Follow'}</button>{!follow && <span className="g-wnote">Free view. Press Follow to jump back to the music.</span>}</div></div>;
}

function LoopBar({ slot }: { slot?: LoopSlot }) {
    const r = useRef<HTMLDivElement>(null);
    useEffect(() => { let id = 0; const t = () => { if (r.current && slot) { const pr = slot.playing ? slot.progress() : 0; r.current.style.width = pr * 100 + '%'; r.current.style.opacity = slot.armed ? '.3' : '1'; } id = requestAnimationFrame(t); }; id = requestAnimationFrame(t); return () => cancelAnimationFrame(id); }, [slot]);
    return <div className="g-lbar"><div ref={r} /></div>;
}

// Rotary knob: drag up/down or use arrow keys. Double tap resets.
function Knob({ label, min, max, value, onChange, reset, fmtv, mid }: { mid?: string; label: string; min: number; max: number; value: number; onChange: (v: number) => void; reset: number; fmtv?: (v: number) => string }) {
    const drag = useRef<{ y: number; v: number } | null>(null); const mp = useMap(mid, label, min, max, onChange); // Knob drag
    const norm = (value - min) / (max - min), ang = -135 + norm * 270;
    const set = (v: number) => onChange(Math.max(min, Math.min(max, v)));
    return <div className={'g-knobwrap' + mp.cls} onClickCapture={mp.pick}><div className="g-knob" role="slider" tabIndex={0} aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={Math.round(value * 10) / 10}
        onPointerDown={(e) => { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); drag.current = { y: e.clientY, v: value }; }}
        onPointerMove={(e) => { if (drag.current) set(drag.current.v + ((drag.current.y - e.clientY) / 150) * (max - min)); }}
        onPointerUp={() => { drag.current = null; }} onDoubleClick={() => onChange(reset)}
        onKeyDown={(e) => { const st = (max - min) / 20; if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { set(value + st); e.preventDefault(); } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { set(value - st); e.preventDefault(); } else if (e.key === 'Home') onChange(reset); }}>
        <i className="g-ticks" /><i className="g-cap" style={{ transform: `rotate(${ang}deg)` }}><b /></i></div><span className="g-klabel">{label}</span><span className="g-kval">{fmtv ? fmtv(value) : ''}</span></div>;
}

function useMap(id: string | undefined, label: string, min: number, max: number, onChange: (v: number) => void) {
    const cb = useRef(onChange); cb.current = onChange; const [, f] = useState(0);
    useEffect(() => { if (!id) return; targets.set(id, { label, apply: (n) => cb.current(min + n * (max - min)) }); const s = () => f((x) => x + 1); midi.subs.add(s); return () => { midi.subs.delete(s); targets.delete(id); }; }, [id, label, min, max]);
    const learn = !!id && midi.learning; const bound = !!id && Object.values(midi.map).includes(id);
    return { cls: (learn ? ' learn' : '') + (bound ? ' bound' : '') + (learn && midi.armed === id ? ' armed' : ''), pick: (e: React.SyntheticEvent) => { if (learn) { e.preventDefault(); e.stopPropagation(); midi.armed = id!; midi.emit(); } } };
}

function MiniSlider({ mid, label, value, onChange }: { mid?: string; label: string; value: number; onChange: (v: number) => void }) {
    const mp = useMap(mid, label, 0, 1, onChange);
    return <input type="range" className={'g-lvol' + mp.cls} onClickCapture={mp.pick} min={0} max={1} step={0.01} value={value} aria-label={label} onChange={(e) => onChange(parseFloat(e.target.value))} />;
}

function Fader({ label, min, max, step, value, onChange, reset, sub, mid, disabled }: { disabled?: boolean; mid?: string; label: string; min: number; max: number; step: number; value: number; onChange: (v: number) => void; reset?: number; sub?: string }) {
    const mp = useMap(mid, label, min, max, onChange);
    return <label className={'g-fader' + mp.cls} onClickCapture={mp.pick}><input type="range" disabled={disabled} min={min} max={max} step={step} value={value} aria-label={label} onChange={(e) => onChange(parseFloat(e.target.value))} onDoubleClick={() => reset !== undefined && onChange(reset)} /><span className="g-klabel">{label}</span>{sub && <span className="g-kval">{sub}</span>}</label>;
}

/** The ONE place a deck is started or stopped by the user (button, keyboard, MIDI): PLAY on a deck the crossfader has closed moves the crossfader or says why it is silent; stopping a deck while the other plays muted moves the crossfader to it. */
function toggleDeckSafe(idx: number, setStatus: (s: string) => void) {
    const x = engine.decks[idx]; if (!x || !x.meta) return;
    if (!x.playing && !x.braking) { const fx = xfadeFix(engine.xf, idx, !!engine.decks[1 - idx]?.playing); if (fx.xf !== undefined) { engine.setCrossfader(fx.xf); engine.onXf?.(fx.xf); } if (fx.notice) { pinned = { text: fx.notice, until: Date.now() + PIN_MS }; setStatus(fx.notice); } }
    const wasPlaying = x.playing; x.toggle();
    if (wasPlaying && !x.playing) { const o = engine.decks[1 - idx]; if (o?.playing) { const fo = xfadeFix(engine.xf, 1 - idx, false); if (fo.xf !== undefined) { engine.setCrossfader(fo.xf); engine.onXf?.(fo.xf); setStatus(`Deck ${'AB'[idx]} stopped: crossfader moved to deck ${'AB'[1 - idx]}, which was silent.`); } } }
}

function DeckView({ idx, bump, tick, syncMode, setStatus, saveMeta, onManualTransport }: { idx: number; bump: () => void; tick: number; syncMode: SyncMode; setStatus: (s: string) => void; saveMeta: (m: TrackMeta) => void; onManualTransport?: () => void }) {
    const d = (): Deck | null => engine.ready ? engine.decks[idx] : null;
    const dk = d(); const m = dk && dk.meta;
    const [gridOpen, setGridOpen] = useState(false); const [trim, setTrim] = useState(0); const [eq, setEq] = useState({ low: 0, mid: 0, high: 0 }); const [kill, setKill] = useState({ low: false, mid: false, high: false });
    const [filt, setFilt] = useState(0); const [vol, setVol] = useState(0.9); const [fx, setFx] = useState<FxType>('echo'); const [amt, setAmt] = useState(0); const [fxOpen, setFxOpen] = useState(false);
    const [tempo, setTempo] = useState(0); const [clr, setClr] = useState(false);
    const [, force] = useState(0); const f = () => force((n) => n + 1);
    const time = useRef<HTMLSpanElement>(null), plat = useRef<HTMLDivElement>(null);
    useEffect(() => { let raf = 0; const u = () => { raf = requestAnimationFrame(u); const x = d(); if (x && time.current) time.current.textContent = x.meta ? fmt(x.pos()) : '0:00'; if (x && plat.current) plat.current.style.setProperty('--rot', x.meta ? `${(x.pos() * 200) % 360}deg` : '0deg'); }; raf = requestAnimationFrame(u); return () => cancelAnimationFrame(raf); });
    const jogDrag = useRef<{ cx: number; cy: number; ang: number; edge: boolean } | null>(null);
    useEffect(() => { const x = d(); if (x) setTempo((x.rate - 1) * 100); }, [tick, m]);
    const other = () => engine.decks[1 - idx];
    const play = () => { const x = d(); if (!x || !x.meta) return; onManualTransport?.(); engine.init(); toggleDeckSafe(idx, setStatus); bump(); f(); };
    const doSync = () => { const x = d(); if (!x) return; (engine as any).syncs = ((engine as any).syncs || 0) + 1; if (engine.lockBpm) { setStatus('Tempo is locked to the master BPM.'); return; } const msg = x.sync(other()); setStatus(msg || `Deck ${'AB'[idx]} synced to ${(x.bpmNow).toFixed(1)} BPM`); setTempo((x.rate - 1) * 100); f(); };
    const setBand = (b: 'low' | 'mid' | 'high', v: number) => { setEq((q) => ({ ...q, [b]: v })); d()?.setEq(b, v); };
    const toggleKill = (b: 'low' | 'mid' | 'high') => { const v = !kill[b]; setKill({ ...kill, [b]: v }); d()?.setKill(b, v); };
    const loopBtn = (n: number) => { const x = d(); if (!x) return; if (x.loop.on && Math.abs(x.loop.end - x.loop.start - n * x.beatLen()) < 0.001) x.setLoop(null); else x.setLoop(n); f(); };
    const toggleSlip = () => { const x = d(); if (!x) return; x.setSlip(!x.slip); setStatus(x.slip ? `Deck ${'AB'[idx]} slip on: loops return to where the track would be.` : `Deck ${'AB'[idx]} slip off.`); f(); };
    const [brakeSec, setBrakeSec] = useState(1.5);
    const doBrake = () => { const x = d(); if (!x || !x.playing) return; onManualTransport?.(); x.onBrakeEnd = () => { f(); bump(); }; x.brake(brakeSec); f(); };
    const [jumpSize, setJumpSize] = useState(4);
    const doJump = (dir: 1 | -1) => { const x = d(); if (!x) return; const r = x.jumpBeats(dir * jumpSize); if (r) setStatus(r); f(); };
    const nudge = (dv: number) => { if (engine.lockBpm) { setStatus('Tempo is locked to the master BPM. Unlock to change it.'); return; } const v = Math.max(-16, Math.min(16, tempo + dv)); setTempo(v); d()?.setRate(1 + v / 100); f(); };
    const db = (v: number) => (v > 0 ? '+' : '') + v.toFixed(0);
    const fnRef = useRef({ play, doSync, loopBtn, f, doJump, toggleSlip, doBrake });
    fnRef.current = { play, doSync, loopBtn, f, doJump, toggleSlip, doBrake };
    useEffect(() => {
        const L = 'AB'[idx], on = (v: number) => v > 0;
        const loopLen = () => { const x = d(); return x && x.loop.on && x.beatLen() ? Math.round((x.loop.end - x.loop.start) / x.beatLen()) : 0; };
        const reg: Record<string, (v: number) => void> = {
            play: (v) => { if (on(v)) fnRef.current.play(); },
            cue: (v) => { const x = d(); if (!x) return; if (on(v)) x.cueDown(); else x.cueUp(); fnRef.current.f(); },
            sync: (v) => { if (on(v)) fnRef.current.doSync(); },
            synctempo: (v) => { if (on(v) && !engine.lockBpm) { const o = engine.decks[1 - idx]; d()?.syncTempo(o); fnRef.current.f(); } },
            syncphase: (v) => { if (on(v)) { d()?.syncPhase(engine.decks[1 - idx]); fnRef.current.f(); } },
            jog: (v) => d()?.jog(v), jogs: (v) => d()?.jog(v * 4), jogw: (v) => d()?.jog(v, true), touch: (v) => d()?.setTouch(v > 0),
            jumpback: (v) => { if (on(v)) fnRef.current.doJump(-1); }, jumpfwd: (v) => { if (on(v)) fnRef.current.doJump(1); },
            brake: (v) => { if (on(v)) fnRef.current.doBrake(); },
            slip: (v) => { if (on(v)) fnRef.current.toggleSlip(); },
            loop4: (v) => { if (on(v)) fnRef.current.loopBtn(4); },
            loophalf: (v) => { const n = loopLen(); if (on(v) && n > 1) { d()?.setLoop(n / 2); fnRef.current.f(); } },
            loopdouble: (v) => { const n = loopLen(); if (on(v) && n && n < 32) { d()?.setLoop(n * 2); fnRef.current.f(); } },
        };
        for (let k = 0; k < 4; k++) { reg['hot' + k] = (v) => { if (on(v)) { d()?.hotCue(k, false); fnRef.current.f(); } }; reg['hotclr' + k] = (v) => { if (on(v)) { d()?.hotCue(k, true); fnRef.current.f(); } }; }
        Object.entries(reg).forEach(([k, fn]) => actions.set(L + '.' + k, fn));
        return () => { Object.keys(reg).forEach((k) => actions.delete(L + '.' + k)); };
    }, [idx]);
    return <section className={'g-deck deck' + 'AB'[idx]}>
        <header className="g-dhead"><b className="g-badge">{'AB'[idx]}</b>{m?.art && <img className="g-art" src={m.art} alt="" />}
            <div className="g-title"><div className="g-name">{m ? trackLabel(m) : 'Load a track from the library'}</div>{m?.grid?.tempo.variable && <div className="g-warn" style={{ fontSize: 11 }} title={`Beats drift up to ${m.grid.tempo.max_drift_ms ?? '?'} ms from a constant tempo. SYNC, loops and transitions use one fixed tempo, so they will not stay on the beat all the way through.`}>⚠ tempo not steady</div>}<div className="g-meta">{m ? <><span>{m.camelot} · {m.key}{engine.setKey && (() => { const d = keyDeltaSemis(m.camelot, engine.setKey); return d !== null && d !== 0 ? <span className="g-keyshift" title={`Pitch-shifted ${d > 0 ? '+' : ''}${d} semitones into the set key; tempo unchanged`}> → {engine.setKey} ({d > 0 ? '+' : ''}{d} st)</span> : null; })()}</span><GenreChip g={m.genre} />{m.bpmConf < 0.15 && m.bpm > 0 && <span className="g-warn">low BPM confidence</span>}</> : <span>no track</span>}</div></div>
            <div className="g-bpm"><button type="button" className="g-step" disabled={!m} onClick={() => nudge(-0.1)} aria-label="Slower">−</button><span className="g-bpmn">{m && m.bpm ? dk!.bpmNow.toFixed(1) : '--'}</span><button type="button" className="g-step" disabled={!m} onClick={() => nudge(0.1)} aria-label="Faster">+</button><small>BPM</small></div></header>
        <div className="g-platwrap"><div className="g-plat" ref={plat} data-play={dk?.playing ? '1' : '0'} role="slider" aria-label="Jog wheel: drag the center to scratch, the edge to nudge" aria-valuemin={0} aria-valuemax={m ? Math.round(m.duration) : 0} aria-valuenow={Math.round(dk?.anchorPos ?? 0)} tabIndex={0}
            onPointerDown={(e) => { const x = d(); if (!x || !x.meta) return; const r = e.currentTarget.getBoundingClientRect(), cx = r.left + r.width / 2, cy = r.top + r.height / 2; const edge = Math.hypot(e.clientX - cx, e.clientY - cy) > r.width * 0.31; try { (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); } catch { /* synthetic events */ } jogDrag.current = { cx, cy, ang: Math.atan2(e.clientY - cy, e.clientX - cx), edge }; if (!edge) x.setTouch(true); }}
            onPointerMove={(e) => { const j = jogDrag.current, x = d(); if (!j || !x) return; const a = Math.atan2(e.clientY - j.cy, e.clientX - j.cx); let dd = a - j.ang; if (dd > Math.PI) dd -= 2 * Math.PI; if (dd < -Math.PI) dd += 2 * Math.PI; j.ang = a; if (dd) x.jog((dd / (2 * Math.PI)) * 1000, j.edge); }}
            onPointerUp={() => { const j = jogDrag.current, x = d(); if (j && !j.edge) x?.setTouch(false); jogDrag.current = null; }}
            onPointerCancel={() => { const j = jogDrag.current, x = d(); if (j && !j.edge) x?.setTouch(false); jogDrag.current = null; }}><div className="g-rings" /><div className="g-hub"><span ref={time} className="g-time">0:00</span><small>{m ? '/ ' + fmt(m.duration) : ''}</small></div></div></div>
        <div className="g-row g-transport">
            <button type="button" className="g-btn big" disabled={!m} onPointerDown={() => { onManualTransport?.(); d()?.cueDown(); f(); }} onPointerUp={() => { d()?.cueUp(); f(); }} onPointerLeave={() => { d()?.cueUp(); }}>CUE</button>
            <button type="button" className={'g-btn big play' + (dk?.playing ? ' on' : '')} onClick={play} disabled={!m}>{dk?.playing ? 'PAUSE' : 'PLAY'}</button>
            <button type="button" className="g-btn big" disabled={!m} onClick={doSync} title="Match tempo and beat to the other deck">SYNC</button>
        </div>
        <div className="g-row g-lj">{[1, 2, 4, 8].map((n) => <button type="button" key={n} disabled={!m} className={'g-btn' + (dk && dk.loop.on && m && Math.abs(dk.loop.end - dk.loop.start - n * dk.beatLen()) < 0.001 ? ' on' : '')} onClick={() => loopBtn(n)}>Loop {n}</button>)}
            <button type="button" disabled={!m} className={'g-btn tiny' + (dk?.slip ? ' on' : '') + (dk?.slipping ? ' armed' : '')} aria-pressed={!!dk?.slip} aria-label="Slip mode" title="Slip: while a loop holds the sound, the track keeps running underneath; when the loop ends you land where the track would be" onClick={toggleSlip}>SLIP</button>
            <button type="button" disabled={!m || !dk?.playing || !!dk?.braking} className={'g-btn tiny' + (dk?.braking ? ' on' : '')} aria-label="Brake" title="Vinyl brake: pitch and speed fall to a stop. Press PLAY during it to cancel." onClick={doBrake}>BRAKE</button>
            <select aria-label="Brake time" title="How long the brake takes to stop" value={brakeSec} onChange={(e) => setBrakeSec(parseFloat(e.target.value))}>{[0.5, 1, 1.5, 2, 3].map((n) => <option key={n} value={n}>{n} s</option>)}</select>
            <span className="g-sp" /><span className="g-jump" role="group" aria-label="Beat jump">
                <button type="button" disabled={!m} className="g-btn ghost" onClick={() => doJump(-1)} aria-label={`Jump back ${jumpSize} beats`} title="Jump back, keeps the beat phase">◀</button>
                <select aria-label="Beat jump size" value={jumpSize} onChange={(e) => setJumpSize(parseFloat(e.target.value))}>{[0.25, 0.5, 1, 2, 4, 8, 16, 32].map((n) => <option key={n} value={n}>{n < 1 ? (n === 0.5 ? '1/2' : '1/4') : n} beat{n > 1 ? 's' : ''}</option>)}</select>
                <button type="button" disabled={!m} className="g-btn ghost" onClick={() => doJump(1)} aria-label={`Jump forward ${jumpSize} beats`} title="Jump forward, keeps the beat phase">▶</button></span></div>
        <div className="g-row g-hots">{[0, 1, 2, 3].map((i) => <button type="button" key={i} disabled={!m} title={dk && dk.autoCues[i] && dk.cues[i] !== null ? 'Auto cue point (set or clear it yourself and it becomes yours)' : undefined} className={'g-btn cue c' + i + (dk && dk.cues[i] !== null ? ' set' : '') + (dk && dk.autoCues[i] && dk.cues[i] !== null ? ' auto' : '')} onClick={() => { d()?.hotCue(i, clr); if (clr) setClr(false); f(); }}>{clr ? '×' : ''}{i + 1}</button>)}
            {dk && m && (() => { const ph = dk.phraseCues(), hid = dk.phraseHiddenCount(); if (!ph.length && !hid) return <div className="g-phr" role="note"><span className="g-klabel">PHRASES</span><small className="g-note">none: the beat grid for this track is not reliable enough to place them</small></div>; return <div className="g-phr" role="group" aria-label="Phrase cues" title="Phrase cues: the first beat, then every 8 bars. Tap to jump. Use the x button next to the pads (delete mode) to hide one.">
                <span className="g-klabel" title="Automatic cues: the first beat, then every 8 bars. Tap one to jump there.">PHRASES</span>
                {ph.map((c) => <button type="button" key={c.bar} className={'g-btn tiny phr' + (clr ? ' del' : '')} title={`Bar ${c.bar}, ${Math.floor(c.t / 60)}:${String(Math.floor(c.t % 60)).padStart(2, '0')}`} onClick={() => { if (clr) dk.phraseHide(c.bar); else dk.seek(c.t); f(); }}>{clr ? '×' : ''}{c.bar}</button>)}
                {hid > 0 && <button type="button" className="g-btn tiny ghost" onClick={() => { dk.phraseRestore(); f(); }}>show {hid} hidden</button>}</div>; })()}
            <button type="button" className={'g-btn ghost' + (clr ? ' on' : '')} onClick={() => setClr(!clr)}>clear</button>
            <button type="button" disabled={!m} className={'g-btn ghost' + (gridOpen ? ' on' : '')} aria-expanded={gridOpen} onClick={() => setGridOpen(!gridOpen)} title={m?.grid ? `Beatgrid confidence ${(m.grid.overall_confidence * 100).toFixed(0)}%` : 'Beatgrid'}>grid{m?.grid ? ' ' + (m.grid.overall_confidence * 100).toFixed(0) + '%' : ''}</button></div>
        {gridOpen && m && <div className="g-row g-gridrow" aria-label="Beatgrid editor">{([['half', '÷2', 'Halve the BPM (fix a doubled tempo)'], ['double', '×2', 'Double the BPM (fix a halved tempo)'], ['tap', 'Tap', 'Tap 4 or more times on the beat'], ['bar', 'Bar +1', 'The 1 is on the wrong beat: move the bar line one beat later (tap again for 2, 3). Saved with the track.'], ['first', 'Beat 1 here', 'Set the first beat at the playhead'], ['shift-', '−5ms', 'Move the grid earlier'], ['shift+', '+5ms', 'Move the grid later'], ['reset', 'Reset', 'Back to the analyzer values']] as const).map(([op, t, tip]) => <button type="button" key={op} className="g-btn tiny" title={tip} onClick={() => { const r = d()?.editGrid(op); if (r) setStatus('Deck ' + 'AB'[idx] + ': ' + r); if (op !== 'tap' || (r && !r.startsWith('Tap'))) { saveMeta(m); } f(); }}>{t}</button>)}<button type="button" className="g-btn tiny" title="Match tempo only (never jumps)" disabled={!!engine.lockBpm} onClick={() => { const x = d(); if (!x) return; const r = x.syncTempo(other()); setStatus(r || `Deck ${'AB'[idx]} tempo matched (${x.bpmNow.toFixed(1)} BPM), position untouched`); setTempo((x.rate - 1) * 100); f(); }}>Sync tempo</button><button type="button" className="g-btn tiny" title="Align beats only (never changes tempo)" onClick={() => { const x = d(); if (!x) return; const e0 = x.phaseError(other()); const r = x.syncPhase(other()); setStatus(r || `Deck ${'AB'[idx]} beat aligned (was ${(e0 * 1000).toFixed(0)} ms off), tempo untouched`); f(); }}>Sync phase</button>{m.grid && m.grid.low_confidence_reasons.length > 0 && <small className="g-warn">{m.grid.low_confidence_reasons.join(', ')}</small>}</div>}
        <div className="g-panel"><span className="g-ptitle">EQ</span>
            <div className="g-knobs">{(['high', 'mid', 'low'] as const).map((b) => <div key={b} className="g-kcol"><Knob mid={'AB'[idx] + '.eq.' + b} label={b.toUpperCase()} min={-12} max={12} value={eq[b]} reset={0} onChange={(v) => setBand(b, v)} fmtv={(v) => (kill[b] ? 'KILLED' : db(v) + ' dB')} /><button type="button" className={'g-btn tiny' + (kill[b] ? ' on' : '')} onClick={() => toggleKill(b)}>kill</button></div>)}
                <div className="g-kcol"><Knob mid={'AB'[idx] + '.trim'} label="TRIM" min={-12} max={12} value={trim} reset={0} onChange={(v) => { setTrim(v); d()?.setTrim(v); }} fmtv={(v) => db(v) + ' dB'} /></div>
                <div className="g-kcol"><Knob mid={'AB'[idx] + '.filter'} label="FILTER" min={-1} max={1} value={filt} reset={0} onChange={(v) => { setFilt(v); d()?.setFilter(v); }} fmtv={(v) => (Math.abs(v) < 0.03 ? 'off' : v < 0 ? 'low-pass' : 'high-pass')} /></div></div></div>
        <div className="g-faders">
            <div className="g-panel g-pf"><span className="g-ptitle">LEVEL</span><div className="g-fr"><Fader mid={'AB'[idx] + '.vol'} label="VOL" min={0} max={1} step={0.01} value={vol} onChange={(v) => { setVol(v); d()?.setVol(v); }} /><Fader mid={'AB'[idx] + '.tempo'} label="TEMPO" disabled={!!engine.lockBpm} min={-16} max={16} step={0.1} value={tempo} reset={0} onChange={(v) => { if (engine.lockBpm) return; setTempo(v); d()?.setRate(1 + v / 100); f(); }} sub={(tempo >= 0 ? '+' : '') + tempo.toFixed(1) + '%'} /></div></div>
            <div className="g-panel g-pfx"><span className="g-ptitle">FX</span>
                <div className="g-fxsel"><button type="button" className="g-fxcurrent" aria-expanded={fxOpen} aria-haspopup="listbox" onClick={() => setFxOpen(!fxOpen)}><span>{fx}</span><i className="g-arrow" /></button>
                    {fxOpen && <div className="g-fxlist" role="listbox" aria-label="Choose an effect">{(['echo', 'reverb', 'flanger'] as FxType[]).map((t) => <button type="button" key={t} role="option" aria-selected={fx === t} onClick={() => { setFx(t); d()?.setFx(t, amt); setFxOpen(false); }}>{t}</button>)}</div>}</div>
                <label className="g-amt"><span className="g-klabel">AMOUNT</span><input type="range" min={0} max={1} step={0.01} value={amt} aria-label="FX amount" onChange={(e) => { const v = parseFloat(e.target.value); setAmt(v); d()?.setFx(fx, v); }} /></label></div>
        </div>
    </section>;
}

export function App() {
    const [layout, setLayoutState] = useState<Record<string, number>>({});
    useEffect(() => { setLayoutState(loadLayout()); }, []);
    const setL = (k: string, v: number) => setLayoutState((l) => { const n = { ...loadLayout(), ...l, [k]: v }; saveLayout(n); return n; });
    const waveH = layout.waveH ?? 60, libH = layout.liveLibH ?? 0;
    const [bkAudio, setBkAudio] = useState(false); const [bkMsg, setBkMsg] = useState('');
    const [items, setItems] = useState<Item[]>([]); const [playlists, setPlaylists] = useState<string[]>(['Library']); const [pl, setPl] = useState('Library');
    const [newCrate, setNewCrate] = useState(''); const [tick, setTick] = useState(0); const [status, setStatus] = useState('');
    const [xf, setXf] = useState(0.5); const [master, setMaster] = useState(0.8); const [syncOn, setSyncOn] = useState(true); const [keyOn, setKeyOn] = useState(true); const [syncKind, setSyncKind] = useState<'full' | 'tempo'>('full'); const [busy, setBusy] = useState('');
    const [theme, setTheme] = useState<Theme>('light'); const [dv, setDv] = useState(0);
    const [mode, setMode] = useState<'live' | 'studio'>('live');
    /** library row -> Studio: first pick becomes track A, the next becomes track B; then switch to the Studio view */
    const [studioAdd, setStudioAdd] = useState<{ id: string; n: number } | null>(null);
    /** library row -> Studio: the track is added to the end of the Studio set, then the Studio opens */
    const sendToStudio = (it: Item) => { setStudioAdd((c) => ({ id: it.meta.id, n: (c ? c.n : 0) + 1 })); setMode('studio'); };
    const decksVisible = mode === 'live';
    const decksVisibleRef = useRef(decksVisible); decksVisibleRef.current = decksVisible;
    const syncMode: SyncMode = syncOn ? syncKind : 'off';
    useEffect(() => { engine.autoSync = syncMode; engine.onAuto = (m: string) => setStatus(statusWithPin(pinned, Date.now(), m)); return () => { engine.onAuto = null; }; }, [syncMode]);
    useEffect(() => { try { const on = localStorage.getItem('g31-sync'); if (on !== null) setSyncOn(on === '1'); const kind = localStorage.getItem('g31-synckind'); if (kind === 'full' || kind === 'tempo') setSyncKind(kind); } catch { /* storage blocked */ } }, []);
    useEffect(() => { try { localStorage.setItem('g31-sync', syncOn ? '1' : '0'); localStorage.setItem('g31-synckind', syncKind); } catch { /* storage blocked */ } }, [syncOn, syncKind]);
    const meter = useRef<HTMLDivElement>(null);
    useEffect(() => { if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => undefined); }, []);
    // a tab that stays open keeps its old code after a new deploy: compare the page script this tab loaded with the current one and offer a reload
    const [updateReady, setUpdateReady] = useState(false);
    useEffect(() => {
        if (location.protocol !== 'https:') return;
        const mine = Array.from(document.scripts).map((x) => x.src).find((x) => /\/chunks\/app\/page-[^/]*\.js/.test(x));
        if (!mine) return; const name = mine.split('/').pop();
        const check = () => { fetch('/', { cache: 'no-store' }).then((r) => r.text()).then((t) => { if (name && !t.includes(name)) setUpdateReady(true); }).catch(() => undefined); };
        const onVis = () => { if (document.visibilityState === 'visible') check(); };
        document.addEventListener('visibilitychange', onVis); const id = window.setInterval(check, 5 * 60 * 1000); check();
        return () => { document.removeEventListener('visibilitychange', onVis); window.clearInterval(id); };
    }, []);
    const bump = useCallback(() => setTick((t) => t + 1), []);
    useEffect(() => { let t: Theme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'; try { const v = localStorage.getItem('g31-theme'); if (v === 'light' || v === 'dark') t = v; } catch { /* storage blocked */ } setTheme(t); }, []);
    useEffect(() => { document.documentElement.setAttribute('data-theme', theme); try { localStorage.setItem('g31-theme', theme); } catch { /* storage blocked */ } }, [theme]);
    useEffect(() => { let raf = 0; const u = () => { raf = requestAnimationFrame(u); if (meter.current) meter.current.style.setProperty('--lvl', String(Math.min(1, engine.level()))); }; raf = requestAnimationFrame(u); return () => cancelAnimationFrame(raf); }, []);

    const [store, setStore] = useState('');
    useEffect(() => { try { const v = parseFloat(localStorage.getItem('g31-jog') || ''); if (v > 0) engine.jogScale = v; } catch { /* */ } }, []);
    useEffect(() => { let off = false; (async () => { try {
        const [saved, crates] = await Promise.all([loadItems(), loadCrates()]);
        if (off) return;
        if (saved.length) { setItems((cur) => [...saved.map((s) => ({ meta: s.meta, file: new File([s.blob], s.name, { type: s.type }), playlist: s.playlist })), ...cur]); setPlaylists((cur) => Array.from(new Set([...cur, ...crates, ...saved.map((s) => s.playlist)]))); setStatus(`Restored ${saved.length} saved track(s) from this device.`);
            // put the decks back as they were before the refresh (loaded track, position, tempo). Never starts playback.
            void (async () => { try { const st = JSON.parse(localStorage.getItem('g31-decks') || 'null') as ({ id: string; pos: number; rate: number } | null)[] | null; if (!st) return;
                for (let di = 0; di < 2; di++) { const s0 = st[di]; if (!s0 || off) continue; const row = saved.find((x) => x.meta.id === s0.id); if (!row) continue;
                    await loadToRef.current({ meta: row.meta, file: new File([row.blob], row.name, { type: row.type }), playlist: row.playlist }, di);
                    const dk = engine.decks[di]; if (dk.meta && dk.meta.id === s0.id) { if (Math.abs(s0.rate - 1) > 1e-4) dk.setRate(s0.rate); dk.seek(Math.max(0, Math.min(s0.pos, (dk.meta.duration || s0.pos) - 0.1))); } }
                bump(); setStatus('Restored your decks (paused). Press PLAY when ready.'); } catch { /* nothing to restore */ } })();
            // tracks saved by an older build: add the 3-band waveform and re-run the (improved) beat grid once, one track at a time in the background. Hand-corrected grids are kept.
            void (async () => { for (const s of saved) { if (off) return; const need = !s.meta.bands || s.meta.keyConf === undefined || (!s.meta.grid?.user_corrections?.length && s.meta.grid?.analysis_version !== GRID_VERSION); if (!need) continue;
                try { const it: Item = { meta: s.meta, file: new File([s.blob], s.name, { type: s.type }), playlist: s.playlist }; engine.init(); const buf = await engine.decode(it.file!);
                    if (!s.meta.bands) { s.meta.bands = computeBands(buf); setItems((cur) => [...cur]); bump(); }
                    if (s.meta.keyConf === undefined) { const k = detectKey(engine.mono(buf), buf.sampleRate); s.meta.key = k.key; s.meta.camelot = k.camelot; s.meta.keyConf = k.confidence; setItems((cur) => [...cur]); bump(); } // old import: key was never checked, do it once in the background
                    if (!s.meta.grid?.user_corrections?.length && s.meta.grid?.analysis_version !== GRID_VERSION) await gridFor(it, buf); else await persistNew([it]);
                } catch { /* a track that cannot be decoded keeps its old analysis */ } await new Promise((r) => setTimeout(r, 50)); } })(); }
        else if (crates.length) setPlaylists((cur) => Array.from(new Set([...cur, ...crates])));
        const i = await persistInfo(); if (!off) setStore(`${(i.used / 1048576).toFixed(0)} MB used${i.quota ? ' of ' + (i.quota / 1048576 / 1024).toFixed(1) + ' GB' : ''}${i.persistent ? '' : ' (browser may clear it if the device runs low on space)'}`);
    } catch { if (!off) setStore('saving is not available in this browser mode (private window?)'); } })(); return () => { off = true; }; }, []);
    useEffect(() => { void saveCrates(playlists).catch(() => undefined); }, [playlists]);
    const persistNew = async (arr: Item[]) => { const rows = arr.filter((x) => x.file).map((x) => ({ id: x.meta.id, meta: x.meta, blob: x.file as Blob, name: x.file!.name, type: x.file!.type, playlist: x.playlist })); if (!rows.length) return; try { await saveItems(rows); const i = await persistInfo(); setStore(`${(i.used / 1048576).toFixed(0)} MB used${i.quota ? ' of ' + (i.quota / 1048576 / 1024).toFixed(1) + ' GB' : ''}`); } catch { setStatus('Imported, but this device is out of storage space or blocks saving, so these tracks will not survive a reload.'); } };
    /** background beat analysis: runs in a worker, never blocks playback; the old BPM stays if it fails or is not confident */
    const gridFor = async (it: Item, buf: AudioBuffer) => {
        const g = await gridAsync(engine.mono(buf), buf.sampleRate); if (!g || !g.beat_events.length) { it.meta.gridFailed = true; setItems((cur) => [...cur]); void persistNew([it]); bump(); return; }
        delete it.meta.gridFailed;
        it.meta.grid = g;
        if (g.overall_confidence >= 0.6) { const d = g.beat_events.find((b) => b.beat_in_bar === 1) || g.beat_events[0]; it.meta.bpm = g.tempo.global_bpm; it.meta.firstBeat = d.time_seconds - Math.floor(d.time_seconds / (60 / g.tempo.global_bpm)) * (60 / g.tempo.global_bpm); it.meta.bpmConf = g.overall_confidence; }
        { const nc = buf.numberOfChannels; if (nc > 1) it.meta.vocal = vocalPresence([buf.getChannelData(0), buf.getChannelData(1)], buf.sampleRate); else delete it.meta.vocal; } // estimate, never exact
        if (it.meta.genre?.source !== 'tag' && it.meta.bpm > 0) { const ge = analyseGenre(engine.mono(buf), buf.sampleRate, it.meta.bpm, it.meta.firstBeat); if (ge) it.meta.genre = ge; else delete it.meta.genre; } // the grid may have refined the tempo: estimate again on it
        engine.decks.forEach((dk, di) => { if (dk.meta && dk.meta.id === it.meta.id) applyAutoCues(di); });
        setItems((cur) => [...cur]); void persistNew([it]); bump();
    };
    const saveMeta = (m: TrackMeta) => { const it = items.find((x) => x.meta.id === m.id); if (it) { if (it.meta !== m && m.hotcues) it.meta.hotcues = m.hotcues; if (it.meta !== m && m.phraseOff) it.meta.phraseOff = m.phraseOff; void persistNew([it]); } setItems((cur) => [...cur]); };
    useEffect(() => { engine.onMeta = saveMeta; return () => { engine.onMeta = null; }; });
    /** place auto cue points on a deck; manual slots are never touched. Re-runs when the grid analysis arrives so constant-grid placeholders get upgraded to real structure. */
    const applyAutoCues = (di: number, quiet = false) => {
        const dk = engine.decks[di], m = dk?.meta;
        if (!dk || !m) return;
        const pp = phrasePoints(m), r0 = autoCuePoints(m), r = pp ? { points: pp.map((c) => c.t), how: 'phrases' as const } : r0; // pads: the first four phrase cues (first beat, +8, +16, +24 bars)
        if (!r) { if (!quiet) setStatus(`Deck ${'AB'[di]}: auto cues skipped — the beat grid is not confident enough. Set cues manually or fix the grid.`); return; }
        let n = 0;
        r.points.slice(0, 4).forEach((t, i) => { if (dk.manualCues[i]) return; dk.cues[i] = t; dk.autoCues[i] = true; n++; });
        for (let i = r.points.length; i < 4; i++) if (!dk.manualCues[i] && dk.autoCues[i]) { dk.cues[i] = null; dk.autoCues[i] = false; }
        if (n && !quiet) setStatus(`Deck ${'AB'[di]}: ${n} auto cue${n > 1 ? 's' : ''} set — ${r.how === 'phrases' ? 'the first beat, then every 8 bars (phrase cues, from the beat grid)' : r.how === 'sections' ? 'first beat plus detected section changes (measured energy analysis)' : 'every 16 beats on the beat grid (no clear sections found)'}.`);
        bump();
    };
    if (typeof window !== 'undefined') (window as unknown as { __g31ac: typeof applyAutoCues }).__g31ac = applyAutoCues; // debug/verification handle
    const addItems = (arr: Item[]) => { void persistNew(arr); setItems((cur) => [...cur, ...arr]); setPlaylists((cur) => { const s = new Set(cur); arr.forEach((a) => s.add(a.playlist)); return Array.from(s); }); };
    const demos = async () => {
        engine.init(); setBusy('Generating demo tracks…'); await new Promise((r) => setTimeout(r, 30));
        const out: Item[] = [];
        for (const k of ['house', 'techno'] as const) { const b = demoBufs[k] || (demoBufs[k] = makeDemo(engine.ctx, k)); const meta = engine.analyse(b, k === 'house' ? 'Demo House (synth)' : 'Demo Techno (synth)'); out.push({ meta, demo: k, playlist: 'Demo' }); void gridFor(out[out.length - 1], b); await new Promise((r) => setTimeout(r, 10)); }
        addItems(out); setPl('Demo'); setBusy(''); setStatus('Demo tracks added. Load one on each deck with "Load A" / "Load B".'); bump();
    };
    const gridPend = useRef(0); // tracks whose beat and drum check is still running (rule R17: analysis starts at import, progress is shown)
    const importFiles = async (files: FileList | File[]) => {
        const list = Array.from(files).filter((f) => /^audio\//.test(f.type) || /\.(mp3|wav|flac|m4a|aac|ogg|opus|aif|aiff)$/i.test(f.name));
        if (!list.length) { setStatus('No audio files found in that selection.'); return; }
        engine.init(); const name = pl === 'Library' ? 'Imported' : pl;
        const { items: out, failed: fail } = await importPipeline<Item, AudioBuffer, TrackMeta>(list, {
            decode: (f) => engine.decode(f),
            analyse: async (buf, nm) => { setBusy(`Analysing: ${nm}`); await new Promise((r) => setTimeout(r, 20)); const t1 = performance.now(); const m = await engine.analyseAsync(buf, nm); perf.recordLoad({ name: nm, decodeMs: 0, analysisMs: Math.round(performance.now() - t1), totalMs: Math.round(performance.now() - t1) }); return m; },
            tags: async (f) => { const tg = await readTags(f); const o: Partial<TrackMeta> = { ...tg }; const gt = genreFromTag(tg.genreTag); if (gt) o.genre = gt; delete (o as any).genreTag; return o; },
            makeItem: (meta, f) => ({ meta, file: f, playlist: name }),
            startGrid: (it, buf) => { gridPend.current++; return gridFor(it, buf).finally(() => { gridPend.current--; setStatus(gridPend.current > 0 ? `Beat and drum check: ${gridPend.current} track${gridPend.current > 1 ? 's' : ''} left. AUTO SET waits for it.` : 'Analysis done on every track. AUTO SET is ready.'); }); },
            progress: (t) => setBusy(t), add: (items) => addItems(items),
        });
        setPl(name); setBusy(''); setStatus(`Imported ${out.length} track(s) into "${name}"${fail ? `, ${fail} could not be decoded` : ''}. Beat and drum check is running.`); bump();
    };
    const loadTo = async (it: Item, di: number) => {
        engine.init(); const dk = engine.decks[di]; setBusy('Loading…');
        try {
            const t0 = performance.now();
            const buf = it.demo ? demoBufs[it.demo] : await engine.decode(it.file!);
            if (!it.demo) perf.recordLoad({ name: it.meta.name, decodeMs: Math.round(performance.now() - t0), analysisMs: 0, totalMs: Math.round(performance.now() - t0) });
            dk.pause(); dk.load(buf, it.meta);
            applyAutoCues(di, true);
            const o = engine.decks[1 - di];
            if (engine.lockBpm && it.meta.bpm) setStatus(`Loaded on ${'AB'[di]}: locked to ${engine.lockBpm} BPM (rate ${(dk.rate * 100).toFixed(1)}%).`); else if (syncMode !== 'off' && o.playing && o.meta && o.meta.bpm && it.meta.bpm) { dk.setRate((o.meta.bpm * o.rate) / it.meta.bpm); setStatus(`Loaded on ${'AB'[di]}: tempo auto-matched to ${(o.meta.bpm * o.rate).toFixed(1)} BPM (beat aligns when you press PLAY).`); } else setStatus(`Loaded "${it.meta.name}" on Deck ${'AB'[di]}.`);
        } catch { setStatus('Could not decode that file.'); }
        setBusy(''); bump();
    };
    const loadToRef = useRef(loadTo); loadToRef.current = loadTo;
    useEffect(() => { const save = () => { try { if (!engine.ready) return; const st = engine.decks.map((d) => d.meta && !d.meta.id.startsWith('demo') ? { id: d.meta.id, pos: d.pos(), rate: d.rate } : null); if (st.some(Boolean)) localStorage.setItem('g31-decks', JSON.stringify(st)); } catch { /* storage unavailable */ } };
        const iv = setInterval(save, 1000); window.addEventListener('pagehide', save); return () => { clearInterval(iv); window.removeEventListener('pagehide', save); }; }, []);
    // ---- Auto-DJ: mixes through the library list on its own (harmonic next-track choice, beat-matched start, timed crossfade)
    const [autoDj, setAutoDj] = useState(false);
    const [autoDjBeats, setAutoDjBeats] = useState(16);
    const autoDjRef = useRef({ phase: 'idle' as 'idle' | 'loading' | 'fading', t0: 0, dur: 0, from: 0.5, to: 0.5, oldIdx: 0, lastName: '' });
    const autoDjOnRef = useRef(false); autoDjOnRef.current = autoDj;
    // Live transitions (shape + start point applied between the live decks)
    const livePlugins = React.useMemo(() => PLUGIN_ORDER.filter((id) => PLUGIN_DEFS[id].audio).map((id) => ({ ...newPlugin(id, 0), trigger: 'manual' as const })), []);
    const [firedPl, setFiredPl] = useState<string[]>([]);
    const ltRunner = useRef<LiveTransitionRunner | null>(null); if (!ltRunner.current) ltRunner.current = new LiveTransitionRunner(engine);
    const toggleAutoDjLive = () => { engine.init(); if (!autoDj && ltRunner.current!.state.phase !== 'idle') { setStatus('A transition is armed. Cancel it before starting Auto-DJ.'); return; } if (!autoDj && sortedRef.current.length < 2) { setStatus('Auto-DJ needs at least 2 tracks in the list.'); return; } if (!autoDj) autoDjRef.current.phase = 'idle'; setAutoDj(!autoDj); };
    const autoDjToggleRef = useRef(toggleAutoDjLive); autoDjToggleRef.current = toggleAutoDjLive;
    useEffect(() => { engine.onXf = (x) => setXf(x); }, []);
    useEffect(() => { ltRunner.current!.onFinish = (x) => setXf(x); ltRunner.current!.onProgress = (x) => setXf(x); }, []);
    /** the user touched deck transport: auto-DJ stands down instead of fighting them */
    const manualTransport = useCallback(() => { const r = autoDjOnManualTransport(autoDjOnRef.current, autoDjRef.current.phase === 'fading'); if (r.cancelFade) autoDjRef.current.phase = 'idle'; if (r.announce !== null) setStatus(r.announce); }, []);
    const sortedRef = useRef<Item[]>([]);
    const autoDjTickRef = useRef<() => Promise<void>>(async () => {});
    const autoDjTick = async () => {
        const st = autoDjRef.current; if (!engine.ready || st.phase === 'loading') return;
        const [A, B] = engine.decks;
        if (st.phase === 'fading') {
            const k = Math.min(1, (engine.ctx.currentTime - st.t0) / st.dur), v = st.from + (st.to - st.from) * k;
            engine.setCrossfader(v); setXf(v);
            if (k >= 1) { engine.decks[st.oldIdx].pause(); st.phase = 'idle'; bump(); }
            return;
        }
        const playing = [A, B].filter((d) => d.playing && d.meta && d.buffer);
        if (playing.length === 0) { // Auto-DJ never starts or stops playback: it only does the transitions. With nothing playing it waits for the DJ to press Play.
            if (!(st as { waited?: boolean }).waited) { (st as { waited?: boolean }).waited = true; setStatus('Auto-DJ is on and waiting: press PLAY on a deck. It will only handle the transitions.'); }
            return;
        }
        (st as { waited?: boolean }).waited = false;
        if (playing.length !== 1) return; // both decks playing outside a fade = the user is mixing; leave them to it
        const P = playing[0], Qi = P === A ? 1 : 0, pm = P.meta!;
        if (P.loop.on || P.scratching) return; // guardrails: never start a transition out of a loop or a scratch
        const b = P.beatLen(); if (!b || !pm.bpm) return;
        const transWall = transitionSeconds(autoDjBeats, b, P.rate);
        const remainWall = (P.buffer!.duration - P.pos()) / P.rate;
        // start on a phrase boundary: the last phrase cue that still leaves room for the whole mix. Missed it (track started later), or no trusted grid: start when the mix just fits before the end.
        const fit = P.phraseCues().filter((c) => (P.buffer!.duration - c.t) / P.rate >= transWall), tgt = fit.length ? fit[fit.length - 1].t : null, pnow = P.pos();
        if (tgt !== null && pnow < tgt - 0.05 * P.rate) return;
        if (tgt === null || pnow > tgt + 16 * b) { if (remainWall > transWall) return; }
        const tracks: AutoDjTrack[] = sortedRef.current.map((i, idx) => ({ idx, name: i.meta.name, bpm: i.meta.bpm, bpmConf: i.meta.bpmConf ?? 1, camelot: i.meta.camelot }));
        const curIdx = sortedRef.current.findIndex((i) => i.meta.name === pm.name);
        const next = pickNext(tracks, curIdx, P.bpmNow);
        if (!next) { setAutoDj(false); setStatus('Auto-DJ stopped: no next track in the list fits the tempo (needs +/-10% max).'); return; }
        const item = sortedRef.current[next.idx];
        st.phase = 'loading'; await loadTo(item, Qi);
        if (!autoDjOnRef.current) { st.phase = 'idle'; return; } // disengaged while the track was loading
        const Q = engine.decks[Qi];
        Q.setRate(Math.max(0.5, Math.min(1.5, P.bpmNow / next.bpm)));
        Q.seek(Q.meta?.firstBeat || 0); Q.play(false); Q.syncPhase(P);
        st.phase = 'fading'; st.t0 = engine.ctx.currentTime; st.dur = Math.max(1, transWall); st.from = engine.xf; st.to = Qi === 0 ? 0 : 1; st.oldIdx = 1 - Qi; st.lastName = next.name;
        setStatus(`Auto-DJ: transitioning to ${'AB'[Qi]} ("${next.name}") over ${autoDjBeats} beats.`); bump();
    };
    autoDjTickRef.current = autoDjTick; // always the latest closure; the interval below must not restart on renders
    useEffect(() => {
        if (!autoDj) return;
        const iv = setInterval(() => { void autoDjTickRef.current(); }, 200);
        return () => clearInterval(iv);
    }, [autoDj]);
    useEffect(() => { const onKey = (e: KeyboardEvent) => { const t = e.target as HTMLElement; if ((t.tagName === 'INPUT' && (t as HTMLInputElement).type !== 'range') || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA' || t.isContentEditable) return; const k = e.key.toLowerCase(); if (!engine.ready) return; if (k === 'q') { if (!decksVisibleRef.current) return; manualTransport(); toggleDeckSafe(0, setStatus); bump(); } else if (k === 'p') { if (!decksVisibleRef.current) return; manualTransport(); toggleDeckSafe(1, setStatus); bump(); } else if (/^[1-8]$/.test(k)) { engine.loops[parseInt(k, 10) - 1]?.toggle(); lb(); } }; window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey); }, [bump, manualTransport]);
    const inCrate = (i: Item, c: string) => i.playlist === c || !!i.meta.crates?.includes(c);
    const [genreSel, setGenreSel] = useState('');
    const shown = items.filter((i) => (pl === 'Library' || inCrate(i, pl)) && (!genreSel || genreKey(i.meta.genre) === genreSel));
    type SortCrit = 'tempo' | 'key' | 'energy';
    const [sortKeys, setSortKeys] = useState<SortCrit[]>(['tempo']); // pick any of Key/BPM/Energy in order: first = primary, rest = tie-breakers
    useEffect(() => { try { const v = JSON.parse(localStorage.getItem('g31-sort2') || '[]'); if (Array.isArray(v) && v.length && v.every((x) => ['tempo', 'key', 'energy'].includes(x))) setSortKeys(v.slice(0, 3)); } catch { /* */ } }, []);
    const toggleSort = (k: SortCrit) => {
        setSortKeys((cur) => {
            let next: SortCrit[] = cur.includes(k) ? cur.filter((x) => x !== k) : [...cur, k];
            if (!next.length) next = ['tempo'];
            try { localStorage.setItem('g31-sort2', JSON.stringify(next)); } catch { /* */ }
            return next;
        });
    };
    const camelotRank = (c: string) => { const m = /^(\d{1,2})([AB])$/.exec(c || ''); return m ? parseInt(m[1], 10) * 2 + (m[2] === 'B' ? 1 : 0) : 999; };
    /** measured loudness profile average (0..1) from the decoded audio analysis; a real relative energy estimate */
    const energyOf = (m: TrackMeta) => (m.hi && m.hi.length ? m.hi.reduce((a, b) => a + b, 0) / m.hi.length : 0);
    const cmpCrit = (k: SortCrit, a: Item, b: Item) => k === 'key' ? camelotRank(a.meta.camelot) - camelotRank(b.meta.camelot) : k === 'energy' ? energyOf(a.meta) - energyOf(b.meta) : a.meta.bpm - b.meta.bpm;
    const addToCrate = (it: Item, c: string) => { if (!c || inCrate(it, c)) return; it.meta.crates = [...(it.meta.crates || []), c]; setItems((cur) => [...cur]); void persistNew([it]); setStatus(`Added "${it.meta.name}" to crate ${c}.`); };
    const onDrop = (e: React.DragEvent) => { e.preventDefault(); void importFiles(e.dataTransfer.files); };
    const padNames = ['Kick', 'Snare', 'Clap', 'Hat', 'Horn', 'Siren', 'Laser', 'Riser'];
    const sorted = [...shown].sort((a, b) => { for (const k of sortKeys) { const d = cmpCrit(k, a, b); if (d) return d; } return a.meta.bpm - b.meta.bpm || a.meta.name.localeCompare(b.meta.name); });
    sortedRef.current = sorted;
    const xfm = useMap('xfade', 'CROSSFADER', 0, 1, (v) => { setXf(v); engine.init(); engine.setCrossfader(v); });
    const [simple, setSimple] = useState(true);
    useEffect(() => { try { const v = localStorage.getItem('gate31.simple'); if (v !== null) setSimple(v === '1'); } catch { /* blocked */ } }, []);
    const toggleSimple = () => { const v = !simple; setSimple(v); try { localStorage.setItem('gate31.simple', v ? '1' : '0'); } catch { /* blocked */ } };
    const [guide, setGuide] = useState(-1); // -1 hidden, 0..5 current step, 6 finished
    const xfRef = useRef(0.5); xfRef.current = xf;
    const [soundOk, setSoundOk] = useState(false); const [wiz, setWiz] = useState(-1); // setup wizard step, -1 hidden
    const [setKeyUi, setSetKeyUi] = useState('');
    const [quant, setQuant] = useState(true);
    useEffect(() => { try { setQuant(localStorage.getItem('gate31.quantize') !== '0'); } catch { /* */ } }, []);
    const applySetKey = (v: string) => { setSetKeyUi(v); try { localStorage.setItem('g31-setkey', v); } catch { /* */ } engine.init(); engine.setSetKey(v || null); setStatus(v ? `Set key ${v}: every track now plays shifted to ${v} (tempo unchanged).` : 'Set key off: tracks play in their own key.'); bump(); };
    const stepSetKey = (d: number) => { if (!setKeyUi) return; const n = stepCamelot(setKeyUi, d); if (n) applySetKey(n); };
    useEffect(() => { try { const v = localStorage.getItem('g31-setkey') || ''; if (v && CAMELOT_KEYS.includes(v)) { setSetKeyUi(v); engine.setKey = v; } } catch { /* */ } }, []);
    // the setup wizard and the step guide never open by themselves; the ? button at the top starts the guide on demand
    useEffect(() => { try { localStorage.setItem('gate31.setup', 'done'); localStorage.setItem('gate31.guide', 'done'); } catch { /* blocked */ } }, []);
    const closeWizard = (startGuide: boolean) => { try { localStorage.setItem('gate31.setup', 'done'); } catch { /* blocked */ } setWiz(-1); let gd = false; try { gd = localStorage.getItem('gate31.guide') === 'done'; } catch { /* blocked */ } if (startGuide && !gd) setGuide(0); };
    useEffect(() => {
        if (guide < 0 || guide > 5) return;
        const iv = setInterval(() => {
            const [a, b] = engine.decks; const both = !!(a?.meta && b?.meta), anyPlay = !!(a?.playing || b?.playing), bothPlay = !!(a?.playing && b?.playing);
            setGuide((g) => g === 0 && (a?.meta || b?.meta) ? 1 : g === 1 && anyPlay ? 2 : g === 2 && both ? 3 : g === 3 && bothPlay ? 4 : g === 4 && (engine as any).syncs > 0 ? 5 : g === 5 && Math.abs(xfRef.current - 0.5) > 0.15 ? 6 : g);
        }, 300); return () => clearInterval(iv);
    }, [guide]);
    useEffect(() => { if (guide === 6) { try { localStorage.setItem('gate31.guide', 'done'); } catch { /* blocked */ } const t = setTimeout(() => setGuide(-1), 3500); return () => clearTimeout(t); } }, [guide]);
    const endGuide = () => { try { localStorage.setItem('gate31.guide', 'done'); } catch { /* blocked */ } setGuide(-1); };
    const guideText = ['Pick a track in the Library and press Load A (or Load B).', 'Press PLAY on the deck. You will hear it and see the waveform move.', 'Now load a second track on the other deck (press Load B if you used A).', 'Press PLAY on the second deck too.', 'Press SYNC on one deck. Gate 31 matches the tempo and the beat for you.', 'Slide the crossfader from A to B to mix the two tracks.', 'You are DJing! This guide will not show again.'];
    const [selId, setSelId] = useState('');
    const browseRef = useRef({ sorted: [] as Item[], selId: '', loadTo: (_it: Item, _d: number) => Promise.resolve() as Promise<void> });
    browseRef.current = { sorted, selId, loadTo };
    useEffect(() => {
        actions.set('browse', (d) => { const b = browseRef.current; if (!b.sorted.length) return; const i = Math.max(0, b.sorted.findIndex((x) => x.meta.id === b.selId)); const n = Math.max(0, Math.min(b.sorted.length - 1, (b.selId ? i : -1) + (d > 0 ? 1 : -1))); setSelId(b.sorted[n].meta.id); });
        (['A', 'B'] as const).forEach((L, di) => actions.set('load.' + L, (v) => { const b = browseRef.current; const it = b.sorted.find((x) => x.meta.id === b.selId); if (v > 0 && it) void b.loadTo(it, di); }));
        actions.set('autodj.toggle', (v) => { if (v > 0) autoDjToggleRef.current(); });
    return () => { actions.delete('browse'); actions.delete('load.A'); actions.delete('load.B'); actions.delete('autodj.toggle'); };
    }, []);
    // a knob or fader you just dragged lets go of the keyboard: arrow keys scroll the page again instead of silently changing the value (Tab still focuses them for keyboard use)
    useEffect(() => { const f = () => { const a = document.activeElement as HTMLElement | null; if (a && a.getAttribute('role') === 'slider' && /g-pp-knob|g-knobsm|g-knobbig|g-vfader/.test(a.className)) a.blur(); }; window.addEventListener('pointerup', f); return () => window.removeEventListener('pointerup', f); }, []);
    useEffect(() => { document.querySelector('.g-track.sel')?.scrollIntoView({ block: 'nearest' }); }, [selId]);
    const [setOpen, setSetOpen] = useState(false); const [, mtick] = useState(0);
    useEffect(() => { midi.load(); void midi.init(); const f = () => mtick((x) => x + 1); midi.subs.add(f); const iv = setInterval(() => engine.loops.forEach((l) => l.refresh()), 100); return () => { midi.subs.delete(f); clearInterval(iv); }; }, []);
    const noticeSeen = useRef(false);
    useEffect(() => { const on = !!midi.notice; if (on && !noticeSeen.current) setSetOpen(true); noticeSeen.current = on; });
    const [lockVal, setLockVal] = useState(120); const [lockOn, setLockOn] = useState(false);
    // TAP: tap the beat 4+ times; the tapped BPM becomes the master BPM and is locked (every deck follows it). Tap again to refine; UNLOCK releases it.
    const tapper = useRef(new TapTempo()); const [tapN, setTapN] = useState(0); const tapClr = useRef<ReturnType<typeof setTimeout> | null>(null);
    const doTap = () => {
        engine.init(); const bpm = tapper.current.tap(performance.now()); setTapN(tapper.current.count);
        if (tapClr.current) clearTimeout(tapClr.current); tapClr.current = setTimeout(() => setTapN(0), 2000);
        if (bpm === null) { setStatus(tapper.current.count < 4 ? `Tap ${tapper.current.count} of 4 ...` : 'Tapped tempo is outside 60-200 BPM. Try again.'); return; }
        setLockVal(bpm); setLockOn(true); engine.setLock(bpm); bump(); lb(); setStatus(`Tapped ${bpm.toFixed(1)} BPM: set as the master BPM and locked.`);
    };
    const doTapRef = useRef(doTap); doTapRef.current = doTap;
    useEffect(() => { actions.set('tap', (v) => { if (v > 0) doTapRef.current(); }); return () => { actions.delete('tap'); }; }, []);
    const applyLock = (on: boolean, v: number) => { if (lockOn && on && v !== lockVal) return; setLockOn(on); setLockVal(v); engine.setLock(on ? v : null); bump(); lb(); };
    const [, loopTick] = useState(0); const lb = () => loopTick((t) => t + 1);
    const [recOn, setRecOn] = useState(false); const [recT, setRecT] = useState(0);
    useEffect(() => { if (!recOn) return; const iv = setInterval(() => setRecT(engine.recSeconds()), 500); return () => clearInterval(iv); }, [recOn]);
    const toggleRec = () => {
        engine.init();
        if (!engine.recording) {
            if (engine.startRec()) { setRecOn(true); setRecT(0); setStatus('Recording the master output. Press REC again to stop and save the WAV.'); } else setStatus('Recording is not available in this browser (needs AudioWorklet).');
        } else {
            const r = engine.stopRec(); setRecOn(false);
            if (r) { perf.recordings++; const u = URL.createObjectURL(r.blob); const l = document.createElement('a'); l.href = u; l.download = 'gate31-mix-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.wav'; l.click(); setTimeout(() => URL.revokeObjectURL(u), 5000); setStatus(`Mix saved (${fmt(r.seconds)}, WAV 16-bit).`); }
            else setStatus('Nothing was recorded.');
        }
    };
    const [, stick] = useState(0);
    useEffect(() => { perf.watch(); }, []);
    // the active page survives a browser refresh: kept in the URL hash (#live, #studio/arranger, ...+settings)
    const [navReady, setNavReady] = useState(false);
    useEffect(() => {
        const parts = window.location.hash.replace(/^#/, '').split('+');
        const m = parts[0].split('/')[0];
        if (m === 'studio') setMode('studio');
        if (parts.includes('settings')) setSetOpen(true);
        setNavReady(true);
    }, []);
    useEffect(() => {
        if (!navReady) return;
        const h = '#' + mode + (setOpen ? '+settings' : '');
        if (window.location.hash !== h) window.history.replaceState(null, '', window.location.pathname + window.location.search + h);
    }, [navReady, mode, setOpen]);
    useEffect(() => { if (!setOpen) return; const iv = setInterval(() => stick((x) => x + 1), 1000); return () => clearInterval(iv); }, [setOpen]);
    const loadLoop = async (i: number, f: File) => { try { engine.init(); const t0 = performance.now(); const buf = await engine.decode(f); const t1 = performance.now(); const m = await engine.analyseAsync(buf, f.name); perf.recordLoad({ name: f.name, decodeMs: Math.round(t1 - t0), analysisMs: Math.round(performance.now() - t1), totalMs: Math.round(performance.now() - t0) }); engine.loops[i].load(buf, f.name.replace(/\.[^.]+$/, ''), buf.duration >= 1 ? m.bpm : 0); setStatus(`Loop ${i + 1} loaded: ${f.name}`); } catch { setStatus('Could not decode that loop file.'); } lb(); };
    const loopsNode = (<section className="g-panel g-pads"><span className="g-ptitle">LOOPS (KEYS 1-8)</span>
        <div className="g-loops">{Array.from({ length: 8 }, (_, i) => { const L: LoopSlot | undefined = engine.loops[i]; const has = !!L?.buf; return <div key={i} className={'g-loop' + (L?.playing ? ' on' : '') + (L?.armed ? ' armed' : '')}>
                <span className="g-lnum">{i + 1}</span>
                <b className="g-lname" title={L?.name}>{has ? L!.name : 'Empty slot'}</b>
                {has && <span className="g-lb">{engine.masterBpm() && L!.match ? engine.masterBpm()!.toFixed(0) : L!.bpm.toFixed(0)} BPM</span>}
                {has ? <button type="button" className="g-lpad" onClick={() => { L!.toggle(); lb(); setTimeout(lb, ((L!.lastDelay || 0) * 1000) + 60); }}>{L!.playing ? (L!.armed ? 'WAIT' : 'STOP') : 'PLAY'}</button>
                    : <label className="g-lpad file">+ LOAD<input type="file" accept="audio/*,.mp3,.wav,.flac,.m4a,.ogg,.aif,.aiff" onChange={(e) => { const f = e.target.files?.[0]; if (f) void loadLoop(i, f); e.target.value = ''; }} /></label>}
                <div className="g-seg" role="group" aria-label="Loop length in bars">{[1, 2, 4, 8, 16].map((n) => <button key={n} type="button" className={L?.bars === n ? 'on' : ''} disabled={!has} onClick={() => { L!.setBars(n); lb(); }}>{n}</button>)}</div>
                <button type="button" className={'g-btn tiny' + (L?.match ? ' on' : '')} disabled={!has} title="Lock to the playing deck's tempo and start on its next bar" onClick={() => { const v = !L!.match; L!.setMatch(v); lb(); const m = engine.masterBpm(); setStatus(v ? (m ? `Loop synced to the master tempo (${m.toFixed(1)} BPM).` : 'Loop SYNC is on. It follows the tempo of a playing deck or the BPM lock.') : 'Loop SYNC is off: this loop plays at its own tempo.'); }}>{L?.match ? 'SYNC ON' : 'SYNC'}</button>
                <MiniSlider mid={'loop' + (i + 1) + '.vol'} label={'Loop ' + (i + 1) + ' volume'} value={L?.vol ?? 0.8} onChange={(v) => { L?.setVol(v); lb(); }} />
                <button type="button" className="g-x" disabled={!has} onClick={() => { L?.clear(); lb(); }} aria-label={'Clear loop ' + (i + 1)}>x</button>
                <LoopBar slot={L} /></div>; })}</div></section>);
    return <div data-gs={guide >= 0 && guide < 6 ? guide : undefined} className={'g-app' + (simple ? ' simple' : '')} onDragOver={(e) => e.preventDefault()} onDrop={onDrop}>
        <div className="g-top"><div className="g-brand">{LOGO}<h1>GATE <b>31</b></h1></div>
            <div className="g-topr"><div className="g-modetabs" role="tablist" aria-label="App mode"><button type="button" role="tab" aria-selected={mode === 'live'} className={'g-btn tiny' + (mode === 'live' ? ' on' : '')} onClick={() => setMode('live')}>LIVE</button><button type="button" role="tab" aria-selected={mode === 'studio'} className={'g-btn tiny' + (mode === 'studio' ? ' on' : '')} onClick={() => setMode('studio')}>STUDIO</button></div><button type="button" className="g-btn tiny" aria-expanded={setOpen} onClick={() => setSetOpen(true)}>Settings</button><button type="button" className="g-btn tiny" aria-label="Quick guide" title="Quick guide" onClick={() => setGuide(0)}>?</button>{autoDj && <button type="button" className="g-btn tiny on" title="Auto-DJ is mixing the decks - tap to stop it" onClick={() => { autoDjRef.current.phase = 'idle'; setAutoDj(false); setStatus('Auto-DJ off.'); }}>AUTO-DJ ON</button>}<label className="g-theme g-mode"><span className="g-klabel">{simple ? 'SIMPLE' : 'PRO'}</span><button type="button" role="switch" aria-checked={!simple} aria-label="Pro mode (show all controls)" className={'g-switch' + (!simple ? ' on' : '')} onClick={toggleSimple}><i /></button></label><label className="g-theme"><span className="g-klabel">{theme === 'dark' ? 'DARK' : 'LIGHT'}</span><button type="button" role="switch" aria-checked={theme === 'dark'} aria-label="Dark theme" className={'g-switch' + (theme === 'dark' ? ' on' : '')} onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}><i /></button></label></div></div>
        {updateReady && <div className="g-status g-update" role="status">A new version of Gate 31 is ready. <button type="button" className="g-btn tiny" onClick={() => location.reload()}>Reload now</button></div>}
        {(busy || status) && <div className="g-status" role="status">{busy || status}</div>}
        <div style={mode === 'studio' ? undefined : { display: 'none' }} data-studio-host><ArrangerView onGridEdit={saveMeta} loops={loopsNode} active={mode === 'studio'} engine={engine} items={items} demoBufs={demoBufs} setStatus={setStatus} addRequest={studioAdd} onAddHandled={() => setStudioAdd(null)} onImport={(f) => void importFiles(f)}
            onLoadDecks={(a, b) => { const ia = items.find((x) => x.meta.id === a.meta.id), ib = items.find((x) => x.meta.id === b.meta.id); setMode('live'); if (ia) void loadTo(ia, 0); if (ib) void loadTo(ib, 1); setStatus('Studio pair loaded on the decks.'); }}
            assistants={<>
                <div className="g-sync"><span className="g-klabel" title="Every track plays shifted to this key (pitch shift without tempo change, through the HQ engine). Off = tracks keep their own key">SET KEY</span>
                    <select aria-label="Set key" value={setKeyUi} onChange={(e) => applySetKey(e.target.value)}><option value="">Off</option>{CAMELOT_KEYS.map((k) => <option key={k} value={k}>{k}</option>)}</select>
                    <button type="button" className="g-btn tiny" disabled={!setKeyUi} title="Shift the set key down one semitone (mode kept)" aria-label="Set key down a semitone" onClick={() => stepSetKey(-1)}>−1</button>
                    <button type="button" className="g-btn tiny" disabled={!setKeyUi} title="Shift the set key up one semitone (mode kept)" aria-label="Set key up a semitone" onClick={() => stepSetKey(1)}>+1</button></div>
                <div className="g-sync"><span className="g-klabel">AUTO-SYNC</span>
                    <button type="button" role="switch" aria-checked={syncOn} aria-label="Auto-sync" className={'g-switch' + (syncOn ? ' on' : '')} onClick={() => setSyncOn(!syncOn)}><i /></button>
                    <select value={syncKind} disabled={!syncOn} onChange={(e) => setSyncKind(e.target.value as 'full' | 'tempo')} aria-label="Auto-sync mode"><option value="full">Tempo + beat</option><option value="tempo">Tempo only</option></select></div>
                <div className="g-sync"><span className="g-klabel" title="Mixes through the list on its own: picks a harmonic next track, beat-matches it, and crossfades over the chosen length">AUTO-DJ</span>
                    <button type="button" role="switch" aria-checked={autoDj} aria-label="Auto-DJ" className={'g-switch' + (autoDj ? ' on' : '')} onClick={() => { engine.init(); if (!autoDj && sortedRef.current.length < 2) { setStatus('Auto-DJ needs at least 2 tracks in the list.'); return; } if (!autoDj) autoDjRef.current.phase = 'idle'; setAutoDj(!autoDj); }}><i /></button>
                    <select value={autoDjBeats} disabled={!autoDj} onChange={(e) => setAutoDjBeats(parseInt(e.target.value, 10))} aria-label="Auto-DJ transition length"><option value={8}>8 beats</option><option value={16}>16 beats</option><option value={32}>32 beats</option></select></div>
            </>} /></div>
        {mode === 'live' && <>
        <section className="g-panel g-livestrip" aria-label="Auto controls">
            <span className="g-ptitle">AUTO</span>
            <div className="g-sync"><span className="g-klabel" title="Mixes through the list on its own: picks a harmonic next track, beat-matches it, and crossfades over the chosen length">AUTO-DJ</span>
                <button type="button" role="switch" aria-checked={autoDj} aria-label="Auto-DJ" className={'g-switch' + (autoDj ? ' on' : '')} onClick={() => toggleAutoDjLive()}><i /></button>
                <select value={autoDjBeats} disabled={!autoDj} onChange={(e) => setAutoDjBeats(parseInt(e.target.value, 10))} aria-label="Auto-DJ transition length"><option value={8}>8 beats</option><option value={16}>16 beats</option><option value={32}>32 beats</option></select></div>
            <div className="g-sync"><span className="g-klabel" title="Every track plays shifted to this key (pitch shift without tempo change, through the HQ engine). Off = tracks keep their own key. The choice is remembered on this device.">SET KEY</span>
                <select aria-label="Set key (live)" value={setKeyUi} onChange={(e) => applySetKey(e.target.value)}><option value="">Off</option>{CAMELOT_KEYS.map((k) => <option key={k} value={k}>{k}</option>)}</select>
                <button type="button" className="g-btn tiny" disabled={!setKeyUi} aria-label="Set key down a semitone (live)" onClick={() => stepSetKey(-1)}>−1</button>
                <button type="button" className="g-btn tiny" disabled={!setKeyUi} aria-label="Set key up a semitone (live)" onClick={() => stepSetKey(1)}>+1</button>
                {setKeyUi && <span className="g-chip on" title="Set key is active for every track">LOCKED {setKeyUi}</span>}</div>
            <div className="g-sync"><span className="g-klabel">AUTO-SYNC</span>
                <button type="button" role="switch" aria-checked={syncOn} aria-label="Auto-sync (live)" className={'g-switch' + (syncOn ? ' on' : '')} onClick={() => setSyncOn(!syncOn)}><i /></button>
                <select value={syncKind} disabled={!syncOn} onChange={(e) => setSyncKind(e.target.value as 'full' | 'tempo')} aria-label="Auto-sync mode (live)"><option value="full">Tempo + beat</option><option value="tempo">Tempo only</option></select></div>
            <div className="g-sync"><span className="g-klabel" title="Keeps the pitch the same when the tempo changes">KEY LOCK</span>
                <button type="button" role="switch" aria-checked={keyOn} aria-label="Key lock (live)" className={'g-switch' + (keyOn ? ' on' : '')} onClick={() => { engine.init(); engine.setKeyLock(!keyOn); setKeyOn(!keyOn); }}><i /></button></div>
            {/* Live plugin strip. Source of `items` is the owner's to wire (next transition of the set); window.__g31plugins is a stand-in for testing. Fires go to runner.firePlugin when it exists. */}
            <LivePluginStrip items={((typeof window !== 'undefined' && (window as unknown as { __g31plugins?: PluginInstance[] }).__g31plugins) || livePlugins)} secondsToStart={(() => { const sn = ltRunner.current!.snapshot(); return sn ? sn.secondsToStart : null; })()} firedIds={firedPl} 
                onFire={(p) => { const f: PluginFire = { mode: p.mode, target: p.target, instanceId: p.id, plugin: p.plugin, atTime: engine.ready ? engine.ctx.currentTime : 0, lengthBeats: p.lengthBeats, amount: p.amount, main: p.main, curve: p.curve }; const r = ltRunner.current!.firePlugin(f); if ('error' in r) { setStatus(r.error); return; } setFiredPl((a) => (a.includes(p.id) ? a : [...a, p.id])); setTimeout(() => setFiredPl((a) => a.filter((x) => x !== p.id)), Math.max(300, r.endsInSec * 1000)); }}
                 />
            <LiveTransition engine={engine} runner={ltRunner.current!} setStatus={setStatus} autoDjOn={autoDj} stopAutoDj={() => autoDjToggleRef.current()} tick={tick} />
        </section>
        <div className="g-decktabs" role="tablist" aria-label="Deck"><button type="button" role="tab" aria-selected={dv === 0} className={'g-btn' + (dv === 0 ? ' on' : '')} onClick={() => setDv(0)}>Deck A</button><button type="button" role="tab" aria-selected={dv === 1} className={'g-btn' + (dv === 1 ? ' on' : '')} onClick={() => setDv(1)}>Deck B</button></div>
        <div className="g-decks" data-dv={dv} style={layout.waveH ? { ['--wave-h' as string]: layout.waveH + 'px' } : undefined}>
            <DeckView idx={0} bump={bump} tick={tick} syncMode={syncMode} setStatus={setStatus} saveMeta={saveMeta} onManualTransport={manualTransport} />
            <DeckView idx={1} bump={bump} tick={tick} syncMode={syncMode} setStatus={setStatus} saveMeta={saveMeta} onManualTransport={manualTransport} />
            <div className="g-waverow"><span className="g-wtag">A</span><Wave idx={0} snap={() => ltRunner.current!.snapshot()} deck={() => (engine.ready ? engine.decks[0] : null)} /></div>
            <div className="g-waverow"><span className="g-wtag">B</span><Wave idx={1} snap={() => ltRunner.current!.snapshot()} deck={() => (engine.ready ? engine.decks[1] : null)} /></div>
            <Splitter axis="y" inline label="Resize waveform height" value={waveH} min={60} max={320} def={60} onChange={(v) => setL('waveH', v)} />
            <section className="g-mixer"><span className="g-ptitle">MIXER</span>
                <div className={'g-bpmlock' + (lockOn ? ' on' : '')}><span className="g-klabel">MASTER BPM</span><div className="g-row"><button type="button" className="g-btn tiny" disabled={lockOn} aria-label="BPM down" onClick={() => applyLock(lockOn, Math.max(60, +(lockVal - 0.5).toFixed(1)))}>-</button><input type="number" className="g-in" disabled={lockOn} readOnly={lockOn} min={60} max={200} step={0.1} value={lockVal} aria-label="Master BPM" onChange={(e) => { const v = parseFloat(e.target.value); if (v >= 60 && v <= 200) applyLock(lockOn, v); else setLockVal(isNaN(v) ? 120 : v); }} /><button type="button" className="g-btn tiny" disabled={lockOn} aria-label="BPM up" onClick={() => applyLock(lockOn, Math.min(200, +(lockVal + 0.5).toFixed(1)))}>+</button></div>
                    <div className="g-row"><button type="button" className={'g-btn tiny' + (lockOn ? ' on' : '')} aria-pressed={lockOn} onClick={() => applyLock(!lockOn, lockVal)}>{lockOn ? 'LOCKED' : 'LOCK'}</button><button type="button" className="g-btn tiny" title="Take the tempo of the playing deck" onClick={() => { const m = engine.decks.find((x) => x.playing && x.meta?.bpm); if (m) applyLock(true, +(m.meta!.bpm * m.rate).toFixed(1)); else setStatus('Play a deck first, then tap TAKE.'); }}>TAKE</button><button type="button" className={'g-btn tiny' + (tapN > 0 ? ' on' : '')} title="Tap the beat 4 or more times: sets and locks the master BPM" aria-label="Tap tempo" onClick={doTap}>{tapN > 0 && tapN < 4 ? `TAP ${tapN}/4` : 'TAP'}</button></div></div>
                <div className="g-sync"><span className="g-klabel" title="Keeps the pitch the same when the tempo changes">KEY LOCK</span>
                    <button type="button" role="switch" aria-checked={keyOn} aria-label="Key lock" className={'g-switch' + (keyOn ? ' on' : '')} onClick={() => { engine.init(); engine.setKeyLock(!keyOn); setKeyOn(!keyOn); }}><i /></button></div>
                <div className="g-sync"><span className="g-klabel" title="Records the master output (after the safety limiter) to a WAV file on this device">REC</span>
                    <button type="button" className={'g-btn tiny g-rec' + (recOn ? ' on' : '')} aria-pressed={recOn} onClick={toggleRec}>{recOn ? 'STOP ' + fmt(recT) : 'REC'}</button></div>
                <div className="g-sync"><span className="g-klabel" title="Snap cue points you set to the nearest beat">QUANTIZE</span>
                    <button type="button" role="switch" aria-checked={quant} aria-label="Quantize" className={'g-switch' + (quant ? ' on' : '')} onClick={() => { engine.init(); engine.setQuantize(!quant); setQuant(!quant); }}><i /></button></div>
                <Headphones engine={engine} setStatus={setStatus} />
                <div className="g-meterwrap"><div className="g-led" ref={meter} aria-label="Master level" /><Fader mid="master" label="MASTER" min={0} max={1} step={0.01} value={master} onChange={(v) => { setMaster(v); engine.setMaster(v); }} /></div>
                <div className={'g-xf' + xfm.cls} onClickCapture={xfm.pick}><span>A</span><input type="range" min={0} max={1} step={0.005} value={xf} aria-label="Crossfader" onChange={(e) => { const v = parseFloat(e.target.value); setXf(v); engine.init(); engine.setCrossfader(v); }} onDoubleClick={() => { setXf(0.5); engine.setCrossfader(0.5); }} /><span>B</span></div></section>
        </div>
        {guide >= 0 && <p className="g-steps" role="status"><b>{Math.min(guide + 1, 6)}</b><span className="g-gtext"><small>{guide < 6 ? `STEP ${guide + 1} OF 6` : 'DONE'}</small>{guideText[guide]}</span><span className="g-dots">{[0, 1, 2, 3, 4, 5].map((i) => <i key={i} className={i < guide ? 'done' : i === guide ? 'cur' : ''} />)}</span><button type="button" className="g-x" onClick={endGuide} aria-label="Close guide">Skip guide</button></p>}
        <div className="g-lower nol">
        
        <section className="g-panel g-lib"><div className="g-libhead"><span className="g-ptitle">LIBRARY</span><span className="g-count" aria-label="Track count">{items.length}</span></div>
            <div className="g-libbody"><aside className="g-crates"><span className="g-klabel">CRATES</span>
                <button type="button" className={'g-crate' + (pl === 'Library' ? ' on' : '')} onClick={() => setPl('Library')}>All tracks<b>{items.length}</b></button>
                {playlists.filter((p) => p !== 'Library').map((p) => <button type="button" key={p} className={'g-crate' + (pl === p ? ' on' : '')} onClick={() => setPl(p)}>{p}<b>{items.filter((x) => inCrate(x, p)).length}</b></button>)}
                <form className="g-newcrate" onSubmit={(e) => { e.preventDefault(); const n = newCrate.trim(); if (!n) return; setPlaylists((c) => (c.includes(n) ? c : [...c, n])); setPl(n); setNewCrate(''); }}>
                    <input className="g-in" value={newCrate} onChange={(e) => setNewCrate(e.target.value)} aria-label="New crate name" placeholder="New crate" />
                    <button type="submit" className="g-btn g-round" aria-label="Create crate" title="Create crate">+</button></form></aside>
            <div className="g-libmain">
            <div className="g-import">
                <label className="g-btn file">Import audio files<input type="file" multiple accept="audio/*,.mp3,.wav,.flac,.m4a,.ogg,.aif,.aiff" onChange={(e) => { if (e.target.files) void importFiles(e.target.files); e.target.value = ''; }} /></label>
                <label className="g-btn file">Import folder<input type="file" multiple {...({ webkitdirectory: '' } as any)} onChange={(e) => { if (e.target.files) void importFiles(e.target.files); e.target.value = ''; }} /></label>
                <button type="button" className="g-btn" onClick={() => void demos()}>Load demo tracks</button>
                <span className="g-mpreset"><span className="g-klabel">SORT BY</span><Tip up label="Key colours" text={<span className="g-keyleg">{ALL_KEYS.map((k) => { return <span key={k} className="g-kchip" style={keyStyle(k) as React.CSSProperties}>{k}</span>; })}</span>}><span className="g-keyl">KEY COLOURS</span></Tip><span className="g-sortchips" role="group" aria-label="Sort tracks: pick any, first picked is primary">{([['tempo', 'BPM'], ['key', 'Key'], ['energy', 'Energy']] as const).map(([k, label]) => { const at = sortKeys.indexOf(k as SortCrit); return <button type="button" key={k} className={'g-chip' + (at >= 0 ? ' on' : '')} aria-pressed={at >= 0} title={k === 'energy' ? 'Measured from each track\'s analysed loudness' : undefined} onClick={() => toggleSort(k as SortCrit)}>{label}{at >= 0 && <i className="g-ord">{at + 1}</i>}</button>; })}</span></span></div>
            <p className="g-hint"><button type="button" className="g-btn tiny" onClick={() => { if (confirm('Remove all saved tracks and crates from this device?')) { void clearAll().then(() => { setItems([]); setPlaylists(['Library']); setPl('Library'); setStatus('Saved library cleared.'); }); } }}>Clear saved library</button></p>
            <GenreFilter items={items} value={genreSel} onChange={setGenreSel} />
            <div className="g-list" style={libH ? { maxHeight: libH, flex: 'none' } : undefined}>{sorted.length === 0 && <div className="g-empty">No tracks yet. Import files or load the demo tracks.</div>}
                {sorted.map((it) => <div key={it.meta.id} className={'g-track' + (it.meta.id === selId ? ' sel' : '')} onClick={() => setSelId(it.meta.id)}><div className="g-tn"><Cover m={it.meta} /><div className="g-tt"><b title={it.meta.name} dir="auto">{trackLabel(it.meta)}{(engine.ready ? [0, 1] : []).filter((di) => engine.decks[di].meta?.id === it.meta.id && engine.decks[di].playing).map((di) => <em key={di} className="g-now" title={`Playing on deck ${di ? 'B' : 'A'}`}>{di ? 'B' : 'A'} NOW PLAYING</em>)}</b><span>{it.meta.album ? it.meta.album + ' · ' : ''}{fmt(it.meta.duration)} · {it.playlist}<GenreChip g={it.meta.genre} /></span></div></div><span className="g-tb" title={it.meta.grid ? `Beatgrid confidence ${(it.meta.grid.overall_confidence * 100).toFixed(0)}%${it.meta.grid.low_confidence_reasons.length ? '. ' + it.meta.grid.low_confidence_reasons.join(', ') : ''}. Other tempo candidates: ${it.meta.grid.tempo.candidates_bpm.join(', ')}` : 'Beatgrid analysis pending'}>{it.meta.bpm ? it.meta.bpm.toFixed(1) : '?'}<small>BPM{it.meta.grid ? ' · ' + (it.meta.grid.overall_confidence * 100).toFixed(0) + '%' : ''}</small></span><span className="g-tk">{(() => { return <span className="g-kchip" style={keyStyle(it.meta.camelot) as React.CSSProperties}>{it.meta.camelot}</span>; })()}<small>{it.meta.key}</small></span>
                    <select className="g-addcrate" aria-label={'Add ' + it.meta.name + ' to crate'} value="" onClick={(e) => e.stopPropagation()} onChange={(e) => addToCrate(it, e.target.value)}><option value="">+ Crate</option>{playlists.filter((c) => c !== 'Library' && !inCrate(it, c)).map((c) => <option key={c} value={c}>{c}</option>)}</select>
                    <button type="button" className="g-btn tiny" title="Send to the Studio transition editor (first pick = track A, second = track B)" onClick={(e) => { e.stopPropagation(); sendToStudio(it); }}>STUDIO</button>
                    <button type="button" className="g-btn" onClick={() => void loadTo(it, 0)}>Load A</button><button type="button" className="g-btn" onClick={() => void loadTo(it, 1)}>Load B</button></div>)}</div>
            <Splitter axis="y" inline label="Resize library height" value={libH || 300} min={120} max={900} def={0} onChange={(v) => setL('liveLibH', v)} />
        </div></div>
        </section>
        </div>
        </>}
        {wiz >= 0 && <div className="g-wiz-bg" role="dialog" aria-modal="true" aria-label="Setup wizard"><div className="g-wiz">
            <div className="g-wiz-top"><span className="g-wiz-step">SETUP {wiz + 1} / 6</span><span className="g-dots">{[0, 1, 2, 3, 4, 5].map((i) => <i key={i} className={i < wiz ? 'done' : i === wiz ? 'cur' : ''} />)}</span><button type="button" className="g-x" onClick={() => closeWizard(false)}>Skip setup</button></div>
            {wiz === 0 && <><h2>Welcome to GATE 31</h2><p>Let us set up in 1 minute. First, pick how it looks.</p>
                <div className="g-wiz-opts"><button type="button" className={'g-btn' + (theme === 'light' ? ' on' : '')} onClick={() => setTheme('light')}>Light</button><button type="button" className={'g-btn' + (theme === 'dark' ? ' on' : '')} onClick={() => setTheme('dark')}>Dark</button></div></>}
            {wiz === 1 && <><h2>How much do you want to see?</h2><p>Beginner shows only the basics. Pro shows every control (FX, hot cues, loops). You can change it any time at the top, and find controller and sound options in Settings.</p>
                <div className="g-wiz-opts"><button type="button" className={'g-btn' + (simple ? ' on' : '')} onClick={() => { setSimple(true); try { localStorage.setItem('gate31.simple', '1'); } catch { /* blocked */ } }}>Beginner</button><button type="button" className={'g-btn' + (!simple ? ' on' : '')} onClick={() => { setSimple(false); try { localStorage.setItem('gate31.simple', '0'); } catch { /* blocked */ } }}>Pro</button></div></>}
            {wiz === 2 && <><h2>Check your sound</h2><p>Turn your volume up a little and press the button. You should hear a drum hit. On iPhone, also switch off silent mode. Using a DJ controller or headphones? Plug them in first.</p>
                <div className="g-wiz-opts"><button type="button" className="g-btn" onClick={() => { engine.init(); engine.pad(0); setSoundOk(true); }}>Play test sound</button>{soundOk && <span className="g-wiz-note">Played. No sound? Check volume, silent mode and output device.</span>}</div></>}
            {wiz === 3 && <><h2>Add your music</h2><p>Choose audio files from this device (MP3, WAV and more, including songs from Suno). They stay on your device. Gate 31 finds the BPM and key for you.</p>
                <div className="g-wiz-opts"><label className="g-btn file">Choose audio files<input type="file" multiple accept="audio/*,.mp3,.wav,.flac,.m4a,.ogg,.aif,.aiff" onChange={(e) => { if (e.target.files?.length) void importFiles(e.target.files); e.target.value = ''; }} /></label></div>
                <p className="g-wiz-note">{items.length ? items.length + ' track(s) in your library.' : 'No tracks yet. You can add them later too.'}</p></>}
            {wiz === 4 && <><h2>DJ controller (optional)</h2><p>{!midi.supported ? 'This browser cannot talk to MIDI controllers. Use Chrome or Edge on a computer or Android.' : midi.devices.length ? 'Found: ' + midi.devices.join(', ') + '. Press Auto-map, then move one control on it for each step.' : 'Plug in your controller and it shows up here. You can skip this.'}</p>
                <div className="g-wiz-opts"><button type="button" className="g-btn" disabled={!midi.supported || !midi.devices.length} onClick={() => { setSimple(false); setWiz(-1); setSetOpen(true); midi.startWizard(); }}>Auto-map my controller</button></div></>}
            {wiz === 5 && <><h2>Mixing help</h2><p>Auto-sync matches the tempo of the second track to the first one when you press PLAY. You can also lock one BPM for the whole set.</p>
                <div className="g-wiz-opts"><button type="button" className={'g-btn' + (syncOn ? ' on' : '')} onClick={() => setSyncOn(true)}>Auto-sync ON</button><button type="button" className={'g-btn' + (!syncOn ? ' on' : '')} onClick={() => setSyncOn(false)}>OFF</button>
                    <input type="number" className="g-in" disabled={lockOn} min={60} max={200} step={0.1} value={lockVal} aria-label="Wizard master BPM" onChange={(e) => { const v = parseFloat(e.target.value); setLockVal(isNaN(v) ? 120 : v); }} /><button type="button" className={'g-btn' + (lockOn ? ' on' : '')} onClick={() => applyLock(!lockOn, Math.max(60, Math.min(200, lockVal)))}>{lockOn ? 'BPM locked' : 'Lock this BPM'}</button></div></>}
            <div className="g-wiz-nav"><button type="button" className="g-btn" disabled={wiz === 0} onClick={() => setWiz(wiz - 1)}>Back</button>{wiz < 5 ? <button type="button" className="g-btn big play on" onClick={() => setWiz(wiz + 1)}>Next</button> : <button type="button" className="g-btn big play on" onClick={() => closeWizard(true)}>Finish and start the guide</button>}</div></div></div>}
        {setOpen && <div className="g-set-bg" role="dialog" aria-modal="true" aria-label="Settings"><div className="g-set">
            <div className="g-set-top"><span className="g-ptitle">SETTINGS</span><button type="button" className="g-x" onClick={() => setSetOpen(false)}>Close</button></div>
            <HelpersSettings />
            <section className="g-set-sec"><span className="g-ptitle">BACKUP</span>
                <div className="g-set-row"><span className="g-klabel" title="One JSON file with your tracks' analysis, crates and settings. Tick the box to include the audio files too (large file).">LIBRARY BACKUP</span>
                    <label className="g-hpk"><input type="checkbox" checked={bkAudio} aria-label="Include audio files in backup" onChange={(e) => setBkAudio(e.target.checked)} /><span className="g-klabel">INCLUDE AUDIO</span></label>
                    <button type="button" className="g-btn tiny" onClick={async () => { setBkMsg('Building backup…'); try { const { blob, summary } = await buildBackup(bkAudio); downloadBlob(blob, `gate31-backup-${new Date().toISOString().slice(0, 10)}.json`); setBkMsg(`Saved ${summary.tracks} tracks, ${summary.crates} crates, ${summary.settings} settings${summary.audio ? ' with audio' : ' (no audio)'} · ${(summary.bytes / 1048576).toFixed(1)} MB`); } catch (err) { setBkMsg('Backup failed: ' + String((err as Error)?.message || err)); } }}>Export backup</button>
                    <label className="g-btn tiny" style={{ cursor: 'pointer' }}>Import backup<input type="file" accept="application/json,.json" aria-label="Import backup file" style={{ display: 'none' }} onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ''; if (!f) return; setBkMsg('Restoring…'); const r = await restoreBackup(await f.text()); if (!r.ok) { setBkMsg(r.error || 'Restore failed'); return; } if (r.added === 0 && r.updated === 0 && r.audioMissing > 0) { setBkMsg('This backup has no audio and none of its tracks are on this device: nothing to restore. Export again with "Include audio" ticked, or import the audio files first.'); setStatus('Backup has no audio: nothing to restore.'); return; } setBkMsg(`Restored: ${r.added} tracks added, ${r.updated} updated${r.audioMissing ? `, ${r.audioMissing} skipped (audio not in the file and not on this device: import those files again)` : ''}, ${r.settings} settings. Reloading…`); setTimeout(() => window.location.reload(), 1500); }} /></label></div>
                {bkMsg && <p className="g-hint" role="status">{bkMsg}</p>}
            </section>
            <section className="g-set-sec"><span className="g-ptitle">SOUND</span>
                <div className="g-set-row"><span className="g-klabel" title="HQ is the Signalsmith Stretch engine; Classic is the basic built-in one, kept so you can hear the difference">KEY-LOCK ENGINE</span>
                    <select value={engine.forceEngine} aria-label="Key lock engine" onChange={(e) => { engine.init(); engine.setForceEngine(e.target.value as 'hq' | 'classic'); bump(); }}><option value="hq">HQ (Signalsmith)</option><option value="classic">Classic</option></select></div>
                <div className="g-set-row"><span className="g-klabel" title="Stretch listening option: Default is Signalsmith's own preset; Smooth favours tonal material; Punchy favours drums">KEY-LOCK TONE</span>
                    <select value={engine.stretchTone} aria-label="Key lock tone" onChange={(e) => { engine.init(); engine.setStretchTone(e.target.value as 'default' | 'smooth' | 'punchy'); }}><option value="default">Default</option><option value="smooth">Smooth</option><option value="punchy">Punchy</option></select></div>
                <div className="g-set-row"><span className="g-klabel" title="Plays a short drum hit so you can check volume, silent mode and output device">TEST SOUND</span><button type="button" className="g-btn tiny" onClick={() => { engine.init(); engine.pad(0); }}>Play test sound</button></div>
                <span className="g-snote">Sample rate and output latency are set by your device; the measured values are under Diagnostics below.</span>
            </section>
            <section className="g-set-sec"><span className="g-ptitle">CONTROLLER (MIDI)</span>
            <div className="g-mbody"><span>{!midi.supported ? 'This browser has no Web MIDI (use Chrome or Edge on desktop or Android).' : midi.error ? midi.error : midi.devices.length ? 'Connected: ' + midi.devices.join(', ') : 'No MIDI device found. Plug one in.'}</span>
                <label className="g-mpreset"><span className="g-klabel">PRESET</span><select value={midi.preset} aria-label="Controller preset" onChange={(e) => { midi.preset = e.target.value; midi.pick(); midi.emit(); }}><option value="auto">Auto-detect</option>{midi.presets.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}<option value="none">Off (Learn only)</option></select></label>
                <b className="g-mstat">{midi.active && midi.preset !== 'none' ? 'Using preset: ' + midi.active.name : 'No preset active'}{midi.active && midi.preset !== 'none' && <span className={'g-mbadge ' + (midi.active.status || 'user')}>{STATUS_LABEL[midi.active.status || 'user']}</span>}</b>
                {midi.notice && <div className="g-mnotice" role="status">Found <b>{midi.notice.device}</b>: using the "{midi.notice.profile}" profile ({STATUS_LABEL[(midi.notice.status as 'tested' | 'spec' | 'user') || 'spec']}).
                    <button type="button" className="g-btn tiny on" onClick={() => midi.confirmNotice(true)}>Keep</button>
                    <button type="button" className="g-btn tiny" onClick={() => midi.confirmNotice(false)}>Turn off</button></div>}
                <button type="button" className={'g-btn tiny' + (midi.learning ? ' on' : '')} disabled={!midi.supported} onClick={() => { midi.learning = !midi.learning; midi.armed = null; midi.emit(); }}>{midi.learning ? 'Done' : 'Learn'}</button>
                <button type="button" className="g-btn tiny" title="Copy the last MIDI messages so they can be sent for debugging" onClick={() => { void navigator.clipboard?.writeText(midi.log.join('\n')).then(() => setStatus('MIDI log copied (' + midi.log.length + ' messages).'), () => setStatus('Could not copy the MIDI log.')); }}>Copy MIDI log</button>
                <button type="button" className={'g-btn tiny' + (midi.wizard ? ' on' : '')} disabled={!midi.supported || !midi.devices.length} title="Walks through every knob and fader: move one control on your controller for each step" onClick={() => (midi.wizard ? (midi.wizard = false, midi.learning = false, midi.emit()) : midi.startWizard())}>{midi.wizard ? 'Stop auto-map' : 'Auto-map controller'}</button>{midi.wizard && <><b>Move on controller: {midi.currentLabel()} ({midi.step + 1}/{midi.order().length})</b><button type="button" className="g-btn tiny" onClick={() => midi.skip()}>Skip</button></>}
                <select aria-label="Learn a button or encoder" value="" onChange={(e) => { if (!e.target.value) return; midi.learning = true; midi.armed = e.target.value; midi.emit(); }}><option value="">Learn a button / jog…</option>{[...actions.keys()].sort().map((k) => <option key={k} value={k}>{k}</option>)}</select>
                <button type="button" className="g-btn tiny" disabled={!midi.learned.length} title="Save your learned mappings as a profile file" onClick={() => { const p = midi.exportProfile(); const u = URL.createObjectURL(new Blob([JSON.stringify(p, null, 1)], { type: 'application/json' })); const l = document.createElement('a'); l.href = u; l.download = p.id + '.gate31-profile.json'; l.click(); setTimeout(() => URL.revokeObjectURL(u), 2000); }}>Export profile</button>
                <label className="g-btn tiny" style={{ cursor: 'pointer' }}>Import profile<input type="file" accept=".json,application/json" hidden aria-label="Import profile" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void f.text().then((t) => setStatus(midi.importProfile(t))); }} /></label>
                {midi.imported.map((p) => <button type="button" key={p.id} className="g-btn tiny" title="Remove this imported profile" onClick={() => midi.removeImported(p.id)}>x {p.name}</button>)}
                <label className="g-mpreset" title="How far the track moves per jog-wheel tick while the platter is touched"><span className="g-klabel">SCRATCH</span><input type="range" min={0.0003} max={0.004} step={0.0001} defaultValue={engine.jogScale} aria-label="Jog scratch sensitivity" onChange={(e) => { engine.jogScale = parseFloat(e.target.value); try { localStorage.setItem('g31-jog', e.target.value); } catch { /* */ } }} /></label>
                <button type="button" className="g-btn tiny" onClick={() => midi.clearAll()}>Clear all</button>
                <span>{midi.learned.length} learned{midi.learning ? (midi.armed ? ' | ' + (targets.has(midi.armed) ? 'move the knob on your controller' : 'press the button / turn the encoder on your controller') : ' | click a knob or fader here') : ''}{midi.last ? ' | ' + midi.last : ''}</span></div></section>
            <section className="g-set-sec"><span className="g-ptitle">DIAGNOSTICS</span>
            <div className="g-mbody g-statsbody">{(() => { const s = perf.summary(); const lat = engine.ready && engine.ctx ? Math.round((engine.ctx.baseLatency || 0) * 1000) : null; return <>
                <span className="g-srow"><b>Key-lock engine</b>{engine.ready ? (engine.hqActive() ? 'Signalsmith Stretch (HQ)' : engine.stretchOk ? 'Classic (forced)' : engine.shifterOk ? 'Classic (HQ unavailable)' : 'none') : 'not started'}</span>
                <span className="g-srow"><b>Safety limiter</b>{engine.ready ? (engine.limiterOk ? 'custom limiter on' : 'native compressor on') : 'not started'}</span>
                <span className="g-srow"><b>Audio</b>{engine.ready && engine.ctx ? engine.ctx.sampleRate + ' Hz' + (lat !== null ? ', ~' + lat + ' ms output latency' : '') : 'not started'}</span>
                <span className="g-srow"><b>Last load</b>{s.last ? `${s.last.decodeMs} ms decode` + (s.last.analysisMs ? ` + ${s.last.analysisMs} ms analysis` : '') : 'nothing loaded yet'}</span>
                <span className="g-srow"><b>Average load</b>{s.count ? s.avg + ' ms over ' + s.count + ' file(s)' : '-'}</span>
                <span className="g-srow"><b>UI stalls</b>{s.stalls + (s.stalls === 1 ? ' stall' : ' stalls') + (s.worstStall ? ', worst ' + s.worstStall + ' ms' : '') + ' (main-thread tasks over ~50 ms)'}</span>
                <span className="g-srow"><b>Recordings</b>{s.recordings + ' saved this session'}</span>
                <span className="g-snote">Measured on this device, this session. A stall is the browser reporting the page was busy; it is normal while a track is being analysed.</span>
            </>; })()}</div></section>
        </div></div>}
        {decksVisible && <p className="g-tip"><kbd>Q</kbd> / <kbd>P</kbd> play decks A / B</p>}
    </div>;
}
