'use client';
import { Tip } from './Tip';
import { phaseReport, alignText, type PhaseReport } from '../engine/phaseoffline';
import { PICK_KINDS, lengthsFor, lengthLabel, lengthFits, applyPick, pickLabel, shownKind } from '../engine/picker';
import { candidatesFor, candidateFields, shapeFor } from '../engine/position';
import { checklist } from '../engine/readout';
import { sectionBlend } from '../engine/sections';
import { autoCuePoints } from '../engine/autocue';
import { CHAINS, applyChain, suggestChain, autoChainOn, setAutoChain } from '../engine/chains';
import { shownGenre } from '../engine/genre';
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
import { stretchPoolSize, type LaneKey } from '../engine/studio';
import { buildSet, renderSetWav, planSet, mixLine, exportPeakLine } from '../engine/arranger';

export interface StudioItem { meta: TrackMeta; file?: File; demo?: 'house' | 'techno' }

const fmt = (s: number) => { s = Math.max(0, s); const m = Math.floor(s / 60); return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`; };

/** re-shape curves to a new blend length: one breakpoint per integer beat, sampled from the old shape */
export function resampleCurves(c: TransitionCurves, newLen: number): TransitionCurves {
    const n = Math.max(1, Math.round(newLen));
    const rs = (pts: { beat: number; v: number }[]) => Array.from({ length: n + 1 }, (_, i) => ({ beat: i, v: Math.round(evalCurve(pts, i) * 1000) / 1000 }));
    return { xfade: rs(c.xfade), eqLow: rs(c.eqLow), eqMid: rs(c.eqMid), eqHigh: rs(c.eqHigh), filter: rs(c.filter), ...(c.indep ? { indep: c.indep } : {}) };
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

export function StudioView({ engine, items, demoBufs, setStatus, onLoadDecks, selA, selB, specCtl, onSpecChange, embedded, bandsOf, onGridEdit, slotPlugins, advanced = true, sharedBuf, onPlayStart, stopRef }: {
    /** the set view's decoded-track cache: when given, the editor reuses those buffers (no second decode, and the pre-warmed stretch workers match) */
    sharedBuf?: (it: StudioItem) => Promise<AudioBuffer>;
    /** one owner of sound: called before this preview starts so the set preview (and its builds) is stopped first */
    onPlayStart?: () => void;
    /** lets the set preview stop this one before it starts */
    stopRef?: { current: (() => void) | null };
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
    /** false = calm view for beginners: one plain sentence and PLAY / EXPORT; ready-made list, positions, checks and effect cards sit behind ADVANCED */
    advanced?: boolean;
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
    const [chainId, setChainId] = useState('');
    const [autoCh, setAutoCh] = useState(true); useEffect(() => { setAutoCh(autoChainOn()); }, []);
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
    const sugChain = itemA && itemB ? suggestChain(shownGenre(itemA.meta.genre)?.name, shownGenre(itemB.meta.genre)?.name) : null;

    const bufFor = async (it: StudioItem): Promise<AudioBuffer> => {
        if (sharedBuf) return sharedBuf(it);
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
    const genP = useRef(0); // bumps on every stop: a build that finishes after a stop is thrown away, never started
    /** Save the transition on screen as a preset in the store Live reads (and list it here at once). */
    const saveStudioPreset = () => {
        if (!effSpec) { setStatus('Load a pair of tracks first: there is no transition to save yet.'); return; }
        const suggested = presetName.trim() || effSpec.name || 'My transition';
        const name = (typeof prompt === 'function' ? prompt('Name for this transition:', suggested) : suggested)?.trim();
        if (!name) return;
        setPresets(savePreset({ name, lengthBeats: effSpec.lengthBeats, slideBeats: effSpec.slideBeats, curves: JSON.parse(JSON.stringify(effSpec.curves)), fx: JSON.parse(JSON.stringify(effSpec.fx)) }));
        setPresetName(name);
        setStatus(`"${name}" saved to this device. LIVE lists it next to its shapes.`);
    };
    /** Remove a saved transition from the store both editors share. */
    const removePreset = (name: string) => {
        if (typeof confirm === 'function' && !confirm(`Delete "${name}" from this device? It disappears from the LIVE list too.`)) return;
        setPresets(deletePreset(name));
        setStatus(`"${name}" deleted from this device. It is gone from the LIVE list too.`);
    };
    const stopPreview = () => { genP.current++; const was = !!handleRef.current; handleRef.current?.stop(); handleRef.current = null; setPlaying(false); setPlayX(-1); setBusy(''); if (was) setStatus('Transition preview stopped.'); };
    if (stopRef) stopRef.current = stopPreview;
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

    // beat alignment of this transition: measured on the decoded audio (debounced), or NOT VERIFIED
    const [align, setAlign] = useState<PhaseReport | 'pending' | null>(null);
    useEffect(() => {
        if (!effSpec || !itemA || !itemB) { setAlign(null); return; }
        let dead = false; setAlign('pending');
        const t = setTimeout(async () => { try { const [ba, bb] = await Promise.all([bufFor(itemA), bufFor(itemB)]); if (dead) return; setAlign(phaseReport(ba, bb, timeline(effSpec, itemA.meta, itemB.meta))); } catch { if (!dead) setAlign(null); } }, 500);
        return () => { dead = true; clearTimeout(t); };
    }, [effSpec, itemA, itemB]); // eslint-disable-line react-hooks/exhaustive-deps
    const leadRef = useRef(0.1);
    const play = async (seek = 0) => {
        if (!effSpec || !itemA || !itemB) return;
        engine.init(); if (!handleRef.current) onPlayStart?.(); const myP = genP.current;
        if (!handleRef.current) { setBusy('Preparing the mix…'); setStatus('Preparing the transition. A long track can take a few seconds the first time.'); }
        try {
            const [ba, bb] = await Promise.all([bufFor(itemA), bufFor(itemB)]);
            if (myP !== genP.current) return;
            const old = handleRef.current;
            const ctx = engine.ctx; let h: StudioHandle | null = null;
            // the mix is scheduled at absolute clock times from T chosen BEFORE the build; a build that ends after T would misalign sound and automation, so it is thrown away and rebuilt with a lead that covers the measured build time
            for (let tries = 0; !h && tries < 3; tries++) {
                const T = ctx.currentTime + leadRef.current, b0 = performance.now();
                const nh = await buildMix(ctx, { buf: ba, meta: itemA.meta }, { buf: bb, meta: itemB.meta }, effSpec, engine.master, engine.stretchFn, T, seek);
                const ms = performance.now() - b0; leadRef.current = Math.min(6, Math.max(0.1, ms / 1000 + 0.4));
                if (ctx.currentTime > T - 0.02 && tries < 2) { nh.stop(); continue; }
                h = nh;
            }
            if (!h) throw new Error('late');
            if (myP !== genP.current) { h.stop(); setBusy(''); return; } // stopped or taken over while building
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
            setStatus(`${mixLine(r.mixSeconds, r.seconds)} ${exportPeakLine(r.truePeakDb)}`);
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
        if (c.indep) { const d = c.indep, e = role === 'A' ? d.eqA : d.eqB, v = evalCurve(role === 'A' ? d.gainA : d.gainB, bt); return [v * Math.pow(10, evalCurve(e.low, bt) / 20), v * Math.pow(10, evalCurve(e.mid, bt) / 20), v * Math.pow(10, evalCurve(e.high, bt) / 20)]; }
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
        | { kind: 'pt'; lane: LaneKey; beat: number };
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
            const L = o.lengthBeats; // 64 bars only (Ibrahim, Dec 1): the end handle does not change the length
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

    const laneTopOf = (lane: LaneKey) => lane === 'xfade' ? curvesY : lane === 'filter' ? curvesY + CURVE_H + 6 : curvesY + CURVE_H * 2 + 12;

    const laneInfo: { key: LaneKey; label: string; lines: { lane: LaneKey; color: string; name: string }[] }[] = [
        { key: 'xfade', label: 'VOLUME (crossfade)', lines: [{ lane: 'xfade', color: 'var(--accent)', name: 'A to B' }] },
        { key: 'filter', label: 'FILTER SWEEP', lines: [{ lane: 'filter', color: 'var(--accent)', name: 'LP on A / HP on B' }] },
        { key: 'eqLow', label: 'EQ SWAP (low / mid / high)', lines: [{ lane: 'eqLow', color: 'var(--accent)', name: 'LOW' }, { lane: 'eqMid', color: '#c47f00', name: 'MID' }, { lane: 'eqHigh', color: '#34d399', name: 'HIGH' }] },
    ];

    const curvePts = (lane: LaneKey, top: number): string => {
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

    const setMacro = (k: LaneKey) => (v: number) => setMacros((m) => ({ ...m, [k]: v }));
    const nudgeMacro = (k: LaneKey) => (d: number) => setMacros((m) => ({ ...m, [k]: Math.max(-100, Math.min(100, m[k] + d)) }));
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
            {showAdv && <section className="g-tcard" aria-label="Saved transitions" style={{ marginTop: 10 }}>
                <h3 className="g-tctitle">SAVED TRANSITIONS</h3>
                <div className="g-row" style={{ margin: 0, flexWrap: 'nowrap' }}>
                    <input className="g-in" aria-label="Name for a saved transition" placeholder="Name this transition…" value={presetName} onChange={(e) => setPresetName(e.target.value)} style={{ flex: '1 1 auto', minWidth: 0 }} />
                    <button type="button" className="g-btn tiny" onClick={saveStudioPreset} title="Save the transition on screen to this device. LIVE lists it next to its built-in shapes.">Save</button>
                </div>
                {presets.length === 0
                    ? <p style={{ margin: '8px 0 0', fontSize: 12, opacity: 0.7 }}>Nothing saved on this device yet. Save one here or in LIVE, and it appears in both lists.</p>
                    : <div style={{ marginTop: 8, display: 'flex', flexDirection: 'column', gap: 6 }}>
                        {presets.map((p) => <div key={p.name} style={{ display: 'flex', gap: 8, alignItems: 'center', minWidth: 0 }}>
                            <span style={{ flex: '1 1 auto', minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', fontSize: 12 }} title={p.name}>{p.name}</span>
                            <span style={{ fontSize: 11, opacity: 0.65, whiteSpace: 'nowrap' }}>{p.lengthBeats % 4 === 0 ? `${p.lengthBeats / 4} bars` : `${p.lengthBeats} beats`}</span>
                            <button type="button" className="g-btn tiny" aria-label={`Delete saved transition ${p.name}`} onClick={() => removePreset(p.name)} title="Remove this transition from this device. LIVE lists the same store.">Delete</button>
                        </div>)}
                    </div>}
            </section>}
            {spec && effSpec && tl && itemA && itemB && <>
                <div className="g-tpanel">
                {!advanced && <section className="g-tcard g-simple" aria-label="This transition"><h3 className="g-tctitle">THIS TRANSITION</h3>
                    <p className="g-simpletxt"><b>{spec.lengthBeats % 4 === 0 ? `${spec.lengthBeats / 4} bars` : `${spec.lengthBeats} beats`}.</b> {spec.curves.indep && spec.lengthBeats === 256
                        ? 'Plan, 64 bars, no volume moves on either track. Both tracks play at full level the whole time. Bars 1-20: both play untouched. Bars 21-60: the old track gives up its highs first, then its mids, then its bass, one after another. Only one track has bass at the end, so the basses never fight. The old track is fully out by bar 64.'
                        : 'A blend between the two tracks, set by Gate 31 where both have drums.'}</p>
                    <p className="g-simplefacts">Tempo {spec.masterBpm.toFixed(1)} BPM · mix length {fmt(tl.duration)}</p>
                </section>}
                <section className="g-tcard" aria-label="Position"><h3 className="g-tctitle">POSITION</h3>
                <div className="g-row">
                    <button type="button" className="g-btn" title="Load this pair on the live decks and switch to the DJ view" onClick={() => { stopPreview(); onLoadDecks(itemA, itemB); }}>OPEN IN LIVE</button>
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
                </div>}
                {(() => { const k = cands.findIndex((c) => { const f = candidateFields(c, itemA!.meta, itemB!.meta); return spec.startBeatA === f.startBeatA && spec.bInBeat === f.bInBeat && spec.lengthBeats === f.lengthBeats; }); if (k < 0) return null;
                    const rows = checklist(cands[k], itemA!.meta, itemB!.meta);
                    return <div className="g-readout" role="list" aria-label={'Checks for ' + cands[k].title}><span className="g-klabel">{cands[k].title.toUpperCase()}</span>{rows.map((r) => <span key={r.label} role="listitem" className={'g-chk ' + (r.ok === true ? 'ok' : r.ok === false ? 'bad' : 'na')} title={r.text}><i aria-hidden>{r.ok === true ? '✓' : r.ok === false ? '!' : '·'}</i>{r.label}<small>{r.text}</small></span>)}</div>; })()}
                </section>
                <section className="g-tcard g-picker" aria-label="Transition shape and length"><h3 className="g-tctitle">TRANSITION</h3>
                    {(() => { const kind = shownKind(spec.pickKind as import('../engine/lanes').StartShapeKind | undefined);
                        const beatSec = 60 / ((itemA.meta.bpm || 120)), totA = (itemA.meta.duration - itemA.meta.firstBeat) / beatSec, totB = (itemB.meta.duration - itemB.meta.firstBeat) / (60 / (itemB.meta.bpm || 120));
                        const vA = spec.lanes?.find((l) => l.control === 'volume' && l.deck === 'A'), vB = spec.lanes?.find((l) => l.control === 'volume' && l.deck === 'B'), L = Math.max(1, spec.lengthBeats);
                        const path = (pts?: { beat: number; value: number }[]) => pts ? pts.map((q, i) => `${i ? 'L' : 'M'}${(q.beat / L * 200).toFixed(1)} ${(30 - q.value * 28).toFixed(1)}`).join(' ') : '';
                        return <>
                            <div className="g-pickkinds" role="group" aria-label="Transition shape">{PICK_KINDS.map((k) => <button key={k} type="button" className={'g-btn g-pickkind' + (kind === k ? ' on' : '')} aria-pressed={kind === k} disabled={spec.locked}
                                onClick={() => { const cur = spec.lengthBeats; const L2 = 256; stopPreview(); setSpec(applyPick(spec, k, L2, { a: itemA.meta, b: itemB.meta })); }}>{pickLabel(k)}</button>)}</div>
                            <div className="g-picklens" role="group" aria-label="Transition length"><span className="g-klabel">LENGTH</span><span className="g-btn tiny on" aria-disabled="true">64 bars (fixed)</span></div>
                            {kind && <svg className="g-pickprev" viewBox="0 0 200 32" width="100%" height="32" role="img" aria-label="Volume of A and B across the transition"><path d={path(vA?.points)} fill="none" stroke="currentColor" opacity="0.5" strokeWidth="1.5" /><path d={path(vB?.points)} fill="none" stroke="var(--accent, #1fa8c9)" strokeWidth="1.5" /></svg>}
                            <div className="g-row"><button type="button" className="g-btn" disabled={!!busy} onClick={() => { if (playing) stopPreview(); else void play(0); }}>{busy ? 'PREPARING…' : playing ? 'STOP' : 'PLAY THIS TRANSITION'}</button><button type="button" className="g-btn" disabled={!!busy} onClick={() => void exportWav()}>EXPORT WAV</button></div>
                            {align && align !== 'pending' && <p className={'g-simplefacts g-align' + (align.measured && align.within10 ? ' ok' : ' check')} role="status">{alignText(align)}</p>}
                            
                            {align === 'pending' && <p className="g-simplefacts">Checking beat alignment…</p>}
                            {!kind && <p className="g-simplefacts">Now: {spec.name || 'Auto blend'}{/\d+[- ]?(bar|beat)/i.test(spec.name || '') ? '' : ', ' + lengthLabel(spec.lengthBeats)} (from AUTO SET or the position you chose; its curves are not one of the shapes above). Pick a shape to replace it. Preview and export play exactly what you pick.</p>}
                        </>; })()}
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
    (window as unknown as { __g31studio: unknown }).__g31studio = { applyPick, shapeFor, buildMix, renderMixWav, timeline, correctedTimeline, defaultSpec, defaultCurves, newTransId, engine, linearBeats, flatBeats, evalCurve, applyMacros, buildSet, stretchPoolSize, renderSetWav, planSet };
}
