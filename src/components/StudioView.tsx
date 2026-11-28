'use client';
import { Tip } from './Tip';
import { candidatesFor, candidateFields, shapeFor } from '../engine/position';
import { checklist } from '../engine/readout';
import { sectionBlend } from '../engine/sections';
import { autoCuePoints } from '../engine/autocue';
import { CHAINS, applyChain } from '../engine/chains';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Engine, TrackMeta } from '../engine/engine';
import { barPlusOne } from '../engine/gridedit';
import { downbeats } from '../engine/seamless';
import { Bands, BAND_COLORS } from '../engine/bands';
import {
    TransitionSpec, TransitionCurves, StudioTrack, StudioHandle,
    defaultSpec, timeline, correctedTimeline, evalCurve, buildMix, renderMixWav, linearBeats, flatBeats,
    loadPresets, savePreset, deletePreset, applyPreset, TransitionPreset, newTransId, defaultCurves,
    FX_DEFS, FxSlot, FxType, applyMacros, macroF, Macros,
} from '../engine/studio';
import { stretchPoolSize } from '../engine/studio';
import { buildSet, renderSetWav, planSet } from '../engine/arranger';

export interface StudioItem { meta: TrackMeta; file?: File; demo?: 'house' | 'techno' }

const fmt = (s: number) => { s = Math.max(0, s); const m = Math.floor(s / 60); return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`; };

/** re-shape curves to a new blend length: one breakpoint per integer beat, sampled from the old shape */
export function resampleCurves(c: TransitionCurves, newLen: number): TransitionCurves {
    const n = Math.max(1, Math.round(newLen));
    const rs = (pts: { beat: number; v: number }[]) => Array.from({ length: n + 1 }, (_, i) => ({ beat: i, v: Math.round(evalCurve(pts, i) * 1000) / 1000 }));
    return { xfade: rs(c.xfade), eqLow: rs(c.eqLow), eqMid: rs(c.eqMid), eqHigh: rs(c.eqHigh), filter: rs(c.filter) };
}

// small unipolar knob (0..100) for FX modules; mid (50) sits at 12 o'clock, matching the approved mockup
function KnobSm({ label, value, onChange, disabled }: { label: string; value: number; onChange: (v: number) => void; disabled?: boolean }) {
    const drag = useRef<{ y0: number; v0: number } | null>(null);
    const angle = -135 + (value / 100) * 270;
    return <div className="g-knobunit">
        <div
            className={'g-knobsm' + (disabled ? ' off' : '')}
            title={label}
            role="slider" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={value} aria-orientation="vertical"
            tabIndex={disabled ? -1 : 0}
            onKeyDown={(e) => {
                if (disabled) return;
                if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { onChange(Math.min(100, value + 5)); e.preventDefault(); }
                if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { onChange(Math.max(0, value - 5)); e.preventDefault(); }
            }}
            onPointerDown={(e) => {
                if (disabled) return;
                e.preventDefault(); (e.target as Element).setPointerCapture(e.pointerId);
                drag.current = { y0: e.clientY, v0: value };
            }}
            onPointerMove={(e) => {
                const d = drag.current; if (!d) return;
                onChange(Math.max(0, Math.min(100, Math.round(d.v0 + (d.y0 - e.clientY) / 1.6))));
            }}
            onPointerUp={() => { drag.current = null; }}
            onPointerCancel={() => { drag.current = null; }}
            onDoubleClick={() => !disabled && onChange(50)}
        >
            <svg width={46} height={46} viewBox="0 0 46 46" aria-hidden>
                <circle cx={23} cy={23} r={14} fill="var(--bg2)" stroke="var(--sh)" strokeWidth={0.8} />
                <g transform={`rotate(${angle} 23 23)`}>
                    <line x1={23} y1={23} x2={23} y2={12} stroke="var(--accent)" strokeWidth={2.6} strokeLinecap="round" />
                </g>
            </svg>
        </div>
    </div>;
}

// ---------- tactile controls ----------
function Knob({ label, value, onChange, onNudge, disabled }: { label: string; value: number; onChange: (v: number) => void; onNudge: (d: number) => void; disabled?: boolean }) {
    const ref = useRef<HTMLDivElement>(null);
    const drag = useRef<{ y0: number; v0: number } | null>(null);
    const angle = value * 1.35; // -135..135 deg, 0 = 12 o'clock
    const ticks = Array.from({ length: 11 }, (_, i) => -135 + i * 27);
    return <div className="g-knobunit">
        <div
            ref={ref}
            className={'g-knobbig' + (disabled ? ' off' : '')}
            role="slider" aria-label={label} aria-valuemin={-100} aria-valuemax={100} aria-valuenow={value} aria-orientation="vertical"
            tabIndex={disabled ? -1 : 0}
            onKeyDown={(e) => {
                if (disabled) return;
                if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { onNudge(5); e.preventDefault(); }
                if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { onNudge(-5); e.preventDefault(); }
                if (e.key === '0' || e.key === 'Home') { onChange(0); e.preventDefault(); }
            }}
            onPointerDown={(e) => {
                if (disabled) return;
                e.preventDefault(); (e.target as Element).setPointerCapture(e.pointerId);
                drag.current = { y0: e.clientY, v0: value };
            }}
            onPointerMove={(e) => {
                const d = drag.current; if (!d) return;
                onChange(Math.max(-100, Math.min(100, Math.round(d.v0 + (d.y0 - e.clientY) / 1.4))));
            }}
            onPointerUp={() => { drag.current = null; }}
            onPointerCancel={() => { drag.current = null; }}
            onDoubleClick={() => !disabled && onChange(0)}
        >
            <svg width={84} height={84} viewBox="0 0 84 84" aria-hidden>
                <text x={42} y={12} textAnchor="middle" fontSize={10} fontWeight={700} fill="var(--ink2)">0</text>
                {ticks.map((a, i) => {
                    const r1 = i === 5 ? 29 : 31, r2 = 36;
                    const rad = (a - 90) * Math.PI / 180;
                    return <line key={a} x1={42 + r1 * Math.cos(rad)} y1={42 + r1 * Math.sin(rad)} x2={42 + r2 * Math.cos(rad)} y2={42 + r2 * Math.sin(rad)}
                        stroke={i === 5 ? 'var(--accent)' : 'var(--ink2)'} strokeWidth={i === 5 ? 2.4 : 1.4} opacity={i === 5 ? 0.95 : 0.55} strokeLinecap="round" />;
                })}
                <circle cx={42} cy={42} r={25} fill="var(--bg2)" stroke="var(--sh)" strokeWidth={0.8} />
                <g transform={`rotate(${angle} 42 42)`}>
                    <line x1={42} y1={42} x2={42} y2={21} stroke="var(--accent)" strokeWidth={3.6} strokeLinecap="round" />
                </g>
            </svg>
        </div>
        <span className="g-klabel2">{label}</span>
    </div>;
}

function VFader({ label, top, bottom, value, onChange, onNudge, disabled }: { label: string; top: string; bottom: string; value: number; onChange: (v: number) => void; onNudge: (d: number) => void; disabled?: boolean }) {
    const H = 132;
    const frac = (value + 100) / 200; // 0 bottom .. 1 top
    const thumbY = (1 - frac) * (H - 24);
    const set = (clientY: number, el: HTMLElement) => {
        const r = el.getBoundingClientRect();
        const f = Math.max(0, Math.min(1, 1 - (clientY - r.top - 12) / (r.height - 24)));
        let v = Math.round(f * 200 - 100);
        if (Math.abs(v) < 6) v = 0; // center detent
        onChange(v);
    };
    return <div className="g-vfaderunit">
        <span className="g-klabel2">{top}</span>
        <div
            className={'g-vfader' + (disabled ? ' off' : '')} style={{ height: H }}
            role="slider" aria-label={label} aria-valuemin={-100} aria-valuemax={100} aria-valuenow={value} aria-orientation="vertical"
            tabIndex={disabled ? -1 : 0}
            onKeyDown={(e) => {
                if (disabled) return;
                if (e.key === 'ArrowUp') { onNudge(5); e.preventDefault(); }
                if (e.key === 'ArrowDown') { onNudge(-5); e.preventDefault(); }
                if (e.key === '0' || e.key === 'Home') { onChange(0); e.preventDefault(); }
            }}
            onPointerDown={(e) => { if (disabled) return; e.preventDefault(); (e.currentTarget as Element).setPointerCapture(e.pointerId); set(e.clientY, e.currentTarget); }}
            onPointerMove={(e) => { if (e.buttons && !disabled) set(e.clientY, e.currentTarget); }}
        >
            <div className="g-vtrack" />
            <div className="g-vzero" />
            <div className="g-vfill" style={value >= 0
                ? { bottom: '50%', height: `${frac * 100 - 50}%` }
                : { top: '50%', height: `${50 - frac * 100}%` }} />
            <div className="g-vthumb" style={{ top: thumbY }}><i /><i /></div>
        </div>
        <span className="g-klabel2">{bottom}</span>
        <span className="g-fval" aria-hidden>{value > 0 ? '+' + value : value}</span>
        <span className="g-flabel">{label}</span>
    </div>;
}

export function StudioView({ engine, items, demoBufs, setStatus, onLoadDecks, selA, selB, specCtl, onSpecChange, embedded, bandsOf, onGridEdit, slotPlugins }: {
    /** called after a track's grid was edited here (Bar +1), so the app saves it with the track */
    onGridEdit?: (m: TrackMeta) => void;
    /** 3-band waveform data by track id (the editor falls back to the single-colour wave when missing) */
    bandsOf?: (id: string) => Bands | undefined;
    engine: Engine;
    items: StudioItem[];
    demoBufs: Record<string, AudioBuffer>;
    setStatus: (s: string) => void;
    onLoadDecks: (a: StudioItem, b: StudioItem) => void;
    selA?: string; selB?: string; // tracks sent from the library ("Send to Studio")
    /** controlled mode (Arranger): the parent owns the spec; edits flow back through onSpecChange */
    specCtl?: TransitionSpec | null;
    onSpecChange?: (s: TransitionSpec) => void;
    /** embedded inside another view (Arranger): hide the header and track pickers */
    embedded?: boolean;
    /** the plugin lane and the takes bar, shown as one card of the transition panel */
    slotPlugins?: React.ReactNode;
}) {
    const [aId, setAId] = useState(selA || ''); const [bId, setBId] = useState(selB || '');
    useEffect(() => { if (selA) setAId(selA); }, [selA]);
    useEffect(() => { if (selB) setBId(selB); }, [selB]);
    const [specInt, setSpecInt] = useState<TransitionSpec | null>(null);
    const controlled = typeof onSpecChange === 'function';
    const spec = controlled ? (specCtl ?? null) : specInt;
    const setSpec = (s: TransitionSpec | null | ((cur: TransitionSpec | null) => TransitionSpec | null)) => {
        const cur0 = controlled ? (specCtl ?? null) : specInt;
        let next = typeof s === 'function' ? s(cur0) : s;
        // the DJ edits the low lane (or applies a preset): the automatic bass hand-off steps aside
        if (next && cur0 && next.bassSwapBeat !== undefined && next.bassSwapBeat === cur0.bassSwapBeat && next.curves.eqLow !== cur0.curves.eqLow && next.plugins === cur0.plugins) { const { bassSwapBeat: _b, ...rest } = next; void _b; next = rest as TransitionSpec; }
        if (controlled) { if (next) onSpecChange(next); } else setSpecInt(next);
    };
    const [macros, setMacros] = useState<Macros>({ xfade: 0, filter: 0, eqLow: 0, eqMid: 0, eqHigh: 0 });
    const [presets, setPresets] = useState<TransitionPreset[]>([]);
    const [presetName, setPresetName] = useState('');
    const [showAdv, setShowAdv] = useState(true);
    const [busy, setBusy] = useState('');
    const [playing, setPlaying] = useState(false);
    const handleRef = useRef<StudioHandle | null>(null);
    const bufsRef = useRef(new Map<string, AudioBuffer>());
    const [playX, setPlayX] = useState(-1);
    // the playhead moves by writing straight to the DOM each frame, so playback never re-renders the whole lane editor
    const headLine = useRef<SVGLineElement>(null), headTri = useRef<SVGPolygonElement>(null), pxRef = useRef<(w: number) => number>((w) => w);
    const moveHead = (e: number) => { const x = pxRef.current(e); headLine.current?.setAttribute('x1', String(x)); headLine.current?.setAttribute('x2', String(x)); headTri.current?.setAttribute('points', `${x - 4},2 ${x + 4},2 ${x},9`); };
    const wrapRef = useRef<HTMLDivElement>(null);
    const [width, setWidth] = useState(960);

    useEffect(() => { setPresets(loadPresets()); }, []);
    useEffect(() => {
        const el = wrapRef.current; if (!el) return;
        const ro = new ResizeObserver(() => setWidth(Math.max(320, el.clientWidth)));
        ro.observe(el); setWidth(Math.max(320, el.clientWidth));
        return () => ro.disconnect();
    }, []);

    const itemA = items.find((i) => i.meta.id === aId) || null;
    const itemB = items.find((i) => i.meta.id === bId) || null;

    const bufFor = async (it: StudioItem): Promise<AudioBuffer> => {
        const c = bufsRef.current; const hit = c.get(it.meta.id); if (hit) return hit;
        engine.init();
        const buf = it.demo ? demoBufs[it.demo] : await engine.decode(it.file!);
        c.set(it.meta.id, buf); return buf;
    };

    // (re)create the transition spec when the pair changes
    useEffect(() => {
        if (!itemA || !itemB) { setSpec(null); return; }
        setSpec((cur) => (cur && cur.aTrackId === itemA.meta.id && cur.bTrackId === itemB.meta.id) ? cur : defaultSpec(itemA.meta, itemB.meta));
    }, [aId, bId]); // eslint-disable-line react-hooks/exhaustive-deps

    const tl = useMemo(() => (spec && itemA && itemB) ? timeline(spec, itemA.meta, itemB.meta) : null, [spec, itemA, itemB]);
    const [gridRev, setGridRev] = useState(0); // bumped after a Bar +1 so the suggestions are rebuilt on the shifted bar lines
    const cands = useMemo(() => (itemA && itemB) ? candidatesFor(itemA.meta, itemB.meta, autoCuePoints(itemA.meta)?.points) : [], [itemA, itemB, gridRev]); // eslint-disable-line react-hooks/exhaustive-deps
    const barPlus = (who: 'A' | 'B') => { const it = who === 'A' ? itemA : itemB; if (!it || !barPlusOne(it.meta)) return; onGridEdit?.(it.meta); setGridRev((n) => n + 1); stopPreview(); setStatus(`Track ${who}: bar line moved one beat later. Suggestions updated; pick the position again.`); };
    const secBlend = useMemo(() => (itemA && itemB) ? sectionBlend(itemA.meta, itemB.meta) : null, [itemA, itemB, gridRev]); // eslint-disable-line react-hooks/exhaustive-deps
    const effSpec = useMemo(() => (spec ? applyMacros(spec, macros) : null), [spec, macros]);

    // stop preview (also called when the user switches away)
    const stopPreview = () => { handleRef.current?.stop(); handleRef.current = null; setPlaying(false); setPlayX(-1); };
    useEffect(() => () => { handleRef.current?.stop(); handleRef.current = null; }, []);

    useEffect(() => {
        if (!playing || !handleRef.current) return;
        let raf = 0;
        const u = () => {
            raf = requestAnimationFrame(u);
            const h = handleRef.current; if (!h) return;
            const e = h.elapsed(engine.ctx.currentTime);
            if (e >= h.duration) { stopPreview(); return; }
            moveHead(e);
        };
        raf = requestAnimationFrame(u);
        return () => cancelAnimationFrame(raf);
    }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps

    const play = async (seek = 0) => {
        if (!effSpec || !itemA || !itemB) return;
        engine.init(); if (!handleRef.current) setBusy('Preparing the mix…');
        try {
            const [ba, bb] = await Promise.all([bufFor(itemA), bufFor(itemB)]);
            const old = handleRef.current; if (!old) stopPreview();
            const h = await buildMix(engine.ctx, { buf: ba, meta: itemA.meta }, { buf: bb, meta: itemB.meta }, effSpec, engine.master, engine.stretchFn, engine.ctx.currentTime + 0.1, seek);
            old?.stop(); handleRef.current = h; setPlaying(true); setPlayX(seek);
            if (!old) setStatus(`Studio: playing "${effSpec.name}" (${fmt(h.duration)} mix).`);
        } catch { setStatus('Could not start the studio preview.'); }
        setBusy('');
    };

    // edits never stop the music: re-schedule from the playhead with the edited spec
    const busyRef = useRef(false);
    useEffect(() => {
        if (!handleRef.current || !effSpec) return;
        const t = setTimeout(async () => {
            const h = handleRef.current; if (!h || busyRef.current || !itemA || !itemB) return;
            const at = h.elapsed(engine.ctx.currentTime) + 0.2;
            const ntl = timeline(effSpec, itemA.meta, itemB.meta);
            if (at >= ntl.duration) { stopPreview(); return; }
            busyRef.current = true; try { await play(at); } finally { busyRef.current = false; }
        }, 120);
        return () => clearTimeout(t);
    }, [effSpec]); // eslint-disable-line react-hooks/exhaustive-deps

    const exportWav = async () => {
        if (!effSpec || !itemA || !itemB) return;
        engine.init(); setBusy('Rendering the mix offline…');
        try {
            const [ba, bb] = await Promise.all([bufFor(itemA), bufFor(itemB)]);
            const r = await renderMixWav(48000, { buf: ba, meta: itemA.meta }, { buf: bb, meta: itemB.meta }, effSpec, engine.stretchFn);
            const u = URL.createObjectURL(r.blob); const l = document.createElement('a');
            l.href = u; l.download = 'gate31-studio-' + effSpec.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.wav'; l.click();
            setTimeout(() => URL.revokeObjectURL(u), 5000);
            setStatus(`Mix exported (${fmt(r.seconds)}, WAV 24-bit 48 kHz).`);
        } catch { setStatus('Export failed in this browser.'); }
        setBusy('');
    };

    // ---------- timeline geometry ----------
    const RULER_H = 22, LANE_H = 64, GAP = 8, CURVE_H = 62;
    const PAD = 6;
    const tlw = Math.max(width - 56, 720); // fit the padded card on desktop; on mobile keep a usable width and scroll horizontally
    const dur = tl ? tl.duration : 1;
    const px = (wall: number) => PAD + (wall / dur) * (tlw - PAD * 2);
    pxRef.current = px;
    const wallAt = (x: number) => ((x - PAD) / (tlw - PAD * 2)) * dur;
    const svgH = RULER_H + LANE_H * 2 + GAP * 2 + (spec ? CURVE_H * 3 + 30 : 0);
    const aLen = itemA ? itemA.meta.duration / (tl?.rateA || 1) : 0;
    const bLen = itemB ? itemB.meta.duration / (tl?.rateB || 1) : 0;
    const laneAy = RULER_H, laneBy = RULER_H + LANE_H + GAP, curvesY = laneBy + LANE_H + GAP;

    const wavePath = (meta: TrackMeta, y: number, h: number, x0: number, x1: number, wallOff: number, rate: number): string => {
        const hi = meta.hi; if (!hi || !hi.length || x1 <= x0) return '';
        const mid = y + h / 2; let d = '';
        const n = Math.min(hi.length, Math.floor(meta.duration * 100));
        for (let x = Math.max(x0, PAD); x < Math.min(x1, tlw - PAD); x += 1.5) {
            const t = (wallAt(x) - wallOff) * rate; const i = Math.floor(t * 100);
            if (i < 0 || i >= n) continue;
            const a = Math.max(0.6, hi[i] * h * 0.46);
            d += `M${x.toFixed(1)} ${(mid - a).toFixed(1)}v${(a * 2).toFixed(1)}`;
        }
        return d;
    };

    /** per-band gains the transition applies to a track at a master-beat position (crossfade, EQ swap, filter), 0..1: what the coloured wave shows */
    const bandGainsAt = (role: 'A' | 'B', beat: number): [number, number, number] => {
        if (!spec) return [1, 1, 1];
        const c = spec.curves, len = Math.max(1, spec.lengthBeats);
        if (role === 'A' && beat < 0) return [1, 1, 1];
        if (role === 'B' && beat > len) return [1, 1, 1];
        const bt = Math.min(len, Math.max(0, beat));
        const x = evalCurve(c.xfade, bt), vol = role === 'A' ? Math.cos(x * Math.PI / 2) : Math.sin(x * Math.PI / 2);
        const f = evalCurve(c.filter, bt), sw = [evalCurve(c.eqLow, bt), evalCurve(c.eqMid, bt), evalCurve(c.eqHigh, bt)];
        const g = sw.map((q) => Math.pow(10, (role === 'A' ? -24 * q : -24 * (1 - q)) / 20));
        const fl = role === 'A' ? [1, 1 - 0.6 * f, 1 - f] : [1 - f, 1 - 0.5 * f, 1];
        return [vol * g[0] * fl[0], vol * g[1] * fl[1], vol * g[2] * fl[2]];
    };
    /** three layered paths (low, mid, high) with the transition's per-band gains baked in, so the waveform moves with the EQ swap */
    const bpCache = useRef(new Map<string, { k: unknown[]; v: string[] }>());
    const bandPathsRaw = (meta: TrackMeta, bd: Bands, role: 'A' | 'B', y: number, h: number, x0: number, x1: number, wallOff: number, rate: number): string[] => {
        const out = ['', '', ''];
        const arrs = [bd.low, bd.mid, bd.high];
        const n = Math.min(bd.low.length, Math.floor(meta.duration * 100));
        const bl = tl ? tl.beatLenMaster : 0.5, ws = tl ? tl.wallStart : 0, mid = y + h / 2;
        for (let x = Math.max(x0, PAD); x < Math.min(x1, tlw - PAD); x += 1.5) {
            const wall = wallAt(x), t = (wall - wallOff) * rate, i = Math.floor(t * 100);
            if (i < 0 || i >= n) continue;
            const g = bandGainsAt(role, (wall - ws) / bl);
            for (let k = 0; k < 3; k++) { const a = Math.max(0.5, Math.pow(arrs[k][i], 0.75) * Math.min(1.5, g[k]) * h * 0.46); out[k] += `M${x.toFixed(1)} ${(mid - a).toFixed(1)}v${(a * 2).toFixed(1)}`; }
        }
        return out;
    };

    /** the coloured wave only changes with the transition, the width or the clip: reuse it between frames */
    const bandPaths = (meta: TrackMeta, bd: Bands, role: 'A' | 'B', y: number, h: number, x0: number, x1: number, wallOff: number, rate: number): string[] => {
        const k = [spec, tl, tlw, bd, meta, role, y, h, x0, x1, wallOff, rate], hit = bpCache.current.get(role);
        if (hit && hit.k.length === k.length && hit.k.every((v, i) => v === k[i])) return hit.v;
        const v = bandPathsRaw(meta, bd, role, y, h, x0, x1, wallOff, rate); bpCache.current.set(role, { k, v }); return v;
    };

    // ---------- drag ----------
    type Drag =
        | { kind: 'start' } | { kind: 'end' } | { kind: 'slide' } | { kind: 'move' }
        | { kind: 'pt'; lane: keyof TransitionCurves; beat: number };
    const dragRef = useRef<{ d: Drag; x0: number; y0: number; orig: TransitionSpec; moved?: boolean; svgX?: number } | null>(null);
    const beatPx = tl ? tl.beatLenMaster / dur * (tlw - PAD * 2) : 10;
    const barPx = tl ? (tl.beatLenMaster * 4) / dur * (tlw - PAD * 2) : 0;

    const beginDrag = (d: Drag) => (e: React.PointerEvent) => {
        if (!spec || spec.locked) return;
        e.preventDefault(); e.stopPropagation();
        (e.target as Element).setPointerCapture(e.pointerId);
        const sr = (e.currentTarget as Element).closest('svg')!.getBoundingClientRect();
        dragRef.current = { d, x0: e.clientX, y0: e.clientY, orig: spec, svgX: e.clientX - sr.left };
    };
    const onDrag = (e: React.PointerEvent) => {
        const dr = dragRef.current; if (!dr || !tl) return;
        if (Math.abs(e.clientX - dr.x0) + Math.abs(e.clientY - dr.y0) > 3) dr.moved = true;
        const o = dr.orig; const dBeats = (e.clientX - dr.x0) / Math.max(1, beatPx);
        const totalBeatsA = itemA ? Math.floor((itemA.meta.duration - itemA.meta.firstBeat) / (60 / (itemA.meta.bpm || 120))) : 64;
        let ns: TransitionSpec = o;
        if (dr.d.kind === 'start') {
            const s = Math.max(0, Math.min(totalBeatsA - o.lengthBeats, Math.round(o.startBeatA + dBeats)));
            ns = { ...o, startBeatA: s };
        } else if (dr.d.kind === 'end') {
            const L = Math.max(4, Math.min(64, Math.round(o.lengthBeats + dBeats)), 4);
            ns = { ...o, lengthBeats: Math.min(L, Math.max(4, totalBeatsA - o.startBeatA)), curves: resampleCurves(o.curves, Math.min(L, Math.max(4, totalBeatsA - o.startBeatA))) };
        } else if (dr.d.kind === 'move') {
            // whole transition block: both ends travel together, snapped to the beat (Shift = whole bars)
            const q = e.shiftKey ? 4 : 1;
            const s = Math.round((o.startBeatA + dBeats) / q) * q;
            ns = { ...o, startBeatA: Math.max(0, Math.min(totalBeatsA - o.lengthBeats, s)) };
        } else if (dr.d.kind === 'slide') {
            ns = { ...o, slideBeats: Math.max(-16, Math.min(16, (e.shiftKey ? 4 : 1) * Math.round((o.slideBeats + dBeats) / (e.shiftKey ? 4 : 1)))) };
        } else {
            const lane = dr.d.lane; const laneTop = laneTopOf(lane);
            const vEff = Math.max(0, Math.min(1, 1 - (e.clientY - laneTop) / CURVE_H));
            // write through the macro layer so the point lands where the user sees it
            const f = macroF(macros[lane]);
            const v = Math.max(0, Math.min(1, 0.5 + (vEff - 0.5) / f));
            const targetBeat = dr.d.beat;
            const curves = { ...o.curves } as TransitionCurves;
            curves[lane] = curves[lane].map((p) => (p.beat === targetBeat ? { beat: p.beat, v: Math.round(v * 1000) / 1000 } : p));
            ns = { ...o, curves };
        }
        setSpec(ns);
    };
    const endDrag = () => {
        const dr = dragRef.current; dragRef.current = null;
        // a plain click (no drag) on a clip body is still a seek
        if (dr && !dr.moved && tl && (dr.d.kind === 'slide' || dr.d.kind === 'move') && dr.svgX != null) void play(Math.max(0, Math.min(dur - 0.05, wallAt(dr.svgX))));
    };
    const nudge = (what: 'start' | 'slide', beats: number) => {
        if (!spec || spec.locked || !itemA) return;
        const totalA = Math.floor((itemA.meta.duration - itemA.meta.firstBeat) / (60 / (itemA.meta.bpm || 120)));
        setSpec(what === 'start'
            ? { ...spec, startBeatA: Math.max(0, Math.min(totalA - spec.lengthBeats, spec.startBeatA + beats)) }
            : { ...spec, slideBeats: Math.max(-16, Math.min(16, spec.slideBeats + beats)) });
    };

    const laneTopOf = (lane: keyof TransitionCurves) => lane === 'xfade' ? curvesY : lane === 'filter' ? curvesY + CURVE_H + 6 : curvesY + CURVE_H * 2 + 12;

    const laneInfo: { key: keyof TransitionCurves; label: string; lines: { lane: keyof TransitionCurves; color: string; name: string }[] }[] = [
        { key: 'xfade', label: 'VOLUME (crossfade)', lines: [{ lane: 'xfade', color: 'var(--accent)', name: 'A to B' }] },
        { key: 'filter', label: 'FILTER SWEEP', lines: [{ lane: 'filter', color: 'var(--accent)', name: 'LP on A / HP on B' }] },
        { key: 'eqLow', label: 'EQ SWAP (low / mid / high)', lines: [{ lane: 'eqLow', color: 'var(--accent)', name: 'LOW' }, { lane: 'eqMid', color: '#c47f00', name: 'MID' }, { lane: 'eqHigh', color: '#34d399', name: 'HIGH' }] },
    ];

    const curvePts = (lane: keyof TransitionCurves, top: number): string => {
        if (!effSpec || !tl) return '';
        const x0 = px(tl.wallStart);
        return effSpec.curves[lane].map((p) => {
            const x = x0 + p.beat * beatPx, y = top + (1 - p.v) * CURVE_H;
            return `${x.toFixed(1)},${y.toFixed(1)}`;
        }).join(' ');
    };

    // bar ruler on the master grid (mix starts on A's grid, which is the master grid)
    const bars: { wall: number; n: number }[] = [];
    if (tl && itemA) {
        const barLen = tl.beatLenMaster * 4;
        const firstBarWall = (itemA.meta.firstBeat / tl.rateA) % barLen;
        for (let w = firstBarWall, n = 1; w <= dur; w += barLen, n++) bars.push({ wall: w, n });
    }
    const labelStep = (() => { const w = String(bars.length ? bars[bars.length - 1].n : 99).length * 6 + 12; for (const st of [1, 2, 4, 8, 16, 32, 64]) if (st * barPx >= w) return st; return 128; })(); // bar numbers never touch: label every 1, 2, 4, 8... bars depending on zoom

    if (!items.length) return <div className="g-panel" style={{ marginTop: 12 }}><span className="g-ptitle">STUDIO</span><p className="g-empty">Import tracks in the library first, then build transitions here.</p></div>;

    const setMacro = (k: keyof TransitionCurves) => (v: number) => setMacros((m) => ({ ...m, [k]: v }));
    const nudgeMacro = (k: keyof TransitionCurves) => (d: number) => setMacros((m) => ({ ...m, [k]: Math.max(-100, Math.min(100, m[k] + d)) }));
    const frameH = LANE_H * 2 + GAP + 6;

    return <div ref={wrapRef} style={{ marginTop: 12 }}>
        <section className="g-panel">
            {!embedded && <div className="g-studiohead">
                <span className="g-studioh1">GATE 31 <em>STUDIO</em></span>
                <button type="button" className={'g-gearbtn' + (showAdv ? ' on' : '')} aria-label="Studio settings (lock, presets, open in live)" aria-expanded={showAdv} title="Lock, presets, open in live" onClick={() => setShowAdv((v) => !v)}>
                    <svg width={17} height={17} viewBox="0 0 24 24" aria-hidden>
                        <circle cx={12} cy={12} r={3.2} fill="none" stroke="currentColor" strokeWidth={1.8} />
                        {Array.from({ length: 8 }, (_, i) => { const a = i * Math.PI / 4; return <line key={i} x1={12 + 5.2 * Math.cos(a)} y1={12 + 5.2 * Math.sin(a)} x2={12 + 8.6 * Math.cos(a)} y2={12 + 8.6 * Math.sin(a)} stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" />; })}
                    </svg>
                </button>
            </div>}
            {!embedded && <div className="g-row" style={{ marginTop: 4 }}>
                <select className="g-in" aria-label="Studio track A (outgoing)" value={aId} onChange={(e) => setAId(e.target.value)}>
                    <option value="">Track A (outgoing)…</option>
                    {items.map((i) => <option key={i.meta.id} value={i.meta.id}>{i.meta.name} — {i.meta.bpm.toFixed(1)} BPM {i.meta.camelot}</option>)}
                </select>
                <select className="g-in" aria-label="Studio track B (incoming)" value={bId} onChange={(e) => setBId(e.target.value)}>
                    <option value="">Track B (incoming)…</option>
                    {items.map((i) => <option key={i.meta.id} value={i.meta.id}>{i.meta.name} — {i.meta.bpm.toFixed(1)} BPM {i.meta.camelot}</option>)}
                </select>
            </div>}
            {spec && effSpec && tl && itemA && itemB && <>
                <div className="g-tpanel">
                <section className="g-tcard" aria-label="Type and position"><h3 className="g-tctitle">TYPE AND POSITION</h3>
                <div className="g-cardx g-cardhead">
                <div className="g-row" style={{ fontSize: 12, color: 'var(--ink2)' }}>
                    <span>Blend: <b>{spec.lengthBeats} beats</b></span><span>Start: beat <b>{Math.round(spec.startBeatA * 10) / 10}</b> of A</span>
                    <span>B slide: <b>{spec.slideBeats > 0 ? '+' : ''}{spec.slideBeats}</b> beats</span>
                    <span>Tempo: <b>{spec.masterBpm.toFixed(1)}</b> BPM (B at {((tl.rateB) * 100).toFixed(1)}%{Math.abs(tl.rateB - 1) > 0.002 ? (engine.hqActive() ? ', key kept by HQ stretch' : ', pitch follows tempo') : ''})</span>
                    <span>Mix: <b>{fmt(tl.duration)}</b></span>
                </div>
                {showAdv && <div className="g-row" style={{ marginTop: 6 }}>
                    <label className="g-theme"><span className="g-klabel">LOCK</span><button type="button" role="switch" aria-checked={spec.locked} aria-label="Lock this transition" className={'g-switch' + (spec.locked ? ' on' : '')} onClick={() => setSpec({ ...spec, locked: !spec.locked })}><i /></button></label>
                    <select className="g-in" aria-label="Transition preset" value={presetName} onChange={(e) => {
                        const ch = CHAINS.find((c) => 'chain:' + c.id === e.target.value);
                        if (ch) { setPresetName(''); if (!spec.locked) { stopPreview(); setSpec(applyChain(spec, ch)); } return; }
                        const p = presets.find((x) => x.name === e.target.value); setPresetName(e.target.value);
                        if (p && !spec.locked) setSpec(applyPreset(spec, p));
                    }}>
                        <option value="">Preset…</option>
                        <optgroup label="Chains">{CHAINS.map((c) => <option key={c.id} value={'chain:' + c.id}>{c.name}</option>)}</optgroup>
                        {presets.map((p) => <option key={p.name} value={p.name}>{p.name} ({p.lengthBeats}b)</option>)}
                    </select>
                    <button type="button" className="g-btn tiny" onClick={() => {
                        const name = prompt('Preset name:', spec.name); if (!name) return;
                        setPresets(savePreset({ name, lengthBeats: spec.lengthBeats, slideBeats: spec.slideBeats, curves: JSON.parse(JSON.stringify(spec.curves)), fx: JSON.parse(JSON.stringify(spec.fx)), plugins: JSON.parse(JSON.stringify(spec.plugins ?? [])), bassSwapBeat: spec.bassSwapBeat }));
                        setPresetName(name); setStatus(`Transition preset "${name}" saved on this device.`);
                    }}>SAVE PRESET</button>
                    {presetName && <button type="button" className="g-btn tiny" onClick={() => { setPresets(deletePreset(presetName)); setPresetName(''); }}>DELETE</button>}
                    <span className="g-nudge" role="group" aria-label="Nudge the blend">
                        <button type="button" className="g-btn tiny" title="Blend 1 beat earlier" disabled={spec.locked} onClick={() => nudge('start', -1)}>◀</button>
                        <span>BLEND</span>
                        <button type="button" className="g-btn tiny" title="Blend 1 beat later" disabled={spec.locked} onClick={() => nudge('start', 1)}>▶</button>
                    </span>
                    <span className="g-nudge" role="group" aria-label="Nudge track B">
                        <button type="button" className="g-btn tiny" title="Track B 1 beat earlier" disabled={spec.locked} onClick={() => nudge('slide', -1)}>◀</button>
                        <span>TRACK B</span>
                        <button type="button" className="g-btn tiny" title="Track B 1 beat later" disabled={spec.locked} onClick={() => nudge('slide', 1)}>▶</button>
                    </span>
                    <Tip className="g-keyhelp" label="Keyboard shortcuts" text="Space plays. Arrows nudge the blend, Shift = a bar. Alt + arrows slide the next track.">?</Tip>
                    <span className="g-sp" />
                    <button type="button" className="g-btn" title="Load this pair on the live decks and switch to the DJ view" onClick={() => { stopPreview(); onLoadDecks(itemA, itemB); }}>OPEN IN LIVE</button>
                </div>}
                </div>
                {cands.length > 0 && <div className="g-posrow" role="group" aria-label="Suggested transition positions">
                    <span className="g-klabel">POSITION</span>
                    {cands.map((c, i) => { const f = candidateFields(c, itemA!.meta, itemB!.meta); const on = spec.startBeatA === f.startBeatA && spec.bInBeat === f.bInBeat && spec.lengthBeats === f.lengthBeats;
                        return <span key={c.kind} className="g-poswrap"><button type="button" className={'g-btn tiny g-pos' + (on ? ' on' : '')} disabled={spec.locked} aria-pressed={on} title={c.reasons.join(', ')}
                            onClick={() => { stopPreview(); setSpec({ ...spec, ...f }); }}><b>{i + 1}</b> {c.title} <i>{c.score}</i></button>
                            <Tip label={'Why: ' + c.title} text={c.reasons.join('. ') + '. Starts at bar ' + (c.aBar + 1) + ' of A, bar ' + (c.bBar + 1) + ' of B, ' + c.bars + ' bars. Suggested plugin: ' + c.plugin + '.'}>i</Tip></span>; })}
                    {secBlend && (() => { const f = { ...shapeFor('outro-intro', secBlend.lengthBeats), startBeatA: secBlend.startBeatA, bInBeat: secBlend.bInBeat, lengthBeats: secBlend.lengthBeats, slideBeats: 0 }; const on = spec.startBeatA === f.startBeatA && spec.bInBeat === f.bInBeat && spec.lengthBeats === f.lengthBeats;
                        return <span className="g-poswrap"><button type="button" className={'g-btn tiny g-pos' + (on ? ' on' : '')} disabled={spec.locked} aria-pressed={on} title={secBlend.note} onClick={() => { stopPreview(); setSpec({ ...spec, startBeatA: f.startBeatA, bInBeat: f.bInBeat, lengthBeats: f.lengthBeats, slideBeats: 0, curves: f.curves, bassSwapBeat: f.bassSwapBeat }); }}>Outro to intro <i>{secBlend.bars} bars</i></button>
                            <Tip label="About outro to intro" text={secBlend.note + '. Found from the loudness and the phrase map, so it is an estimate: listen before using. Not part of Auto Pick.'}>i</Tip></span>; })()}
                    <button type="button" className="g-btn tiny g-autopick" disabled={spec.locked} title="Apply the best-scoring position" onClick={() => { stopPreview(); setSpec({ ...spec, ...candidateFields(cands[0], itemA!.meta, itemB!.meta) }); }}>AUTO PICK</button>
                    {([['A', itemA], ['B', itemB]] as const).map(([w, it]) => it && <span key={w} className="g-poswrap"><button type="button" className="g-btn tiny" disabled={spec.locked} title={`The 1 of track ${w} sits on the wrong beat: move its bar line one beat later. Saved with the track.`} onClick={() => barPlus(w)}>{w} Bar +1</button>{!downbeats(it.meta).sure && <Tip label={`Bar line uncertain on ${w}`} text={`The bar line of track ${w} is a best guess. If the beats feel one beat off, press ${w} Bar +1.`}>~</Tip>}</span>)}
                </div>}
                {(() => { const k = cands.findIndex((c) => { const f = candidateFields(c, itemA!.meta, itemB!.meta); return spec.startBeatA === f.startBeatA && spec.bInBeat === f.bInBeat && spec.lengthBeats === f.lengthBeats; }); if (k < 0) return null;
                    const rows = checklist(cands[k], itemA!.meta, itemB!.meta);
                    return <div className="g-readout" role="list" aria-label={'Checks for ' + cands[k].title}><span className="g-klabel">{cands[k].title.toUpperCase()}</span>{rows.map((r) => <span key={r.label} role="listitem" className={'g-chk ' + (r.ok === true ? 'ok' : r.ok === false ? 'bad' : 'na')} title={r.text}><i aria-hidden>{r.ok === true ? '✓' : r.ok === false ? '!' : '·'}</i>{r.label}<small>{r.text}</small></span>)}</div>; })()}
                </section>
                <section className="g-tcard" aria-label="Crossfade and EQ"><h3 className="g-tctitle">{embedded ? 'CROSSFADE AND EQ' : 'CURVES'}</h3>
                {!embedded && <div className="g-tlwrap">
                    <svg width={tlw} height={svgH} style={{ display: 'block', touchAction: 'none', userSelect: 'none' }}
                        onPointerMove={onDrag} onPointerUp={endDrag} onPointerCancel={endDrag} role="application" aria-label="Studio timeline"
                        onPointerDown={(e) => {
                            // click or tap anywhere on the ruler or lanes: play from that point (handles stop propagation, so they never seek)
                            if (e.button !== 0 || !tl || (e.target as Element).closest('[data-nopick]')) return;
                            const r = e.currentTarget.getBoundingClientRect();
                            const t = Math.max(0, Math.min(dur - 0.05, wallAt(e.clientX - r.left)));
                            void play(t);
                        }}>
                        {/* bar ruler: ticks on every bar, labels on every 4th bar (mobile fix) */}
                        {bars.map((b) => <g key={b.n}>
                            <line x1={px(b.wall)} y1={14} x2={px(b.wall)} y2={svgH} stroke="var(--sh)" strokeWidth={b.n % 4 === 1 ? 1.6 : 0.7} opacity={b.n % 4 === 1 ? 0.9 : 0.45} />
                            {(b.n - 1) % labelStep === 0 && <text x={px(b.wall) + 3} y={11} fontSize={9} fill="var(--ink2)">{b.n}</text>}
                        </g>)}
                        {/* lane A */}
                        <rect x={px(0)} y={laneAy} width={Math.max(0, px(aLen) - px(0))} height={LANE_H} rx={10} fill="var(--inset)" opacity={0.55} />
                        {bandsOf?.(itemA.meta.id) ? bandPaths(itemA.meta, bandsOf(itemA.meta.id)!, 'A', laneAy, LANE_H, px(0), px(aLen), 0, tl.rateA).map((d, k) => <path key={k} d={d} stroke={BAND_COLORS[k]} strokeWidth={1.3} opacity={0.92} />)
                            : <path d={wavePath(itemA.meta, laneAy, LANE_H, px(0), px(aLen), 0, tl.rateA)} stroke="var(--wave)" strokeWidth={1.1} opacity={0.9} />}
                        <text x={px(0) + 10} y={laneAy + LANE_H / 2 + 4} fontSize={11} fontWeight={800} letterSpacing={1.5} fill="var(--ink)" stroke="var(--inset)" strokeWidth={4} style={{ paintOrder: 'stroke' }}>TRACK A</text>
                        {/* lane B (offset by the slide) */}
                        <rect x={px(tl.wallB0)} y={laneBy} width={Math.max(0, px(tl.wallB0 + bLen) - px(tl.wallB0))} height={LANE_H} rx={10} fill="var(--inset)" opacity={0.55} />
                        {bandsOf?.(itemB.meta.id) ? bandPaths(itemB.meta, bandsOf(itemB.meta.id)!, 'B', laneBy, LANE_H, px(tl.wallB0), px(tl.wallB0 + bLen), tl.wallB0, tl.rateB).map((d, k) => <path key={k} d={d} stroke={BAND_COLORS[k]} strokeWidth={1.3} opacity={0.92} />)
                            : <path d={wavePath(itemB.meta, laneBy, LANE_H, px(tl.wallB0), px(tl.wallB0 + bLen), tl.wallB0, tl.rateB)} stroke="var(--accent)" strokeWidth={1.1} opacity={0.75} />}
                        {/* lane B body: grab to slide the whole clip (snaps to the beat, Shift = bar) */}
                        <rect x={px(tl.wallB0)} y={laneBy} width={Math.max(0, px(tl.wallB0 + bLen) - px(tl.wallB0))} height={LANE_H} rx={10} fill="transparent" style={{ cursor: spec.locked ? 'default' : 'grab' }} onPointerDown={beginDrag({ kind: 'slide' })} />
                        {/* overlap: where both tracks sound together */}
                        {tl.wallAStop > tl.wallB0 && <g pointerEvents="none">
                            <rect x={px(tl.wallB0)} y={laneAy} width={Math.max(0, px(tl.wallAStop) - px(tl.wallB0))} height={LANE_H * 2 + GAP} fill="var(--accent)" opacity={0.07} />
                            {(() => { const zw = px(tl.wallAStop) - px(tl.wallB0), nb = Math.round((tl.wallAStop - tl.wallB0) / tl.beatLenMaster); const t = zw >= 170 ? `OVERLAP ${nb} BEATS` : zw >= 64 ? `${nb} BEATS` : ''; return t ? <text x={(px(tl.wallB0) + px(tl.wallAStop)) / 2} y={laneBy - 2} fontSize={9} fontWeight={700} letterSpacing={1} textAnchor="middle" fill="var(--ink2)" stroke="var(--inset)" strokeWidth={3} style={{ paintOrder: 'stroke' }}>{t}</text> : null; })()}
                        </g>}
                        <text x={px(tl.wallB0) + 10} y={laneBy + LANE_H / 2 + 4} fontSize={11} fontWeight={800} letterSpacing={1.5} fill="var(--ink)" stroke="var(--inset)" strokeWidth={4} style={{ paintOrder: 'stroke' }}>TRACK B</text>
                        {/* transition frame */}
                        <rect x={px(tl.wallStart)} y={laneAy - 3} width={Math.max(6, px(tl.wallEnd) - px(tl.wallStart))} height={frameH} rx={12}
                            fill="var(--accent)" opacity={0.10} style={{ cursor: spec.locked ? 'default' : 'grab' }} onPointerDown={beginDrag({ kind: 'move' })} />
                        <rect x={px(tl.wallStart)} y={laneAy - 3} width={Math.max(6, px(tl.wallEnd) - px(tl.wallStart))} height={frameH} rx={12}
                            fill="none" stroke="var(--accent)" strokeWidth={1.6} opacity={0.8} />
                        {(px(tl.wallEnd) - px(tl.wallStart)) >= 170 && <text x={(px(tl.wallStart) + px(tl.wallEnd)) / 2} y={laneAy - 3 + frameH / 2 + 3.5} fontSize={9.5} fontWeight={700} letterSpacing={2.5} fill="var(--ink)" textAnchor="middle" stroke="var(--inset)" strokeWidth={4} style={{ paintOrder: 'stroke' }}>TRANSITION FRAME</text>}
                        {/* capsule side handles (mockup style): left = start, right = length */}
                        {([{ k: 'start' as const, x: px(tl.wallStart), v: spec.startBeatA, al: 'Drag: where the blend starts' }, { k: 'end' as const, x: px(tl.wallEnd), v: spec.lengthBeats, al: 'Drag: how long the transition lasts' }]).map((h) => {
                            const cy = laneAy - 3 + frameH / 2;
                            return <g key={h.k} data-nopick opacity={spec.locked ? 0.25 : 1} style={{ cursor: 'ew-resize' }} onPointerDown={beginDrag({ kind: h.k })} role="slider" aria-label={h.al} aria-valuenow={h.v}>
                                <rect x={h.x - 5.5} y={cy - 14} width={11} height={28} rx={5.5} fill="var(--hi)" stroke="var(--sh)" strokeWidth={1} />
                                <line x1={h.x - 1.8} y1={cy - 6.5} x2={h.x - 1.8} y2={cy + 6.5} stroke="var(--ink2)" strokeWidth={1.5} strokeLinecap="round" />
                                <line x1={h.x + 1.8} y1={cy - 6.5} x2={h.x + 1.8} y2={cy + 6.5} stroke="var(--ink2)" strokeWidth={1.5} strokeLinecap="round" />
                            </g>;
                        })}
                        {/* slide handle on lane B */}
                        <circle data-nopick cx={px(tl.wallB0)} cy={laneBy + LANE_H / 2} r={6} fill="var(--hi)" stroke="var(--accent)" strokeWidth={2} opacity={spec.locked ? 0.25 : 0.95} style={{ cursor: 'ew-resize' }} onPointerDown={beginDrag({ kind: 'slide' })} aria-label="Drag: how far track B slides under track A" role="slider" aria-valuenow={spec.slideBeats} />
                        {/* A stops here */}
                        <line x1={px(tl.wallAStop)} y1={laneAy} x2={px(tl.wallAStop)} y2={laneAy + LANE_H} stroke="var(--ink2)" strokeDasharray="3 3" opacity={0.7} />
                        {/* curve lanes (effective curves: what you see is what renders) */}
                        {laneInfo.map((L, li) => {
                            const top = li === 0 ? curvesY : li === 1 ? curvesY + CURVE_H + 6 : curvesY + CURVE_H * 2 + 12;
                            return <g key={L.key}>
                                <text x={PAD} y={top - 4} fontSize={9} fill="var(--ink2)" letterSpacing={1.5}>{L.label}</text>
                                <rect x={px(tl.wallStart)} y={top} width={Math.max(6, px(tl.wallEnd) - px(tl.wallStart))} height={CURVE_H} rx={10} fill="var(--bg)" stroke="var(--sh)" strokeWidth={1} opacity={0.9} />
                                {L.lines.map((ln) => <g key={ln.lane}>
                                    <polyline points={curvePts(ln.lane, top)} fill="none" stroke={ln.color} strokeWidth={1.8} opacity={0.95} />
                                    {effSpec.curves[ln.lane].map((p) => {
                                        const x = px(tl.wallStart) + p.beat * beatPx;
                                        const y = top + (1 - p.v) * CURVE_H;
                                        return <circle key={p.beat} cx={x} cy={y} r={5.5} fill="var(--bg)" stroke={ln.color} strokeWidth={2} style={{ cursor: spec.locked ? 'default' : 'ns-resize' }} onPointerDown={beginDrag({ kind: 'pt', lane: ln.lane, beat: p.beat })} aria-label={`${ln.name} at beat ${p.beat}`} />;
                                    })}
                                </g>)}
                            </g>;
                        })}
                        {/* playhead with top marker */}
                        {playX >= 0 && <>
                            <line ref={headLine} x1={px(playX)} y1={0} x2={px(playX)} y2={svgH} stroke="var(--accent)" strokeWidth={2} />
                            <polygon ref={headTri} points={`${px(playX) - 4},2 ${px(playX) + 4},2 ${px(playX)},9`} fill="var(--accent)" />
                        </>}
                    </svg>
                </div>}
                <div className="g-tcrow g-tcurves">
                <div className="g-faderrow">
                            <VFader label="CROSSFADE" top="B" bottom="A" value={macros.xfade} onChange={setMacro('xfade')} onNudge={nudgeMacro('xfade')} disabled={spec.locked} />
                </div>
                        <div className="g-knobrow">
                            <Knob label="LOW" value={macros.eqLow} onChange={setMacro('eqLow')} onNudge={nudgeMacro('eqLow')} disabled={spec.locked} />
                            <Knob label="MID" value={macros.eqMid} onChange={setMacro('eqMid')} onNudge={nudgeMacro('eqMid')} disabled={spec.locked} />
                            <Knob label="HIGH" value={macros.eqHigh} onChange={setMacro('eqHigh')} onNudge={nudgeMacro('eqHigh')} disabled={spec.locked} />
                        </div>
                <span className="g-cphint">Scale each band's swap depth; 12 o'clock keeps the drawn curve</span>
                </div>
                </section>
                <section className="g-tcard" aria-label="Mix effects"><h3 className="g-tctitle">MIX EFFECTS</h3>
                <div className="g-tcrow g-tmix">
                <div className="g-faderrow">
                            <VFader label="FILTER" top="HPF" bottom="LPF" value={macros.filter} onChange={setMacro('filter')} onNudge={nudgeMacro('filter')} disabled={spec.locked} />
                </div>
                        <div className="g-tmixfx"><span className="g-cptitle">FX SLOTS</span>
                        <div className="g-fxslots">
                            {(spec.fx || []).slice(0, 3).map((slot, si) => {
                                const def = FX_DEFS[slot.type] || FX_DEFS.filter;
                                const setSlot = (patch: Partial<FxSlot>) => setSpec({ ...spec, fx: spec.fx.map((s, i) => (i === si ? { ...s, ...patch } : s)) });
                                return <div key={si} className={'g-fxrow' + (slot.on ? ' on' : '')}>
                                    <select className="g-in sm" aria-label={`FX slot ${si + 1} type`} value={slot.type} disabled={spec.locked} onChange={(e) => setSlot({ type: e.target.value as FxType })}>
                                        {(Object.keys(FX_DEFS) as FxType[]).map((t) => <option key={t} value={t}>{FX_DEFS[t].label}</option>)}
                                    </select>
                                    <div className="g-fxknobs">
                                        <KnobSm label={def.k1} value={slot.k1} onChange={(v) => setSlot({ k1: v })} disabled={spec.locked || !slot.on} />
                                        <KnobSm label={def.k2} value={slot.k2} onChange={(v) => setSlot({ k2: v })} disabled={spec.locked || !slot.on} />
                                    </div>
                                    <button type="button" role="switch" aria-checked={slot.on} aria-label={`FX slot ${si + 1} ${def.label} on/off`} className={'g-switch sm' + (slot.on ? ' on' : '')} disabled={spec.locked} onClick={() => setSlot({ on: !slot.on })}><i /></button>
                                </div>;
                            })}
                        </div>
                        <span className="g-cphint">Real effects on the transition window; up to 3 active, beat-synced</span></div>
                </div>
                </section>
                {slotPlugins && <section className="g-tcard" aria-label="Plugins and takes"><h3 className="g-tctitle">PLUGINS AND TAKES</h3>{slotPlugins}</section>}
                <section className="g-tcard g-tcplay" aria-label="Play and export">
                        <div className="g-btnrow">
                            <button type="button" className={'g-btn dark accent' + (playing ? ' live' : '')} onClick={() => (playing ? stopPreview() : void play(0))}>{playing ? 'STOP' : 'PLAY MIX'}</button>
                            <button type="button" className="g-btn dark" disabled={!!busy} onClick={() => void exportWav()}>{busy || 'EXPORT WAV'}</button>
                        </div>
                <span className="g-klabel" title="The transition never changes the audio files: the blend is data, rendered on play and export">NON-DESTRUCTIVE</span>
                </section>
                </div>
            </>}
            {!spec && <p className="g-empty">Pick track A and track B from the library to open a transition frame on the timeline.</p>}
        </section>
    </div>;
}

// ---- measurement hooks (used by the offline verification harness; not part of the UI) ----
export function exposeStudioDebug(engine: Engine) {
    if (typeof window === 'undefined') return;
    (window as unknown as { __g31studio: unknown }).__g31studio = { shapeFor, buildMix, renderMixWav, timeline, correctedTimeline, defaultSpec, defaultCurves, newTransId, engine, linearBeats, flatBeats, evalCurve, applyMacros, buildSet, stretchPoolSize, renderSetWav, planSet };
}
