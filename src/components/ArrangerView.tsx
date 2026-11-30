'use client';
import { suggestSetBpm } from '../engine/genremap';
import { clampParamTimes } from '@/engine/safeparam';
import { Tip } from './Tip';
import { keyStyle } from '../engine/keycolor';
import { GenreChip, GenreFilter, genreKey } from './GenreChip';
import { trackLabel, plainName } from '../engine/tags';
import { TrustChips } from './TrustChips';
import { phaseReport, alignText } from '../engine/phaseoffline';
import { CHAINS, applyChain, suggestChain, autoChainOn } from '../engine/chains';
import { shapeFor } from '../engine/seamless';
import { auditSet } from '../knowledge/audit';
import { asTrack, trust, orderSet, setBpmFromFirst, pairReason, pairTransition, openerChoices, bigStretches, MAX_STRETCH_PCT } from '../engine/autoset';
import React, { useEffect, useMemo, useRef, useState, ReactNode } from 'react';
import { PluginPanel } from './PluginPanel';
import { PLUGIN_ORDER, PLUGIN_DEFS } from '../engine/plugins';
import { Splitter, loadLayout, saveLayout } from './Splitter';
import type { Engine, TrackMeta } from '../engine/engine';
import type { StudioHandle } from '../engine/studio';
import {
    TransitionSpec, TransitionCurves, StudioTrack, defaultSpec, evalCurve, xfadeGains, FX_DEFS, newTransId, savePreset,
} from '../engine/studio';
import { onsetsIn, measurePhase } from '../engine/phaseoffline';
import { timeline, prewarmStretch } from '../engine/studio';
import * as T32 from '../engine/transition32';
import * as HM from '../engine/harmony';
import { leadSeconds, builtLate } from '../engine/seeklead';
import { planSet, buildSet, renderSetWav, loadSet, saveSet, clearSet, SetPlan } from '../engine/arranger';
import { StudioView, StudioItem, resampleCurves } from './StudioView';
import { Bands, computeBands, drawBandColumn, transitionBandGains } from '../engine/bands';

/** one hue per lane, aqua first (the brand accent), then warm and cool neighbours so lanes read apart at a glance */
const LANE_COLORS = ['#19A9DC', '#E4795C', '#DDA23A', '#8C7BDB', '#3DB59A', '#D8689A'];
const laneColor = (ix: number) => LANE_COLORS[ix % LANE_COLORS.length];
const TAKES_KEY = 'gate31.studio.takes.v1';
const jk = (j: { aTrackId: string; bTrackId: string }) => j.aTrackId + '|' + j.bTrackId;

const fmt = (s: number) => { s = Math.max(0, s); const m = Math.floor(s / 60); return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`; };

/** mini curve preview for a transition slot: the A-out / B-in gain shape across the blend */
function MiniCurve({ spec }: { spec: TransitionSpec }) {
    const W = 74, H = 30, N = 16;
    const mk = (role: 'A' | 'B') => {
        let d = '';
        for (let i = 0; i <= N; i++) {
            const b = (i / N) * Math.max(1, Math.round(spec.lengthBeats));
            const x = evalCurve(spec.curves.xfade, b);
            const g = role === 'A' ? xfadeGains(x).gA : xfadeGains(x).gB;
            d += `${i === 0 ? 'M' : 'L'}${(4 + (i / N) * (W - 8)).toFixed(1)} ${(H - 5 - g * (H - 10)).toFixed(1)}`;
        }
        return d;
    };
    return <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} className="g-arrmini" aria-hidden>
        <path d={mk('A')} fill="none" stroke="var(--wave)" strokeWidth={1.8} strokeLinecap="round" />
        <path d={mk('B')} fill="none" stroke="var(--accent)" strokeWidth={1.8} strokeLinecap="round" />
    </svg>;
}


/** waveform of the part of a track that actually plays in the set (source seconds from..to), drawn from the stored 100-per-second peaks */
function Waveform({ hi, from, to, width, height, color, bands, gains, gainAt, gainSig, meta }: { hi: Float32Array; from: number; to: number; width: number; height: number; color: string; bands?: Bands; gains?: [number, number, number]; gainAt?: (srcSec: number) => [number, number, number]; gainSig?: string; meta: { bpm: number; firstBeat: number; grid?: { beat_events: { time_seconds: number; beat_in_bar: number; bar_index: number }[] } } }) {
    const ref = useRef<HTMLCanvasElement | null>(null);
    useEffect(() => {
        const c = ref.current; if (!c) return;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        c.width = Math.round(width * dpr); c.height = Math.round(height * dpr);
        const g = c.getContext('2d'); if (!g) return;
        g.clearRect(0, 0, c.width, c.height);
        const css = getComputedStyle(c);
        void css;
        const grad = g.createLinearGradient(0, 0, 0, c.height);
        grad.addColorStop(0, color + 'AA'); grad.addColorStop(0.5, color); grad.addColorStop(1, color + 'AA');
        g.fillStyle = grad;
        g.globalAlpha = 0.92;
        const i0 = Math.max(0, Math.floor(from * 100)), i1 = Math.min(hi.length, Math.max(i0 + 1, Math.ceil(to * 100)));
        const mid = c.height / 2, per = (i1 - i0) / c.width;
        let mx = 0; for (let i = i0; i < i1; i++) if (hi[i] > mx) mx = hi[i];
        const norm = mx > 0 ? 1 / mx : 1;
        for (let x = 0; x < c.width; x += Math.max(1, Math.round(dpr))) {
            let m = 0; const a = i0 + Math.floor(x * per), b = Math.min(i1, i0 + Math.max(Math.floor((x + 1) * per), Math.floor(x * per) + 1));
            for (let i = a; i < b; i++) if (hi[i] > m) m = hi[i];
            const h = Math.max(1, Math.pow(m * norm, 0.8) * (c.height * 0.40));
            const bw = Math.max(1, Math.round(dpr * 1.4));
            if (bands) {
                const v: [number, number, number] = [0, 0, 0];
                for (let i = a; i < b; i++) { if (bands.low[i] > v[0]) v[0] = bands.low[i]; if (bands.mid[i] > v[1]) v[1] = bands.mid[i]; if (bands.high[i] > v[2]) v[2] = bands.high[i]; }
                drawBandColumn(g, x, bw, mid, c.height * 0.46, v, gainAt ? gainAt((a + b) / 200) : gains ?? [1, 1, 1]);
            } else g.fillRect(x, mid - h, bw, h * 2);
            x += bw - Math.max(1, Math.round(dpr));
        }
        // beat grid: what the analyser (and auto-quantize) decided. Downbeats are full-height bars with the bar number, other beats are short ticks.
        const span = Math.max(0.001, to - from), ppb = c.width / (span / (60 / Math.max(60, meta.bpm)));
        const ev = meta.grid?.beat_events;
        const beats: { t: number; down: boolean; bar: number }[] = [];
        if (ev && ev.length) { for (const b of ev) if (b.time_seconds >= from && b.time_seconds <= to) beats.push({ t: b.time_seconds, down: b.beat_in_bar === 1, bar: b.bar_index + 1 }); }
        else if (meta.bpm > 0) { const bl = 60 / meta.bpm; for (let k = Math.ceil((from - meta.firstBeat) / bl); meta.firstBeat + k * bl <= to; k++) beats.push({ t: meta.firstBeat + k * bl, down: ((k % 4) + 4) % 4 === 0, bar: Math.floor(k / 4) + 1 }); }
        const showBeats = ppb >= 5 * dpr, barEvery = ppb * 4 >= 7 * dpr ? 1 : 4;
        g.globalAlpha = 1; g.font = `700 ${Math.round(9 * dpr)}px Montserrat, sans-serif`; g.textBaseline = 'top';
        let lastLabel = -1e9;
        for (const b of beats) {
            const x = Math.round(((b.t - from) / span) * c.width);
            if (b.down) {
                if (b.bar % barEvery !== 1 && barEvery > 1) continue;
                g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(x - Math.round(dpr), 0, Math.round(dpr * 2.4), c.height);
                g.fillStyle = color; g.fillRect(x - Math.round(dpr * 0.5), 0, Math.max(1, Math.round(dpr * 1.2)), c.height);
                if (x - lastLabel > 26 * dpr) { const tw = g.measureText(String(b.bar)).width; g.fillStyle = 'rgba(255,255,255,.88)'; g.fillRect(x + 2 * dpr, c.height - 15 * dpr, tw + 6 * dpr, 12 * dpr); g.fillStyle = '#1d2738'; g.fillText(String(b.bar), x + 5 * dpr, c.height - 14 * dpr); lastLabel = x; }
            } else if (showBeats) {
                g.fillStyle = 'rgba(255,255,255,.6)'; g.fillRect(x, 0, Math.max(1, Math.round(dpr)), c.height * 0.22); g.fillRect(x, c.height * 0.78, Math.max(1, Math.round(dpr)), c.height * 0.22);
                g.fillStyle = 'rgba(30,40,60,.35)'; g.fillRect(x, c.height * 0.22, Math.max(1, Math.round(dpr * 0.6)), c.height * 0.56);
            }
        }
    }, [hi, from, to, width, height, color, bands, gains, gainSig, meta.bpm, meta.firstBeat, meta.grid, typeof document !== 'undefined' ? document.documentElement.dataset.theme : '']);
    return <canvas ref={ref} className="g-clipwave" style={{ width, height }} />;
}

/** the crossfade drawn across the whole transition zone: A fades out, B fades in */
function ZoneCurve({ spec, ca, cb }: { spec: TransitionSpec; ca: string; cb: string }) {
    const N = 24;
    const mk = (role: 'A' | 'B') => {
        let d = '';
        for (let i = 0; i <= N; i++) {
            const b = (i / N) * Math.max(1, Math.round(spec.lengthBeats));
            const x = evalCurve(spec.curves.xfade, b);
            const g = role === 'A' ? xfadeGains(x).gA : xfadeGains(x).gB;
            d += `${i === 0 ? 'M' : 'L'}${(i / N * 100).toFixed(1)} ${(92 - g * 84).toFixed(1)}`;
        }
        return d;
    };
    // the other drawn lanes that make this transition type different: filter amount (dashed) and where the low end hands over (tick)
    const L = Math.max(1, Math.round(spec.lengthBeats));
    let fd = '', fmax = 0; for (let i = 0; i <= N; i++) { const v = evalCurve(spec.curves.filter, (i / N) * L); fmax = Math.max(fmax, v); fd += `${i === 0 ? 'M' : 'L'}${(i / N * 100).toFixed(1)} ${(92 - v * 84).toFixed(1)}`; }
    let swapX = -1; { let prev = evalCurve(spec.curves.eqLow, 0); for (let i = 1; i <= 48; i++) { const v = evalCurve(spec.curves.eqLow, (i / 48) * L); if (prev < 0.5 && v >= 0.5) { swapX = (i / 48) * 100; break; } prev = v; } }
    return <svg className="g-zcurve" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden>
        {swapX >= 0 && <line x1={swapX} x2={swapX} y1={6} y2={94} stroke="currentColor" strokeOpacity={0.45} strokeWidth={1.4} strokeDasharray="3 3" vectorEffect="non-scaling-stroke" />}
        {fmax > 0.05 && <path d={fd} fill="none" stroke="currentColor" strokeOpacity={0.6} strokeWidth={1.6} strokeDasharray="4 3" vectorEffect="non-scaling-stroke" />}
        <path d={mk('A')} fill="none" stroke={ca} strokeWidth={2.4} vectorEffect="non-scaling-stroke" strokeLinecap="round" />
        <path d={mk('B')} fill="none" stroke={cb} strokeWidth={2.4} vectorEffect="non-scaling-stroke" strokeLinecap="round" />
    </svg>;
}

/** tiny waveform for a library row */
function RowWave({ hi, color, bands }: { hi: Float32Array; color: string; bands?: Bands }) {
    const ref = useRef<HTMLCanvasElement | null>(null);
    useEffect(() => {
        const c = ref.current; if (!c) return; const g = c.getContext('2d'); if (!g) return;
        const W = 64, H = 26, dpr = 2; c.width = W * dpr; c.height = H * dpr; g.clearRect(0, 0, c.width, c.height);
        g.fillStyle = color; const n = hi.length, per = n / W; let mx = 0;
        if (bands) { const bn = bands.low.length, bp = bn / W; for (let x = 0; x < W; x += 2) { const v: [number, number, number] = [0, 0, 0]; for (let i = Math.floor(x * bp); i < Math.min(bn, Math.floor((x + 2) * bp)); i++) { if (bands.low[i] > v[0]) v[0] = bands.low[i]; if (bands.mid[i] > v[1]) v[1] = bands.mid[i]; if (bands.high[i] > v[2]) v[2] = bands.high[i]; } drawBandColumn(g, x * dpr, 2.2 * dpr, c.height / 2, H * 0.46 * dpr, v, [1, 1, 1]); } return; } for (let i = 0; i < n; i += 3) if (hi[i] > mx) mx = hi[i];
        for (let x = 0; x < W; x += 2) { let m = 0; for (let i = Math.floor(x * per); i < Math.min(n, Math.floor((x + 2) * per)); i += 2) if (hi[i] > m) m = hi[i]; const h = Math.max(1, (m / (mx || 1)) * H * 0.42 * dpr); g.fillRect(x * dpr, c.height / 2 - h, 2.2 * dpr, h * 2); }
    }, [hi, color, bands]);
    return <canvas ref={ref} className="g-rowwave" style={{ width: 64, height: 26 }} aria-hidden />;
}

export function ArrangerView({ loops, active = true, engine, items, demoBufs, setStatus, onLoadDecks, onImport, assistants, addRequest, onAddHandled, onGridEdit }: {
    onGridEdit?: (m: TrackMeta) => void;
    /** the loop slots (owned by App, they play through the shared engine master); collapsed by default */
    loops?: ReactNode;
    active?: boolean;
    engine: Engine;
    items: StudioItem[];
    demoBufs: Record<string, AudioBuffer>;
    setStatus: (s: string) => void;
    onLoadDecks: (a: StudioItem, b: StudioItem) => void;
    onImport?: (files: FileList) => void;
    /** the Auto assistants panel (set key, auto-sync, Auto-DJ), owned by App */
    assistants?: ReactNode;
    /** a library row sent to Studio from Live: add that track to the set once */
    addRequest?: { id: string; n: number } | null;
    onAddHandled?: () => void;
}) {
    const [trackIds, setTrackIds] = useState<string[]>([]);
    const [joins, setJoins] = useState<TransitionSpec[]>([]);
    const [openJoin, setOpenJoin] = useState<number | null>(null);
        const [showAdv, setShowAdv] = useState(false);
    const [libOpen, setLibOpen] = useState(false);
    const [bandMap, setBandMap] = useState<Record<string, Bands>>({});
    const [dockOpen, setDockOpen] = useState(true);
    const [dock, setDock] = useState<'transition' | 'auto' | 'decks'>('transition');
    const [takes, setTakes] = useState<Record<string, TransitionSpec[]>>({});
    const [takeIx, setTakeIx] = useState<Record<string, number>>({});
    const [query, setQuery] = useState('');
    const [genreSel, setGenreSel] = useState('');
    const [zoom, setZoom] = useState(1); const zoomRef = useRef(1); zoomRef.current = zoom;
    const [curveLane, setCurveLane] = useState<'xfade' | 'filter' | 'eqLow' | 'eqMid' | 'eqHigh'>('xfade');
    const pendScroll = useRef<number | null>(null);
    const edRef = useRef<{ kind: 'pt' | 'start' | 'end' | 'bass'; beat?: number; x0: number; orig: TransitionSpec; top: number; h: number } | null>(null);
    const [boxW, setBoxW] = useState(900);
    const scrollRef = useRef<HTMLDivElement | null>(null);
    // Follow: the view chases the playhead. Any manual scroll or zoom gesture turns it off until the Follow button is pressed.
    const followRef = useRef(true), progAt = useRef(0); const [follow, setFollowUi] = useState(true);
    const setFollow = (v: boolean) => { followRef.current = v; setFollowUi(v); };
    const [exportPct, setExportPct] = useState<number | null>(null);
    const [hydrated, setHydrated] = useState(false);
    const bufsRef = useRef(new Map<string, AudioBuffer>());
    const handleRef = useRef<StudioHandle | null>(null);
    const [playing, setPlaying] = useState(false);
    const [preparing, setPreparing] = useState(false); const [seekMark, setSeekMark] = useState<number | null>(null); // where the last click asked to play from, shown until the new graph is running
    // playback position lives in refs and is written straight to the DOM each frame; only a change of the sounding track re-renders
    const playXRef = useRef(0), headEl = useRef<HTMLDivElement>(null), timeEl = useRef<HTMLSpanElement>(null), liveRef = useRef<{ pps: number; starts: number[] | null; total: number }>({ pps: 1, starts: null, total: 0 });
    const [nowIxS, setNowIx] = useState(-1);
    const setPlayX = (e: number) => { playXRef.current = e; };

    const stopSet = () => { handleRef.current?.stop(); handleRef.current = null; setPlaying(false); setPlayX(0); };
    useEffect(() => () => { handleRef.current?.stop(); handleRef.current = null; }, []);
    // any edit to the set stops playback: what you hear always matches what is on screen
    // edits never stop the music: the schedule is rebuilt from the playhead (see liveRebuild below)
    useEffect(() => {
        if (!playing) return;
        let raf = 0;
        const u = () => {
            raf = requestAnimationFrame(u);
            const h = handleRef.current; if (!h) return;
            const e = h.elapsed(engine.ctx.currentTime);
            if (e >= h.duration) { stopSet(); setStatus('Set preview finished.'); return; }
            playXRef.current = e; const L = liveRef.current;
            // layout reads first, then writes: reading scrollLeft/clientWidth after writing the playhead position forced a synchronous layout of the whole set view every frame
            const sc = scrollRef.current, x = e * L.pps; let nl = -1; if (sc && followRef.current) { const sl = sc.scrollLeft, cw = sc.clientWidth; if (x < sl + 20 || x > sl + cw - 60) nl = Math.max(0, x - cw * 0.25); }
            if (headEl.current) headEl.current.style.left = x + 'px';
            if (timeEl.current) timeEl.current.firstChild && (timeEl.current.firstChild.textContent = fmt(e));
            if (sc && nl >= 0) { progAt.current = performance.now(); sc.scrollLeft = nl; }
            if (L.starts) { let k = 0; for (let i = 0; i < L.starts.length; i++) if (e >= L.starts[i]) k = i; setNowIx(k); }
        };
        raf = requestAnimationFrame(u);
        return () => cancelAnimationFrame(raf);
    }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps

    // hydrate the saved set once items exist (metas must be resolvable)
    useEffect(() => {
        if (hydrated || !items.length) return;
        const saved = loadSet();
        if (saved) {
            const ids = saved.trackIds.filter((id) => items.some((i) => i.meta.id === id));
            const js = (saved.joins || []).filter((j) => ids.includes(j.aTrackId) && ids.includes(j.bTrackId));
            setTrackIds(ids);
            setJoins(rejoin(ids, js)); // a saved set that lost transitions gets them rebuilt, so the panel never says to add tracks that are already there
        }
        try { const t = JSON.parse(localStorage.getItem(TAKES_KEY) || 'null'); if (t && t.takes) { setTakes(t.takes); setTakeIx(t.ix || {}); } } catch { /* ignore */ }
        setHydrated(true);
    }, [items, hydrated]);

    // persist every change (after hydration)
    useEffect(() => {
        if (hydrated) saveSet({ name: 'My set', trackIds, joins });
    }, [trackIds, joins, hydrated]);
    useEffect(() => { if (hydrated) { try { localStorage.setItem(TAKES_KEY, JSON.stringify({ takes, ix: takeIx })); } catch { /* blocked */ } } }, [takes, takeIx, hydrated]);
    useEffect(() => { if (openJoin === null && joins.length) setOpenJoin(0); if (openJoin !== null && openJoin >= joins.length) setOpenJoin(joins.length ? joins.length - 1 : null); }, [joins.length, openJoin]); // eslint-disable-line react-hooks/exhaustive-deps

    /** takes: several versions of one transition between the same two tracks; the active one plays and exports */
    const takesFor = (j: TransitionSpec): TransitionSpec[] => takes[jk(j)] ?? [j];
    const curTake = (j: TransitionSpec) => Math.min(takeIx[jk(j)] ?? 0, takesFor(j).length - 1);
    const editJoin = (k: number, ns: TransitionSpec) => {
        const key = jk(ns); const at = Math.min(takeIx[key] ?? 0, (takes[key] ?? [ns]).length - 1);
        setJoins((prev) => prev.map((x, n) => (n === k ? ns : x)));
        setTakes((t) => { const arr = [...(t[key] ?? [ns])]; arr[at] = ns; return { ...t, [key]: arr }; });
    };
    const switchTake = (k: number, i: number) => {
        const j = joins[k]; const arr = takesFor(j); if (!arr[i]) return;
        setTakeIx((t) => ({ ...t, [jk(j)]: i }));
        setJoins((prev) => prev.map((x, n) => (n === k ? { ...arr[i], masterBpm: x.masterBpm } : x)));
        setStatus(`Transition ${k + 1}: ${arr[i].name} is now the one in the set.`);
    };
    const addTake = (k: number) => {
        const j = joins[k]; const arr = takesFor(j); if (arr.length >= 6) { setStatus('Up to 6 takes per transition. Delete one first.'); return; }
        const clone: TransitionSpec = JSON.parse(JSON.stringify(j)); clone.id = newTransId(); clone.name = `Take ${arr.length + 1}`; clone.locked = false;
        setTakes((t) => ({ ...t, [jk(j)]: [...arr, clone] }));
        setTakeIx((t) => ({ ...t, [jk(j)]: arr.length }));
        setJoins((prev) => prev.map((x, n) => (n === k ? clone : x)));
        setStatus(`${clone.name} added. Change it, press play in the editor to hear it, then switch between takes.`);
    };
    const deleteTake = (k: number) => {
        const j = joins[k]; const arr = takesFor(j); if (arr.length < 2) return; const at = curTake(j);
        const next = arr.filter((_, n) => n !== at); const to = Math.max(0, at - 1);
        setTakes((t) => ({ ...t, [jk(j)]: next })); setTakeIx((t) => ({ ...t, [jk(j)]: to }));
        setJoins((prev) => prev.map((x, n) => (n === k ? { ...next[to], masterBpm: x.masterBpm } : x)));
    };
    const keepTake = (k: number) => {
        const j = joins[k]; const name = prompt('Name for this transition:', `${metas[k]?.name ?? 'A'} to ${metas[k + 1]?.name ?? 'B'}`); if (!name) return;
        savePreset({ name, lengthBeats: j.lengthBeats, slideBeats: j.slideBeats, curves: JSON.parse(JSON.stringify(j.curves)), fx: JSON.parse(JSON.stringify(j.fx)) });
        setStatus(`"${name}" saved to your transitions on this device. Find it in the Preset list of any transition.`);
    };

        useEffect(() => {
        const el = scrollRef.current; if (!el) return;
        const pts = new Map<number, number>(); let pd = 0, pz = 1;
        const onScroll = () => { if (performance.now() - progAt.current > 120 && followRef.current) setFollow(false); };
        const onWheel = (e: WheelEvent) => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); setFollow(false); setZoom((z) => Math.max(0.5, Math.min(6, z * Math.exp(-e.deltaY * 0.01)))); } else if (e.deltaX || e.shiftKey) setFollow(false); };
        const pdn = (e: PointerEvent) => { if (e.pointerType !== 'touch') return; pts.set(e.pointerId, e.clientX); if (pts.size === 2) { const [a, b] = [...pts.values()]; pd = Math.abs(a - b) || 1; pz = zoomRef.current; } };
        const pmv = (e: PointerEvent) => { if (e.pointerType !== 'touch' || !pts.has(e.pointerId)) return; pts.set(e.pointerId, e.clientX); if (pts.size === 2) { const [a, b] = [...pts.values()]; setFollow(false); setZoom(Math.max(0.5, Math.min(6, pz * (Math.abs(a - b) || 1) / pd))); } };
        const pup = (e: PointerEvent) => { pts.delete(e.pointerId); };
        el.addEventListener('scroll', onScroll, { passive: true }); el.addEventListener('wheel', onWheel, { passive: false });
        el.addEventListener('pointerdown', pdn); el.addEventListener('pointermove', pmv); el.addEventListener('pointerup', pup); el.addEventListener('pointercancel', pup);
        const off = () => { el.removeEventListener('scroll', onScroll); el.removeEventListener('wheel', onWheel); el.removeEventListener('pointerdown', pdn); el.removeEventListener('pointermove', pmv); el.removeEventListener('pointerup', pup); el.removeEventListener('pointercancel', pup); };
        const ro = new ResizeObserver(() => setBoxW(el.clientWidth)); ro.observe(el); setBoxW(el.clientWidth);
        return () => { ro.disconnect(); off(); };
    }, [items.length]);
    const suggested = (() => { const m = items.find((i) => i.meta.id === trackIds[0])?.meta; return m ? suggestSetBpm(m.bpm, m.genre) : { bpm: 120, family: null }; })();
    const firstTrackBpm = suggested.bpm;
    const setBpm = joins.length ? joins[0].masterBpm : firstTrackBpm;
    const advOpen = false; // Advanced transition tools removed (remove-37)
    const [tStyle, setTStyle] = useState<'32bar' | 'classic'>(() => { try { return localStorage.getItem('gate31.autoset.style') === 'classic' ? 'classic' : '32bar'; } catch { return '32bar'; } });
    const [loopsOpen, setLoopsOpen] = useState(() => { try { return localStorage.getItem('gate31.studio.loopsOpen') === '1'; } catch { return false; } });
    useEffect(() => { engine.studioBpm = active && joins.length ? setBpm : null; return () => { engine.studioBpm = null; }; }, [active, setBpm, joins.length, engine]);

    /** keep a join object when its pair still exists after a reorder/removal; otherwise a fresh default at the set BPM */
    const rejoin = (ids: string[], prev: TransitionSpec[]): TransitionSpec[] =>
        ids.slice(1).map((b, k) => {
            const a = ids[k];
            const kept = prev.find((j) => j.aTrackId === a && j.bTrackId === b);
            if (kept) return kept;
            const ma = items.find((i) => i.meta.id === a)!.meta, mb = items.find((i) => i.meta.id === b)!.meta;
            const fresh = { ...defaultSpec(ma, mb), masterBpm: setBpm };
            const sid = autoChainOn() ? suggestChain(ma.genre?.name, mb.genre?.name) : null, ch = sid ? CHAINS.find((c) => c.id === sid) : undefined;
            return ch ? applyChain(fresh, ch) : fresh;
        });

    const lastReq = useRef(0);
    useEffect(() => {
        if (!addRequest || !hydrated || addRequest.n === lastReq.current) return;
        lastReq.current = addRequest.n;
        if (items.some((i) => i.meta.id === addRequest.id) && !trackIds.includes(addRequest.id)) addTrack(addRequest.id);
        onAddHandled?.();
    }, [addRequest, hydrated]); // eslint-disable-line react-hooks/exhaustive-deps
    const addTrack = (id: string) => {
        pushUndo();
        const ids = [...trackIds, id];
        setTrackIds(ids);
        setJoins((prev) => rejoin(ids, prev));
        const it = items.find((i) => i.meta.id === id);
        setStatus(`Studio: "${it?.meta.name}" added to the set (${ids.length} tracks).`);
    };
    const removeTrack = (ix: number) => {
        pushUndo();
        const ids = trackIds.filter((_, k) => k !== ix);
        setTrackIds(ids);
        setJoins((prev) => rejoin(ids, prev));
        setOpenJoin(null);
    };
    // undo / redo for the set's structure (order, adds, removes)
    const undoRef = useRef<{ ids: string[]; joins: TransitionSpec[] }[]>([]), redoRef = useRef<{ ids: string[]; joins: TransitionSpec[] }[]>([]);
    const [, bumpHist] = useState(0);
    const pushUndo = () => { undoRef.current.push({ ids: trackIds, joins }); if (undoRef.current.length > 50) undoRef.current.shift(); redoRef.current = []; bumpHist((n) => n + 1); };
    const undo = () => { const h = undoRef.current.pop(); if (!h) return; redoRef.current.push({ ids: trackIds, joins }); setTrackIds(h.ids); setJoins(h.joins); setOpenJoin(null); bumpHist((n) => n + 1); };
    const redo = () => { const h = redoRef.current.pop(); if (!h) return; undoRef.current.push({ ids: trackIds, joins }); setTrackIds(h.ids); setJoins(h.joins); setOpenJoin(null); bumpHist((n) => n + 1); };
    // drag a lane header by its grip to re-order; the timeline and transitions follow live
    const [dragIx, setDragIx] = useState<number | null>(null), [dragDy, setDragDy] = useState(0);
    const rowDrag = useRef<{ from: number; cur: number; y0: number } | null>(null);
    const moveTrack = (from: number, to: number) => {
        if (from === to || to < 0 || to >= trackIds.length) return;
        const ids = [...trackIds]; const [x] = ids.splice(from, 1); ids.splice(to, 0, x);
        setTrackIds(ids);
        setJoins((prev) => rejoin(ids, prev));
        setOpenJoin(null);
    };
    const setMasterBpm = (bpm: number) => {
        const b = Math.max(60, Math.min(200, Math.round(bpm * 10) / 10));
        setJoins((prev) => prev.map((j) => ({ ...j, masterBpm: b })));
    };

    const metas = useMemo(() => trackIds.map((id) => items.find((i) => i.meta.id === id)?.meta).filter((m): m is NonNullable<typeof m> => !!m), [trackIds, items]);
    const plan = useMemo<SetPlan | null>(() => {
        if (metas.length < 2 || joins.length !== metas.length - 1) return null;
        try { return planSet(joins, metas); } catch { return null; }
    }, [metas, joins]);
    const totalSec = plan ? plan.duration : metas.length === 1 ? metas[0].duration : 0;

    const bufFor = async (it: StudioItem): Promise<AudioBuffer> => {
        const c = bufsRef.current; const hit = c.get(it.meta.id); if (hit) return hit;
        // one decode per track: callers that arrive while it is running wait for the same promise (a second full decode of a long track is hundreds of MB)
        const fl = decFlight.current, run = fl.get(it.meta.id); if (run) return run;
        engine.init();
        const p = (async () => { const buf = it.demo ? demoBufs[it.demo] : await engine.decode(it.file!); c.set(it.meta.id, buf); return buf; })();
        fl.set(it.meta.id, p); try { return await p; } finally { fl.delete(it.meta.id); }
    };
    const decFlight = useRef(new Map<string, Promise<AudioBuffer>>());

    // 3-band colours for every lane (decoded once, cached by track id)
    useEffect(() => {
        let dead = false;
        (async () => {
            for (const id of trackIds) {
                const it = items.find((i) => i.meta.id === id); if (!it || it.meta.bands || bandMap[id]) continue;
                try { const buf = await bufFor(it); if (dead) return; const bd = computeBands(buf); setBandMap((m) => ({ ...m, [id]: bd })); } catch { /* keep the single-colour wave */ }
            }
        })();
        return () => { dead = true; };
    }, [trackIds, items]); // eslint-disable-line react-hooks/exhaustive-deps

    // panel sizes (drag the splitters); remembered across refresh
    const [layout, setLayoutState] = useState<Record<string, number>>({});
    useEffect(() => { setLayoutState(loadLayout()); }, []);
    const setL = (k: string, v: number) => setLayoutState((l) => { const n = { ...l, [k]: v }; saveLayout(n); return n; });
    const dockH = layout.dockH ?? 0;
    const libW = layout.libW ?? 280, bodyH = layout.bodyH ?? 0;
    const dirtyRef = useRef(false);
    useEffect(() => {
        if (!handleRef.current) return;
        if (metas.length < 2 || joins.length !== metas.length - 1) { stopSet(); return; }
        const t = setTimeout(() => {
            const h = handleRef.current; if (!h) return;
            if (preparing) { dirtyRef.current = true; return; }
            void liveRebuild();
        }, 700);
        return () => clearTimeout(t);
    }, [trackIds, joins]); // eslint-disable-line react-hooks/exhaustive-deps
    useEffect(() => { // verification handle: decoded audio + plan for the current set (read-only use)
        (window as unknown as { __g31arr: unknown }).__g31arr = { hm: HM, lv: T32, joins, planSet, renderSetWav, onsetsIn, timeline, measurePhase, tracks: async () => { const out: StudioTrack[] = []; for (const id of trackIds) { const it = items.find((i) => i.meta.id === id)!; out.push({ buf: await bufFor(it), meta: it.meta }); } return out; } };
    });
    /** re-schedule the set from the current position with the edited transitions; the old schedule is dropped only once the new one is built */
    const liveRebuild = async () => {
        const h = handleRef.current; if (!h) return;
        const pl = planSet(joins, metas);
        if (h.elapsed(engine.ctx.currentTime) + 0.4 >= pl.duration) { stopSet(); return; }
        await playSet(-1);
    };
    const buildMsRef = useRef(250);
    type OutHandle = StudioHandle & { out?: GainNode };
    /** seek < 0 = handoff while playing: the new graph is built on its own gain, starts exactly on the old playhead and the old one fades out over 20 ms */
    const busyRef = useRef(false), pendingSeekRef = useRef(0), genRef = useRef(0);
    /** drop any build in flight (its result is thrown away when it lands) and clear the busy flags, so the next PLAY SET is never swallowed */
    const drawerStop = useRef<(() => void) | null>(null);
    const cancelBuilds = () => { genRef.current++; busyRef.current = false; pendingSeekRef.current = 0; dirtyRef.current = false; setPreparing(false); setSeekMark(null); };
    const playSet = async (seek = 0) => {
        const handoff = seek < 0 || (playing && seek > 0 && !!handleRef.current); // an edit rebuild (seek < 0) or a click-to-seek while playing: crossfade, never a hard cut
        if (!seek && handleRef.current) { stopSet(); return; } // the handle, not the React flag, says whether a set is sounding: a stale flag made the first PLAY SET after OPEN IN LIVE a no-op
        if (metas.length < 2 || joins.length !== metas.length - 1) return;
        if (preparing || busyRef.current) { if (seek > 0) pendingSeekRef.current = seek; return; } // a click during a build is kept (the last one wins) and runs when the build ends, never dropped
        drawerStop.current?.(); // one owner of sound: the drawer's transition preview stops before the set preview starts
        busyRef.current = true; const myGen = genRef.current;
        clampParamTimes(); engine.init(); setPreparing(true);
        try {
            const tracks: StudioTrack[] = [];
            const tDec0 = performance.now();
            for (const id of trackIds) { const it = items.find((i) => i.meta.id === id)!; tracks.push({ buf: await bufFor(it), meta: it.meta }); }
            const decodeMs = Math.round(performance.now() - tDec0);
            if (genRef.current !== myGen) return;
            const ctx = engine.ctx;
            let h: OutHandle | null = null, T = 0, at = 0, tries = 0;
            setStatus('Preparing the set to play from here. Long tracks can take a few seconds.');
            while (!h && tries++ < 4) {
                const old = handleRef.current as OutHandle | null;
                const lead = leadSeconds(buildMsRef.current, tries, handoff);
                T = ctx.currentTime + (handoff || tries > 1 || buildMsRef.current > 0 ? lead : 0.1);
                at = seek < 0 && old ? old.elapsed(T) : Math.max(0, seek);
                const out = ctx.createGain(); out.gain.value = 0; out.connect(engine.master);
                const b0 = performance.now();
                const nh = await buildSet(ctx, tracks, joins, out, engine.stretchFn, T, at) as OutHandle; nh.out = out;
                buildMsRef.current = performance.now() - b0;
                if (genRef.current !== myGen) { nh.stop(); try { out.disconnect(); } catch { /* */ } return; } // cancelled while building (OPEN IN LIVE, re-entry): never start it
                (window as unknown as { __g31dbg?: unknown }).__g31dbg = nh;
                (window as unknown as { __g31playT?: unknown }).__g31playT = { seek, decodeMs, buildMs: Math.round(buildMsRef.current), tracks: tracks.length, tries, T, at, nowAfterBuild: ctx.currentTime, late: builtLate(ctx.currentTime, T) };
                if (builtLate(ctx.currentTime, T)) { nh.stop(); try { out.disconnect(); } catch { /* */ } continue; } // built too late to land on the playhead: retry with more lead
                out.gain.setValueAtTime(0, T); out.gain.linearRampToValueAtTime(1, T + 0.02);
                h = nh;
            }
            if (!h) throw new Error('late');
            const old = handleRef.current as OutHandle | null;
            if (old) {
                if (old.out && handoff) { old.out.gain.setValueAtTime(1, T); old.out.gain.linearRampToValueAtTime(0, T + 0.02); setTimeout(() => { old.stop(); try { old.out?.disconnect(); } catch { /* */ } }, Math.max(0, (T + 0.05 - ctx.currentTime) * 1000)); }
                else { old.stop(); try { old.out?.disconnect(); } catch { /* */ } }
            }
            handleRef.current = h; if (!handoff) { setPlayX(at); } setPlaying(true);
            const startWait = T - ctx.currentTime;
            if (startWait > 0.5) setStatus(`Starting in ${Math.ceil(startWait)} s. The set is prepared from this position.`);
            else setStatus('Playing the whole set with its transitions and effects. This is what the export will sound like.');
        } catch (err) { console.error('G31 playSet failed', err); setStatus('Could not play the set in this browser.'); }
        busyRef.current = false; setPreparing(false); if (!pendingSeekRef.current) setSeekMark(null);
        const ps = pendingSeekRef.current; pendingSeekRef.current = 0;
        if (ps > 0) setTimeout(() => { void playSetRef.current(ps); }, 30);
        else if (dirtyRef.current) { dirtyRef.current = false; void liveRebuild(); }
    };
    const playSetRef = useRef(playSet); playSetRef.current = playSet;
    // OPEN IN LIVE hands the sound to the live decks: the set preview must not keep running underneath them
    const openLive = (a: StudioItem, b: StudioItem) => { cancelBuilds(); stopSet(); setStatus('Set preview stopped. The pair is on the live decks.'); onLoadDecks(a, b); };
    // pre-load every track of the set into a stretch worklet while nothing plays, so the first click does not pay for the resample and copy
    useEffect(() => {
        let dead = false;
        const t = setTimeout(() => { (async () => {
            for (const id of trackIds) {
                if (dead || handleRef.current || busyRef.current || !engine.ctx) return;
                const it = items.find((i) => i.meta.id === id); if (!it) continue;
                try { const buf = await bufFor(it); if (dead || handleRef.current || busyRef.current) return; await prewarmStretch(engine.ctx, buf, engine.stretchFn); } catch { /* warming is only an optimisation */ }
            }
        })(); }, 400);
        return () => { dead = true; clearTimeout(t); };
    }, [trackIds, items]); // eslint-disable-line react-hooks/exhaustive-deps

    const exportSet = async () => {
        if (metas.length < 2 || joins.length !== metas.length - 1 || exportPct !== null) return;
        engine.init();
        setExportPct(0);
        try {
            const tracks: StudioTrack[] = [];
            for (const id of trackIds) {
                const it = items.find((i) => i.meta.id === id)!;
                tracks.push({ buf: await bufFor(it), meta: it.meta });
            }
            const r = await renderSetWav(48000, tracks, joins, engine.stretchFn, (f) => setExportPct(f));
            const u = URL.createObjectURL(r.blob); const l = document.createElement('a');
            l.href = u; l.download = 'gate31-set-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.wav'; l.click();
            setTimeout(() => URL.revokeObjectURL(u), 5000);
            setStatus(`Set exported (${fmt(r.seconds)}, ${tracks.length} tracks, WAV 24-bit 48 kHz).`);
        } catch { setStatus('Set export failed in this browser.'); }
        setExportPct(null);
    };

    const LANE_H = 78, RULER_H = 30, HDR_W = 172;
    const fitPps = Math.max(0.2, (boxW - 24) / Math.max(60, totalSec + 6));
    const pps = fitPps * zoom;
    const canvasW = Math.max(boxW, Math.ceil((totalSec + 6) * pps));
    const nLanes = trackIds.length;
    const zoomToJoin = (k: number) => {
        if (!plan || plan.joinStart[k] === undefined) return;
        const len = Math.max(4, plan.joinEnd[k] - plan.joinStart[k]);
        const z = Math.max(0.5, Math.min(80, ((boxW - 40) * 0.7) / len / fitPps));
        pendScroll.current = k; setZoom(z);
    };
    useEffect(() => {
        const k = pendScroll.current; if (k === null || !plan) return; pendScroll.current = null;
        const sc = scrollRef.current; if (!sc) return;
        const mid = (plan.joinStart[k] + plan.joinEnd[k]) / 2 * pps; sc.scrollLeft = Math.max(0, mid - sc.clientWidth / 2);
    }, [zoom]); // eslint-disable-line react-hooks/exhaustive-deps
    /** AUTO SET runs only after full analysis: key checked, beat grid with the drum check done (or tried and failed) */
    const pendingAnalysis = metas.filter((m) => m.keyConf === undefined || (!m.grid && !m.gridFailed) || (!!m.grid && !m.grid.drum_spans)).length;
    const [autoRep, setAutoRep] = useState<{ lines: string[]; bpm: number } | null>(null);
    /** AUTO SET: order the tracks, set the tempo from the opener, pick a transition for every pair. One undo step. */
    const autoSet = () => {
        if (metas.length < 2) return;
        const tr = metas.map(asTrack), ord = orderSet(tr, { openers: openerChoices(tr) }), ordered = ord.map((i) => metas[i]), ids = ordered.map((m) => m.id), bpm = setBpmFromFirst(tr[ord[0]], tr);
        const lines: string[] = [];
        const prevJoins = joins;
        const nj = ids.slice(1).map((b, k) => {
            const a = ids[k], ma = ordered[k], mb = ordered[k + 1];
            const kept = prevJoins.find((j) => j.aTrackId === a && j.bTrackId === b && j.locked);
            const why = pairReason(tr[ord[k]], tr[ord[k + 1]]);
            if (kept) { lines.push(`${k + 1}. ${plainName(ma.name)} to ${plainName(mb.name)}: kept your locked transition (${why})`); return { ...kept, masterBpm: bpm }; }
            const r = pairTransition(ma, mb, bpm, tStyle);
            lines.push(`${k + 1}. ${plainName(ma.name)} to ${plainName(mb.name)}: ${r.what} (${why})`);
            return r.spec;
        });
        pushUndo();
        setTrackIds(ids); setJoins(nj); setOpenJoin(null);
        const big = bigStretches(ordered.map((m, i) => ({ name: plainName(m.name), bpm: tr[ord[i]].bpm, bpmSure: tr[ord[i]].bpmSure })), bpm).map((x) => `${x.name} is ${Math.round(x.bpm)} BPM and would be stretched ${x.pct.toFixed(0)}% to match ${bpm}. Past ${MAX_STRETCH_PCT}% it can sound unnatural: leave it out or put it in another set`);
        const unsure = metas.map((m) => ({ n: plainName(m.name), t: trust(m) })).filter((x) => !x.t.bpmSure || !x.t.keySure || !x.t.beatsSure).map((x) => `${x.n}: ${[!x.t.bpmSure && 'tempo not sure', !x.t.keySure && x.t.keyWhy, !x.t.beatsSure && 'beats not sure outside the checked parts'].filter(Boolean).join(', ')}`);
        const viol = auditSet(ordered, nj, bpm, (m) => plainName(m.name)).filter((x) => x.rule !== 'R6-stretch-limit').map((x) => `Rule check, ${x.where}: ${x.text}`);
        setAutoRep({ lines: [...viol, ...big.map((x) => 'Big tempo jump: ' + x + '.'), ...(unsure.length ? ['Check first, not sure about: ' + unsure.join(' | ') + '. Those values were not used to pick anything.'] : ['Check first: tempo and key are sure on every track.']), `Opens with ${plainName(ordered[0].name)} at ${bpm} BPM. Set BPM is now ${bpm}.`, ...lines], bpm });
        setStatus(`Auto set: ${ids.length} tracks ordered, ${nj.length} transitions picked. You can undo it.`);
        // beat alignment of every picked join, measured on the decoded audio; reported as it comes in (NOT VERIFIED when it cannot be measured)
        void (async () => {
            for (let k = 0; k < nj.length; k++) {
                try {
                    const ia = items.find((i) => i.meta.id === ids[k]), ib = items.find((i) => i.meta.id === ids[k + 1]); if (!ia || !ib) continue;
                    const [ba, bb] = [await bufFor(ia), await bufFor(ib)], text = `${k + 1}. ${alignText(phaseReport(ba, bb, timeline(nj[k], ia.meta, ib.meta)))}`;
                    setAutoRep((r) => (r ? { ...r, lines: [...r.lines, text] } : r));
                } catch { setAutoRep((r) => (r ? { ...r, lines: [...r.lines, `${k + 1}. BEAT ALIGNMENT NOT VERIFIED (CHECK): the audio could not be read.`] } : r)); }
                await new Promise((res) => setTimeout(res, 20));
            }
        })();
    };
    const lanes = trackIds.map((id, ix) => {
        const it = items.find((i) => i.meta.id === id);
        if (!it) return null;
        let start = 0, stop = it.meta.duration, srcOff = 0, rate = 1;
        if (plan) {
            start = plan.starts[ix]; stop = plan.trackStop[ix];
            srcOff = ix > 0 ? plan.tls[ix - 1].tBin : 0;
            rate = ix < joins.length ? plan.tls[ix].rateA : plan.tls[ix - 1].rateB;
        }
        return { it, ix, start, stop, srcOff, rate };
    }).filter((l): l is NonNullable<typeof l> => !!l);
    const nowIx = playing && plan ? nowIxS : -1;
    liveRef.current = { pps, starts: plan ? plan.starts : null, total: totalSec };
    /** nudge the open transition by whole beats (Shift = a bar): start of the blend, or how far the next track slides under */
    const nudgeJoin = (what: 'start' | 'slide', beats: number) => {
        const k = openJ; if (k === null || !joins[k] || joins[k].locked || !metas[k]) return;
        const j = joins[k], m = metas[k];
        const total = Math.floor((m.duration - m.firstBeat) / (60 / (m.bpm || 120)));
        editJoin(k, what === 'start'
            ? { ...j, startBeatA: Math.max(0, Math.min(total - j.lengthBeats, j.startBeatA + beats)) }
            : { ...j, slideBeats: Math.max(-16, Math.min(16, j.slideBeats + beats)) });
    };
    const seekAt = (e: React.MouseEvent) => {
        if (!plan || (e.target as Element).closest('button:not(.g-zone)')) return; // a click on a transition zone seeks too (the zone still opens its editor)
        const r = e.currentTarget.getBoundingClientRect();
        const t = Math.max(0, Math.min(plan.duration - 0.1, (e.clientX - r.left) / pps));
        setSeekMark(Math.max(0.01, t)); void playSet(Math.max(0.01, t));
    };
    // keyboard: Space play/pause, arrows nudge the open transition (Shift = bar, Alt = slide the next track)
    const kbRef = useRef<(e: KeyboardEvent) => void>(() => undefined);
    kbRef.current = (e) => {
        if (!active) return;
        const tg = e.target as HTMLElement | null;
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !(tg && /^(INPUT|TEXTAREA|SELECT)$/.test(tg.tagName))) { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
        if (tg && (/^(INPUT|TEXTAREA|SELECT|BUTTON)$/.test(tg.tagName) || tg.isContentEditable || tg.getAttribute('role') === 'slider')) return;
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); return; }
        if (e.code === 'Space') { e.preventDefault(); void playSet(); return; }
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
            e.preventDefault(); const d = (e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 4 : 1);
            nudgeJoin(e.altKey ? 'slide' : 'start', d);
        }
    };
    useEffect(() => { const f = (e: KeyboardEvent) => kbRef.current(e); window.addEventListener('keydown', f); return () => window.removeEventListener('keydown', f); }, []);
    const tick = pps >= 14 ? 10 : pps >= 7 ? 20 : pps >= 3.5 ? 30 : 60;
    const ticks: number[] = []; for (let t = 0; t <= totalSec + 6; t += tick) ticks.push(t);
    const barPx = (4 * 60 / Math.max(60, setBpm)) * pps;
    const q = query.trim().toLowerCase();
    const shown = items.filter((i) => (!q || i.meta.name.toLowerCase().includes(q)) && (!genreSel || genreKey(i.meta.genre) === genreSel));
    const inspRef = useRef<HTMLDivElement | null>(null);
    const openJ = openJoin !== null && joins[openJoin] ? openJoin : null;
    const importBtn = onImport ? <label className="g-btn tiny file">IMPORT<input type="file" multiple accept="audio/*,.mp3,.wav,.flac,.m4a,.ogg,.aif,.aiff" onChange={(e) => { if (e.target.files) onImport(e.target.files); e.target.value = ''; }} /></label> : null;

    if (!items.length) return <div className="g-panel" style={{ marginTop: 12 }}><span className="g-ptitle">STUDIO</span><p className="g-empty">Your library is empty. Import tracks, then build your set here.</p><div className="g-row" style={{ justifyContent: 'center' }}>{importBtn}</div></div>;

    return <div className="g-studio">
        {/* transport bar */}
        <div className="g-trans">
            <button type="button" className={'g-tplay' + (playing ? ' on' : '')} disabled={metas.length < 2 || !joins.length || preparing}
                aria-label={playing ? 'Stop the set preview' : 'Play the whole set from the start, with transitions and effects'} onClick={() => void playSet()}>
                {playing ? <svg width={16} height={16} viewBox="0 0 16 16" aria-hidden><rect x={2} y={2} width={12} height={12} rx={2} fill="currentColor" /></svg>
                    : <svg width={16} height={16} viewBox="0 0 16 16" aria-hidden><path d="M3 1.5v13l11-6.5z" fill="currentColor" /></svg>}
                <span>{preparing ? 'PREPARING…' : playing ? 'STOP' : 'PLAY SET'}</span>
            </button>
            <div className="g-tread" aria-live="off"><span className="g-ptitle">POSITION</span><span className="g-tnum" ref={timeEl}>{fmt(playing ? playXRef.current : 0)} <i>/ {totalSec ? fmt(totalSec) : '–:––'}</i></span></div>
            <div className="g-tread"><span className="g-ptitle">SET BPM</span>
                <span className="g-bpm"><button type="button" className="g-step" aria-label="Lower the set BPM" disabled={!joins.length} onClick={() => setMasterBpm(setBpm - 1)}>−</button><span className="g-tnum" aria-live="polite">{setBpm.toFixed(0)}</span><button type="button" className="g-step" aria-label="Raise the set BPM" disabled={!joins.length} onClick={() => setMasterBpm(setBpm + 1)}>+</button></span>
                {suggested.family && trackIds.length > 0 && setBpm === suggested.bpm && <span className="g-bpmnote">Suggested from {suggested.family} (a guess). Change it if you like.</span>}</div>
            <span className="g-sp" />
            <div className="g-tzoom" role="group" aria-label="Timeline zoom"><button type="button" className="g-step" aria-label="Zoom out" disabled={zoom <= 0.5} onClick={() => setZoom((z) => Math.max(0.5, z / 1.5))}>−</button><span className="g-ptitle">ZOOM</span><button type="button" className="g-step" aria-label="Zoom in" disabled={zoom >= 80} onClick={() => setZoom((z) => Math.min(80, z * 1.5))}>+</button>
                <button type="button" className={'g-btn tiny' + (follow ? ' on' : '')} aria-pressed={follow} title={follow ? 'The view follows the music. Scroll sideways to look around.' : 'Free view. Press to jump back to the music.'} onClick={() => setFollow(!follow)}>{follow ? 'Following' : 'Follow'}</button></div>
            <button type="button" className="g-btn tiny g-autoset accent" disabled={metas.length < 2 || pendingAnalysis > 0} title={pendingAnalysis > 0 ? `Still analysing ${pendingAnalysis} track${pendingAnalysis > 1 ? 's' : ''} (tempo, beats, key). AUTO SET waits until every track is analysed.` : "Puts the tracks in a good order, sets the tempo from the first track and picks a transition for every pair. You can undo it."} onClick={autoSet}>{pendingAnalysis > 0 ? `ANALYSING ${pendingAnalysis}` : 'AUTO SET'}</button>
            <button type="button" className="g-btn tiny g-libtoggle" aria-expanded={libOpen} onClick={() => setLibOpen((v) => !v)}>LIBRARY</button>
            <button type="button" className={'g-arrexport g-texport' + (exportPct !== null ? ' busy' : '')} disabled={!joins.length || exportPct !== null || metas.length < 2}
                aria-label={exportPct !== null ? `Exporting the set, ${Math.round(exportPct * 100)} percent` : 'Export the whole set as one WAV file'} onClick={() => void exportSet()}>
                {exportPct !== null ? <>EXPORTING {Math.round(exportPct * 100)}%<i className="g-arrprog" style={{ width: `${Math.round(exportPct * 100)}%` }} /></> : 'EXPORT SET'}
            </button>
        </div>


        <div className={'g-studiobody' + (bodyH ? '' : ' fit')} style={{ ['--lib-w' as string]: libW + 'px', ...(bodyH ? { height: bodyH } : {}) }}>
            {/* library: always visible on laptop, a drawer on phones */}
            <aside className={'g-lib' + (libOpen ? ' open' : '')} aria-label="Library">
                <div className="g-row"><span className="g-ptitle">LIBRARY</span><span className="g-sp" />{importBtn}</div>
                <input className="g-libsearch" type="search" placeholder="Search tracks" aria-label="Search library" value={query} onChange={(e) => setQuery(e.target.value)} />
                <GenreFilter items={items} value={genreSel} onChange={setGenreSel} />
                <div className="g-liblist" role="list">
                    {shown.map((i) => { const inSet = trackIds.includes(i.meta.id); return <button type="button" role="listitem" key={i.meta.id} className={'g-librow' + (inSet ? ' in' : '')} draggable={!inSet}
                        onDragStart={(e) => { e.dataTransfer.setData('text/g31-track', i.meta.id); e.dataTransfer.effectAllowed = 'copy'; }}
                        disabled={inSet} onClick={() => { addTrack(i.meta.id); setLibOpen(false); }}
                        aria-label={inSet ? `${i.meta.name}, already in the set` : `Add ${i.meta.name} to the set`}>
                        <RowWave hi={i.meta.hi} bands={bandMap[i.meta.id] ?? i.meta.bands} color={laneColor(Math.max(0, items.findIndex((x) => x.meta.id === i.meta.id)))} />
                        {i.meta.art && <img className="g-art" src={i.meta.art} alt="" />}<span className="g-arrname"><b title={i.meta.name}>{trackLabel(i.meta)}{(engine.ready ? [0, 1] : []).filter((di) => engine.decks[di].meta?.id === i.meta.id && engine.decks[di].playing).map((di) => <em key={di} className="g-now">{di ? 'B' : 'A'} NOW PLAYING</em>)}</b><span className="g-arrmeta">{i.meta.grid?.tempo.variable ? <span className="g-drift"><Tip label="Tempo not steady" text="The beat of this track is not steady (it drifts from one fixed tempo). SYNC, loops and transitions use one tempo, so they may slip off the beat later in the track.">~</Tip></span> : null}{i.meta.bpm.toFixed(0)} BPM · {(() => { return <span className="g-kchip" style={keyStyle(i.meta.camelot) as React.CSSProperties}>{i.meta.camelot}</span>; })()} · {fmt(i.meta.duration)}</span><TrustChips m={i.meta} /></span>
                        <span className="g-libadd" title={inSet ? 'In the set' : 'Add to the set'}>{inSet ? '✓' : '+'}</span>
                    </button>; })}
                    {!shown.length && <p className="g-empty">No track matches "{query}".</p>}
                </div>
            </aside>

            <Splitter axis="x" label="Resize library" value={libW} min={180} max={520} def={280} onChange={(v) => setL('libW', v)} />
            {/* timeline */}
            <section className="g-tl" aria-label="Set timeline"
                onDragOver={(e) => { if (e.dataTransfer.types.includes('text/g31-track')) e.preventDefault(); }}
                onDrop={(e) => { const id = e.dataTransfer.getData('text/g31-track'); if (id && !trackIds.includes(id)) { e.preventDefault(); addTrack(id); } }}>
                <div className="g-tlhead" style={{ width: HDR_W }}>
                    <div style={{ height: RULER_H }} className="g-tlcorner"><span className="g-ptitle">TRACKS</span></div>
                    {lanes.map(({ it, ix }) => <div key={it.meta.id} className={'g-tlh' + (nowIx === ix ? ' now' : '') + (dragIx === ix ? ' dragging' : '')} style={{ height: LANE_H, ...(dragIx === ix ? { transform: `translateY(${dragDy}px)` } : {}) }}>
                        <span className="g-arrnum" style={{ background: laneColor(ix) }}>{ix + 1}</span>
                        <span className="g-tlhn"><b title={it.meta.name}>{trackLabel(it.meta)}</b><span className="g-arrmeta">{it.meta.grid?.tempo.variable ? <span className="g-drift"><Tip label="Tempo not steady" text="The beat of this track is not steady (it drifts from one fixed tempo). SYNC, loops and transitions use one tempo, so they may slip off the beat later in the track.">~</Tip></span> : null}{it.meta.bpm.toFixed(0)} BPM · {it.meta.camelot}<GenreChip g={it.meta.genre} /></span><TrustChips m={it.meta} /></span>
                        <button type="button" className="g-grip" aria-label={`Drag to re-order ${it.meta.name}. Or press Up and Down.`} title="Drag to change the order (Up/Down keys too)"
                            onPointerDown={(e) => { if (e.button !== 0) return; e.preventDefault(); (e.currentTarget as Element).setPointerCapture(e.pointerId); pushUndo(); rowDrag.current = { from: ix, cur: ix, y0: e.clientY }; setDragIx(ix); setDragDy(0); }}
                            onPointerMove={(e) => { const d = rowDrag.current; if (!d) return; const dy = e.clientY - d.y0; const to = Math.max(0, Math.min(nLanes - 1, Math.round(d.from + dy / LANE_H))); if (to !== d.cur) { moveTrack(d.cur, to); d.cur = to; setDragIx(to); } setDragDy(dy - (d.cur - d.from) * LANE_H); }}
                            onPointerUp={() => { rowDrag.current = null; setDragIx(null); setDragDy(0); }} onPointerCancel={() => { rowDrag.current = null; setDragIx(null); setDragDy(0); }}
                            onKeyDown={(e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); const to = ix + (e.key === 'ArrowUp' ? -1 : 1); if (to >= 0 && to < nLanes) { pushUndo(); moveTrack(ix, to); } } }}><i /><i /><i /></button>
                        <span className="g-tlhb">
                            <button type="button" aria-label={`Move ${it.meta.name} earlier`} disabled={ix === 0} onClick={() => moveTrack(ix, ix - 1)}>▲</button>
                            <button type="button" aria-label={`Move ${it.meta.name} later`} disabled={ix === nLanes - 1} onClick={() => moveTrack(ix, ix + 1)}>▼</button>
                            <button type="button" aria-label={`Remove ${it.meta.name} from the set`} onClick={() => removeTrack(ix)}>✕</button>
                        </span>
                    </div>)}
                </div>
                <div className="g-tlscroll" ref={scrollRef}>
                    <div className="g-tlcanvas" onClick={seekAt} title="Click anywhere to play from here" style={{ width: canvasW, height: RULER_H + nLanes * LANE_H + 6, ['--bar' as string]: `${barPx}px` }}>
                        <div className="g-ruler" style={{ height: RULER_H }}>{ticks.map((t) => <span key={t} style={{ left: t * pps }}>{fmt(t)}</span>)}</div>
                        <div className="g-lanebg" style={{ top: RULER_H, height: nLanes * LANE_H }} />
                        {lanes.map(({ it, ix, start, stop, srcOff, rate }) => <div key={it.meta.id} className={'g-clip' + (nowIx === ix ? ' now' : '')}
                            style={{ ['--c' as string]: laneColor(ix), left: start * pps, width: Math.max(8, (stop - start) * pps), top: RULER_H + ix * LANE_H + 6, height: LANE_H - 12 }}>
                            <Waveform hi={it.meta.hi} from={srcOff} to={srcOff + (stop - start) * rate} width={Math.max(8, Math.round((stop - start) * pps))} height={LANE_H - 12} color={laneColor(ix)} bands={bandMap[it.meta.id] ?? it.meta.bands} meta={it.meta}
                                gainSig={plan ? JSON.stringify([ix < joins.length ? joins[ix].curves : 0, ix > 0 ? joins[ix - 1].curves : 0, ix < joins.length ? joins[ix].lengthBeats : 0, ix > 0 ? joins[ix - 1].lengthBeats : 0, plan.joinStart[ix], plan.joinStart[ix - 1]]) : ''}
                                gainAt={plan ? (t) => {
                                    const setT = start + (t - srcOff) / rate; let g: [number, number, number] = [1, 1, 1];
                                    if (ix < joins.length) { const gj = transitionBandGains(joins[ix], 'A', (setT - plan.joinStart[ix]) / plan.tls[ix].beatLenMaster); g = [g[0] * gj[0], g[1] * gj[1], g[2] * gj[2]]; }
                                    if (ix > 0) { const gj = transitionBandGains(joins[ix - 1], 'B', (setT - plan.joinStart[ix - 1]) / plan.tls[ix - 1].beatLenMaster); g = [g[0] * gj[0], g[1] * gj[1], g[2] * gj[2]]; }
                                    return g;
                                } : undefined} />
                            <span className="g-clipname" title={it.meta.name}>{plainName(it.meta.name)}<i>{it.meta.bpm.toFixed(0)} · {it.meta.camelot}</i></span>
                        </div>)}
                        {plan && joins.map((j, k) => {
                            const x0 = plan.joinStart[k] * pps, w = Math.max(14, (plan.joinEnd[k] - plan.joinStart[k]) * pps);
                            return <button type="button" key={k} className={'g-zone' + (openJ === k ? ' on' : '')} aria-expanded={openJ === k}
                                aria-label={`Transition ${k + 1}: ${j.lengthBeats} beats, ${j.fx.filter((f) => f.on).length} effects on. Tap to open the editor.`}
                                style={{ left: x0, width: w, top: RULER_H + k * LANE_H + 2, height: LANE_H * 2 - 4 }}
                                onClick={() => { setOpenJoin(k); if (w < 150) zoomToJoin(k); }}>
                                <ZoneCurve spec={j} ca={laneColor(k)} cb={laneColor(k + 1)} />
                                {w > 40 && <span className="g-zlen">{takesFor(j).length > 1 ? `T${curTake(j) + 1} · ` : ''}{w > 70 ? `${j.lengthBeats} BEATS` : j.lengthBeats}</span>}
                                {w > 110 && <span className="g-ztype">{j.kindTitle || 'Crossfade'}</span>}
                                {w > 90 && <span className="g-arrchips">{j.fx.filter((f) => f.on).map((f, n) => <span key={n} className="g-arrchip">{FX_DEFS[f.type]?.label || f.type}</span>)}</span>}
                            </button>;
                        })}

                        {plan && openJ !== null && joins[openJ] && plan.tls[openJ] && (() => {
                            const k = openJ, j = joins[k], bl = plan.tls[k].beatLenMaster, bpx = bl * pps;
                            const x0 = plan.joinStart[k] * pps, w = Math.max(14, (plan.joinEnd[k] - plan.joinStart[k]) * pps);
                            const top = RULER_H + k * LANE_H + 2, H = LANE_H * 2 - 4, cT = 22, cH = H - 40;
                            const pts = (j.curves as TransitionCurves)[curveLane];
                            const totA = metas[k] ? Math.floor((metas[k].duration - metas[k].firstBeat) / (60 / (metas[k].bpm || 120))) : 64;
                            const begin = (kind: 'pt' | 'start' | 'end' | 'bass', beat?: number) => (e: React.PointerEvent) => {
                                if (j.locked) return; e.preventDefault(); e.stopPropagation(); (e.target as Element).setPointerCapture(e.pointerId);
                                edRef.current = { kind, beat, x0: e.clientX, orig: j, top: (e.currentTarget as Element).closest('svg')!.getBoundingClientRect().top + cT, h: cH };
                            };
                            const move = (e: React.PointerEvent) => {
                                const d = edRef.current; if (!d) return; const o = d.orig; const dB = (e.clientX - d.x0) / Math.max(1, bpx);
                                if (d.kind === 'pt') {
                                    const v = Math.round(Math.max(0, Math.min(1, 1 - (e.clientY - d.top) / d.h)) * 1000) / 1000;
                                    const curves = { ...o.curves } as TransitionCurves; curves[curveLane] = curves[curveLane].map((q) => (q.beat === d.beat ? { beat: q.beat, v } : q));
                                    editJoin(k, { ...o, curves });
                                } else if (d.kind === 'start') {
                                    editJoin(k, { ...o, startBeatA: Math.max(0, Math.min(totA - o.lengthBeats, Math.round(o.startBeatA + dB))) });
                                } else if (d.kind === 'bass') {
                                    const S = Math.max(1, Math.min(o.lengthBeats, Math.round((o.bassSwapBeat ?? o.lengthBeats / 2) + dB))); const sh = shapeFor('main-main', o.lengthBeats, S);
                                    editJoin(k, { ...o, curves: sh.curves, bassSwapBeat: sh.bassSwapBeat });
                                } else {
                                    const L = Math.min(Math.max(4, totA - o.startBeatA), Math.max(4, Math.min(64, Math.round(o.lengthBeats + dB))));
                                    editJoin(k, { ...o, lengthBeats: L, curves: resampleCurves(o.curves, L) });
                                }
                            };
                            const end = () => { edRef.current = null; };
                            const col = curveLane === 'eqMid' ? '#c47f00' : curveLane === 'eqHigh' ? '#34d399' : 'var(--accent)';
                            return <svg className="g-zedit" width={w + 24} height={H} style={{ left: x0 - 12, top }} onPointerMove={move} onPointerUp={end} onPointerCancel={end} aria-label="Edit the selected transition">
                                <rect x={12} y={cT} width={w} height={cH} rx={8} fill="var(--bg)" opacity={0.55} />
                                <polyline fill="none" stroke={col} strokeWidth={2} points={pts.map((q) => `${(12 + q.beat * bpx).toFixed(1)},${(cT + (1 - q.v) * cH).toFixed(1)}`).join(' ')} />
                                {pts.map((q) => <circle key={q.beat} cx={12 + q.beat * bpx} cy={cT + (1 - q.v) * cH} r={6} fill="var(--bg)" stroke={col} strokeWidth={2.2} style={{ cursor: j.locked ? 'default' : 'ns-resize' }} onPointerDown={begin('pt', q.beat)} aria-label={`Curve point at beat ${q.beat}`} />)}
                                {j.bassSwapBeat !== undefined && w > 120 && (() => { const bx = 12 + j.bassSwapBeat * bpx; return <g style={{ cursor: j.locked ? 'default' : 'ew-resize' }} opacity={j.locked ? 0.4 : 1} onPointerDown={begin('bass')} role="slider" aria-label="Drag: when the kick and bass hand over to the new track" aria-valuenow={j.bassSwapBeat}>
                                    <title>Drag: when the kick and bass hand over to the new track</title>
                                    <line x1={bx} y1={cT} x2={bx} y2={cT + cH} stroke="#8b5cf6" strokeWidth={2} strokeDasharray="4 3" />
                                    <rect x={bx - 22} y={cT + cH - 20} width={44} height={18} rx={9} fill="#8b5cf6" /><text x={bx} y={cT + cH - 7} textAnchor="middle" fontSize={10} fontWeight={700} fill="#fff" style={{ pointerEvents: 'none' }}>BASS</text>
                                </g>; })()}
                                {([['start', 12], ['end', 12 + w]] as const).map(([kd, x]) => <g key={kd} style={{ cursor: 'ew-resize' }} opacity={j.locked ? 0.3 : 1} onPointerDown={begin(kd)} role="slider" aria-label={kd === 'start' ? 'Drag: where the blend starts' : 'Drag: how long the blend lasts'} aria-valuenow={kd === 'start' ? j.startBeatA : j.lengthBeats}>
                                    <rect x={x - 6} y={H / 2 - 15} width={12} height={30} rx={6} fill="var(--hi)" stroke="var(--sh)" />
                                    <line x1={x - 1.8} y1={H / 2 - 7} x2={x - 1.8} y2={H / 2 + 7} stroke="var(--ink2)" strokeWidth={1.5} strokeLinecap="round" /><line x1={x + 1.8} y1={H / 2 - 7} x2={x + 1.8} y2={H / 2 + 7} stroke="var(--ink2)" strokeWidth={1.5} strokeLinecap="round" />
                                </g>)}
                            </svg>;
                        })()}
                        {plan && openJ !== null && joins[openJ] && plan.tls[openJ] && (plan.joinEnd[openJ] - plan.joinStart[openJ]) * pps > 210 && (() => {
                            const k = openJ, j = joins[k], m = metas[k]; const x0 = plan.joinStart[k] * pps;
                            const totA = m ? Math.floor((m.duration - m.firstBeat) / (60 / (m.bpm || 120))) : 64, maxL = Math.max(4, Math.min(64, totA - Math.round(j.startBeatA)));
                            const setLen = (L0: number) => { if (j.locked) return; const L = Math.max(4, Math.min(maxL, L0)); if (L === j.lengthBeats) return; editJoin(k, { ...j, lengthBeats: L, curves: resampleCurves(j.curves, L), bassSwapBeat: j.bassSwapBeat === undefined ? undefined : Math.max(1, Math.min(L, Math.round(j.bassSwapBeat * L / j.lengthBeats))) }); };
                            return <div className="g-zpill" style={{ left: x0 + 26, top: RULER_H + k * LANE_H + 8 }} role="group" aria-label="Length of this transition">
                                <button type="button" aria-label="Shorter by 4 beats" disabled={j.locked || j.lengthBeats <= 4} onClick={() => setLen(j.lengthBeats - 4)}>-</button>
                                <span>{j.lengthBeats / 4} bars</span>
                                <button type="button" aria-label="Longer by 4 beats" disabled={j.locked || j.lengthBeats >= maxL} onClick={() => setLen(j.lengthBeats + 4)}>+</button>
                            </div>;
                        })()}
                        {seekMark !== null && <div className="g-playhead g-pend" aria-hidden="true" style={{ left: seekMark * pps }} />}
                        {playing && <div className="g-playhead" ref={headEl} style={{ left: playXRef.current * pps }} />}
                        {!nLanes && <div className="g-tlempty"><p>Your set is empty.</p><p className="g-arrmeta">Add tracks from the library. Each pair gets a transition you can shape on the timeline.</p><button type="button" className="g-btn tiny g-libtoggle" onClick={() => setLibOpen(true)}>OPEN LIBRARY</button></div>}
                    </div>
                </div>
            </section>
            <Splitter axis="y" label="Resize timeline height" value={bodyH || 400} min={260} max={900} def={0} onChange={(v) => setL('bodyH', v)} />
        </div>

            {autoRep && <section className="g-autorep" aria-label="Auto set result"><div className="g-autohead"><h4 className="g-tctitle">AUTO SET</h4>
                <span className="g-autoact"><button type="button" className="g-btn tiny" onClick={() => { undo(); setAutoRep(null); }}>UNDO</button><button type="button" className="g-btn tiny" onClick={() => setAutoRep(null)}>CLOSE</button></span></div>
                <p className="g-arrmeta">A first guess from tempo, key and loudness. Listen, then change anything by hand.</p>
                <ol className="g-autolist">{autoRep.lines.map((l, n) => <li key={n}>{l}</li>)}</ol></section>}
            {openJ !== null && joins[openJ] && (() => {
                const k = openJ, j = joins[k], m = metas[k];
                const totA = m ? Math.floor((m.duration - m.firstBeat) / (60 / (m.bpm || 120))) : 64;
                const maxL = Math.max(4, Math.min(64, totA - Math.round(j.startBeatA)));
                const setLen = (L0: number) => { if (j.locked) return; const L = Math.max(4, Math.min(maxL, Math.round(L0))); if (L === j.lengthBeats) return; editJoin(k, { ...j, lengthBeats: L, curves: resampleCurves(j.curves, L), bassSwapBeat: j.bassSwapBeat === undefined ? undefined : Math.max(1, Math.min(L, Math.round(j.bassSwapBeat * L / j.lengthBeats))) }); };
                const setBass = (frac: number | null) => { if (j.locked) return; if (frac === null) { const { bassSwapBeat: _b, ...rest } = j; void _b; editJoin(k, rest as TransitionSpec); return; } const S = Math.max(1, Math.round(j.lengthBeats * frac)); const sh = shapeFor('main-main', j.lengthBeats, S); editJoin(k, { ...j, curves: sh.curves, bassSwapBeat: sh.bassSwapBeat }); };
                const bf = j.bassSwapBeat === undefined ? null : j.bassSwapBeat / j.lengthBeats, bassOn = bf === null ? 'smooth' : bf <= 0.35 ? 'early' : bf <= 0.65 ? 'middle' : 'late';
                const curChain = CHAINS.find((c) => c.name === j.kindTitle);
                if (!advOpen) return null;
                return <div className="g-tstrip" role="group" aria-label={`Controls for transition ${k + 1}`}>
                    <span className="g-tsgroup"><span className="g-klabel">LENGTH</span>
                        <button type="button" className="g-btn tiny" disabled={j.locked || j.lengthBeats <= 4} aria-label="Shorter by 4 beats" onClick={() => setLen(j.lengthBeats - 4)}>-</button>
                        <b className="g-tsval">{j.lengthBeats} beats</b>
                        <button type="button" className="g-btn tiny" disabled={j.locked || j.lengthBeats >= maxL} aria-label="Longer by 4 beats" onClick={() => setLen(j.lengthBeats + 4)}>+</button>
                        {[8, 16, 32, 64].filter((n) => n <= maxL).map((n) => <button key={n} type="button" className={'g-btn tiny g-pos' + (j.lengthBeats === n ? ' on' : '')} aria-pressed={j.lengthBeats === n} disabled={j.locked} onClick={() => setLen(n)}>{n / 4} bar{n === 4 ? '' : 's'}</button>)}
                    </span>
                    <span className="g-tsgroup"><span className="g-klabel">STYLE</span>
                        <select className="g-tsselect" aria-label="Ready-made style" disabled={j.locked} value={curChain?.id ?? ''} onChange={(e) => { const c = CHAINS.find((x) => x.id === e.target.value); if (c) editJoin(k, { ...applyChain(j, c), kindTitle: c.name }); }}>
                            {!curChain && <option value="">{j.kindTitle || 'Crossfade'} (custom)</option>}
                            {CHAINS.map((c) => <option key={c.id} value={c.id}>{c.name} · {c.bars} bars</option>)}
                        </select>
                    </span>
                    <span className="g-tsgroup"><span className="g-klabel" title="When the low end (kick and bass) moves from the old track to the new one">BASS MOVES</span>
                        {([['smooth', 'Smooth', null], ['early', 'Early', 0.25], ['middle', 'Middle', 0.5], ['late', 'Late', 0.75]] as const).map(([id, label, f]) => <button key={id} type="button" className={'g-btn tiny g-pos' + (bassOn === id ? ' on' : '')} aria-pressed={bassOn === id} disabled={j.locked} onClick={() => setBass(f)} title={id === 'smooth' ? 'No hand-off: the low end follows the Low curve' : `The kick and bass change over ${id} in the transition`}>{label}</button>)}
                    </span>
                </div>;
            })()}

        {/* dock: everything you edit, inside the same screen */}
        <section className={'g-dock' + (dockOpen ? '' : ' collapsed')} aria-label="Studio editor dock" style={dockH ? { ['--dock-h' as string]: dockH + 'px' } : undefined}>
            <Splitter axis="y" inline invert label="Resize the editor height" value={dockH || 320} min={140} max={800} def={0} onChange={(v) => setL('dockH', v)} />
            <button type="button" className="g-dockgrip" aria-expanded={dockOpen} aria-label={dockOpen ? 'Collapse the editor' : 'Open the editor'} onClick={() => setDockOpen((v) => !v)}><i /></button>
            <div className="g-dockbar" role="tablist" aria-label="Editor">
                {([['transition', 'TRANSITIONS'], ['auto', 'AUTO'], ['decks', 'DECKS']] as const).map(([k, l]) => <button key={k} type="button" role="tab" aria-selected={dock === k} className={'g-dtab' + (dock === k ? ' on' : '')} onClick={() => { setDock(k); setDockOpen(true); }}>{l}</button>)}
                <span className="g-sp" />
                {dock === 'transition' && advOpen && openJ !== null && joins[openJ] && <span className="g-curvepick" role="group" aria-label="Curve shown on the timeline">
                    {([['xfade', 'VOLUME'], ['filter', 'FILTER'], ['eqLow', 'LOW'], ['eqMid', 'MID'], ['eqHigh', 'HIGH']] as const).map(([k, l]) => <button key={k} type="button" className={'g-btn tiny' + (curveLane === k ? ' on' : '')} aria-pressed={curveLane === k} onClick={() => setCurveLane(k)}>{l}</button>)}
                    <button type="button" className="g-btn tiny" title="Zoom the timeline to this transition" onClick={() => zoomToJoin(openJ)}>FOCUS</button>
                    </span>}
                {dock === 'transition' && openJ !== null && joins[openJ] && <span className="g-dockwho">{openJ + 1} · {plainName(metas[openJ]?.name ?? "")} → {plainName(metas[openJ + 1]?.name ?? "")}</span>}
            </div>
            {dock === 'transition' && (openJ !== null && joins[openJ] ? <div className="g-dockbody" ref={inspRef}>
                <StudioView sharedBuf={bufFor} stopRef={drawerStop} onPlayStart={() => { cancelBuilds(); if (handleRef.current) { stopSet(); setStatus('Set preview stopped. The transition preview is playing.'); } }} engine={engine} items={items} demoBufs={demoBufs} setStatus={setStatus}
                    selA={joins[openJ].aTrackId} selB={joins[openJ].bTrackId} embedded advanced={advOpen}
                    bandsOf={(id) => bandMap[id] ?? items.find((i) => i.meta.id === id)?.meta.bands}
                    specCtl={joins[openJ]} onSpecChange={(ns) => editJoin(openJ!, ns)}
                    onLoadDecks={openLive} onGridEdit={onGridEdit}
                    slotPlugins={<>

                
                {PLUGIN_ORDER.some((id) => PLUGIN_DEFS[id].audio) && <PluginPanel fx={joins[openJ].fx} plugins={joins[openJ].plugins ?? []} lengthBeats={joins[openJ].lengthBeats} bpm={joins[openJ].masterBpm} locked={joins[openJ].locked} takes={{ count: takesFor(joins[openJ]).length, cur: curTake(joins[openJ]), onSwitch: (n) => switchTake(openJ!, n), onAdd: () => addTake(openJ!), onDelete: () => deleteTake(openJ!), onKeep: () => keepTake(openJ!) }} onChange={(pl) => editJoin(openJ!, { ...joins[openJ!], plugins: pl })} />}
                </>} />
            </div> : <p className="g-empty">{trackIds.length >= 2 ? 'Pick the block between two tracks on the timeline to shape that transition.' : trackIds.length === 1 ? 'Add one more track from the library to get a transition.' : 'Add two tracks from the library to get a transition.'}</p>)}
            {dock === 'auto' && <div className="g-dockbody g-autopanel">{assistants}</div>}
            {dock === 'decks' && <div className="g-dockbody g-dockdecks">
                
                <button type="button" className="g-btn" disabled={openJ === null || !joins[openJ ?? 0]} onClick={() => { if (openJ === null) return; const a = items.find((i) => i.meta.id === joins[openJ].aTrackId), b = items.find((i) => i.meta.id === joins[openJ].bTrackId); if (a && b) openLive(a, b); }}>LOAD PAIR ON LIVE DECKS</button>
            </div>}
        </section>
        {nLanes === 1 && <p className="g-empty">One track in the set. Add one more to create a transition on the timeline.</p>}
    </div>;
}
