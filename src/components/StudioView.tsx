'use client';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Engine, TrackMeta } from '../engine/engine';
import {
    TransitionSpec, TransitionCurves, StudioTrack, StudioHandle,
    defaultSpec, timeline, evalCurve, buildMix, renderMixWav, linearBeats, flatBeats,
    loadPresets, savePreset, deletePreset, applyPreset, TransitionPreset, newTransId, defaultCurves,
} from '../engine/studio';

export interface StudioItem { meta: TrackMeta; file?: File; demo?: 'house' | 'techno' }

const fmt = (s: number) => { s = Math.max(0, s); const m = Math.floor(s / 60); return `${m}:${String(Math.floor(s % 60)).padStart(2, '0')}`; };

/** re-shape curves to a new blend length: one breakpoint per integer beat, sampled from the old shape */
function resampleCurves(c: TransitionCurves, newLen: number): TransitionCurves {
    const n = Math.max(1, Math.round(newLen));
    const rs = (pts: { beat: number; v: number }[]) => Array.from({ length: n + 1 }, (_, i) => ({ beat: i, v: Math.round(evalCurve(pts, i) * 1000) / 1000 }));
    return { xfade: rs(c.xfade), eqLow: rs(c.eqLow), eqMid: rs(c.eqMid), eqHigh: rs(c.eqHigh), filter: rs(c.filter) };
}

export function StudioView({ engine, items, demoBufs, setStatus, onLoadDecks, selA, selB }: {
    engine: Engine;
    items: StudioItem[];
    demoBufs: Record<string, AudioBuffer>;
    setStatus: (s: string) => void;
    onLoadDecks: (a: StudioItem, b: StudioItem) => void;
    selA?: string; selB?: string; // tracks sent from the library ("Send to Studio")
}) {
    const [aId, setAId] = useState(selA || ''); const [bId, setBId] = useState(selB || '');
    useEffect(() => { if (selA) setAId(selA); }, [selA]);
    useEffect(() => { if (selB) setBId(selB); }, [selB]);
    const [spec, setSpec] = useState<TransitionSpec | null>(null);
    const [presets, setPresets] = useState<TransitionPreset[]>([]);
    const [presetName, setPresetName] = useState('');
    const [busy, setBusy] = useState('');
    const [playing, setPlaying] = useState(false);
    const handleRef = useRef<StudioHandle | null>(null);
    const bufsRef = useRef(new Map<string, AudioBuffer>());
    const [playX, setPlayX] = useState(-1);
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
            setPlayX(e);
        };
        raf = requestAnimationFrame(u);
        return () => cancelAnimationFrame(raf);
    }, [playing]); // eslint-disable-line react-hooks/exhaustive-deps

    const play = async () => {
        if (!spec || !itemA || !itemB) return;
        engine.init(); setBusy('Preparing the mix…');
        try {
            stopPreview();
            const [ba, bb] = await Promise.all([bufFor(itemA), bufFor(itemB)]);
            const h = await buildMix(engine.ctx, { buf: ba, meta: itemA.meta }, { buf: bb, meta: itemB.meta }, spec, engine.master, engine.stretchFn, engine.ctx.currentTime + 0.1);
            handleRef.current = h; setPlaying(true);
            setStatus(`Studio: playing "${spec.name}" (${fmt(h.duration)} mix).`);
        } catch { setStatus('Could not start the studio preview.'); }
        setBusy('');
    };

    const exportWav = async () => {
        if (!spec || !itemA || !itemB) return;
        engine.init(); setBusy('Rendering the mix offline…');
        try {
            const [ba, bb] = await Promise.all([bufFor(itemA), bufFor(itemB)]);
            const r = await renderMixWav(44100, { buf: ba, meta: itemA.meta }, { buf: bb, meta: itemB.meta }, spec, engine.stretchFn);
            const u = URL.createObjectURL(r.blob); const l = document.createElement('a');
            l.href = u; l.download = 'gate31-studio-' + spec.name.toLowerCase().replace(/[^a-z0-9]+/g, '-') + '-' + new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-') + '.wav'; l.click();
            setTimeout(() => URL.revokeObjectURL(u), 5000);
            setStatus(`Mix exported (${fmt(r.seconds)}, WAV 16-bit, rendered offline with the same engine as the preview).`);
        } catch { setStatus('Export failed in this browser.'); }
        setBusy('');
    };

    // ---------- timeline geometry ----------
    const RULER_H = 22, LANE_H = 64, GAP = 8, CURVE_H = 62;
    const PAD = 6;
    const dur = tl ? tl.duration : 1;
    const px = (wall: number) => PAD + (wall / dur) * (width - PAD * 2);
    const wallAt = (x: number) => ((x - PAD) / (width - PAD * 2)) * dur;
    const svgH = RULER_H + LANE_H * 2 + GAP * 2 + (spec ? CURVE_H * 3 + 30 : 0);
    const aLen = itemA ? itemA.meta.duration / (tl?.rateA || 1) : 0;
    const bLen = itemB ? itemB.meta.duration / (tl?.rateB || 1) : 0;
    const laneAy = RULER_H, laneBy = RULER_H + LANE_H + GAP, curvesY = laneBy + LANE_H + GAP;

    const wavePath = (meta: TrackMeta, y: number, h: number, x0: number, x1: number, wallOff: number, rate: number): string => {
        const hi = meta.hi; if (!hi || !hi.length || x1 <= x0) return '';
        const mid = y + h / 2; let d = '';
        const n = Math.min(hi.length, Math.floor(meta.duration * 100));
        for (let x = Math.max(x0, PAD); x < Math.min(x1, width - PAD); x += 1.5) {
            const t = (wallAt(x) - wallOff) * rate; const i = Math.floor(t * 100);
            if (i < 0 || i >= n) continue;
            const a = Math.max(0.6, hi[i] * h * 0.46);
            d += `M${x.toFixed(1)} ${(mid - a).toFixed(1)}v${(a * 2).toFixed(1)}`;
        }
        return d;
    };

    // ---------- drag ----------
    type Drag =
        | { kind: 'start' } | { kind: 'end' } | { kind: 'slide' }
        | { kind: 'pt'; lane: keyof TransitionCurves; beat: number };
    const dragRef = useRef<{ d: Drag; x0: number; y0: number; orig: TransitionSpec } | null>(null);
    const beatPx = tl ? tl.beatLenMaster / dur * (width - PAD * 2) : 10;

    const beginDrag = (d: Drag) => (e: React.PointerEvent) => {
        if (!spec || spec.locked) return;
        e.preventDefault(); e.stopPropagation();
        (e.target as Element).setPointerCapture(e.pointerId);
        dragRef.current = { d, x0: e.clientX, y0: e.clientY, orig: spec };
    };
    const onDrag = (e: React.PointerEvent) => {
        const dr = dragRef.current; if (!dr || !tl) return;
        const o = dr.orig; const dBeats = (e.clientX - dr.x0) / Math.max(1, beatPx);
        const totalBeatsA = itemA ? Math.floor((itemA.meta.duration - itemA.meta.firstBeat) / (60 / (itemA.meta.bpm || 120))) : 64;
        let ns: TransitionSpec = o;
        if (dr.d.kind === 'start') {
            const s = Math.max(0, Math.min(totalBeatsA - o.lengthBeats, Math.round(o.startBeatA + dBeats)));
            ns = { ...o, startBeatA: s };
        } else if (dr.d.kind === 'end') {
            const L = Math.max(4, Math.min(64, Math.round(o.lengthBeats + dBeats)), 4);
            ns = { ...o, lengthBeats: Math.min(L, Math.max(4, totalBeatsA - o.startBeatA)), curves: resampleCurves(o.curves, Math.min(L, Math.max(4, totalBeatsA - o.startBeatA))) };
        } else if (dr.d.kind === 'slide') {
            ns = { ...o, slideBeats: Math.max(-16, Math.min(16, Math.round(o.slideBeats + dBeats))) };
        } else {
            const lane = dr.d.lane; const laneTop = laneTopOf(lane);
            const v = Math.max(0, Math.min(1, 1 - (e.clientY - laneTop) / CURVE_H));
            const targetBeat = dr.d.beat;
            const curves = { ...o.curves } as TransitionCurves;
            curves[lane] = curves[lane].map((p) => (p.beat === targetBeat ? { beat: p.beat, v: Math.round(v * 1000) / 1000 } : p));
            ns = { ...o, curves };
        }
        setSpec(ns);
    };
    const endDrag = () => { dragRef.current = null; };

    const laneTopOf = (lane: keyof TransitionCurves) => lane === 'xfade' ? curvesY : lane === 'filter' ? curvesY + CURVE_H + 6 : curvesY + CURVE_H * 2 + 12;

    const laneInfo: { key: keyof TransitionCurves; label: string; lines: { lane: keyof TransitionCurves; color: string; name: string }[] }[] = [
        { key: 'xfade', label: 'VOLUME (crossfade)', lines: [{ lane: 'xfade', color: 'var(--accent)', name: 'A to B' }] },
        { key: 'filter', label: 'FILTER SWEEP', lines: [{ lane: 'filter', color: 'var(--accent)', name: 'LP on A / HP on B' }] },
        { key: 'eqLow', label: 'EQ SWAP (low / mid / high)', lines: [{ lane: 'eqLow', color: 'var(--accent)', name: 'LOW' }, { lane: 'eqMid', color: '#c47f00', name: 'MID' }, { lane: 'eqHigh', color: '#34d399', name: 'HIGH' }] },
    ];

    const curvePts = (lane: keyof TransitionCurves, top: number): string => {
        if (!spec || !tl) return '';
        const x0 = px(tl.wallStart);
        return spec.curves[lane].map((p) => {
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

    if (!items.length) return <div className="g-panel" style={{ marginTop: 12 }}><span className="g-ptitle">STUDIO</span><p className="g-empty">Import tracks in the library first, then build transitions here.</p></div>;

    return <div ref={wrapRef} style={{ marginTop: 12 }}>
        <section className="g-panel"><span className="g-ptitle">STUDIO — TRANSITION EDITOR</span>
            <div className="g-row" style={{ marginTop: 4 }}>
                <select className="g-in" aria-label="Studio track A (outgoing)" value={aId} onChange={(e) => setAId(e.target.value)}>
                    <option value="">Track A (outgoing)…</option>
                    {items.map((i) => <option key={i.meta.id} value={i.meta.id}>{i.meta.name} — {i.meta.bpm.toFixed(1)} BPM {i.meta.camelot}</option>)}
                </select>
                <select className="g-in" aria-label="Studio track B (incoming)" value={bId} onChange={(e) => setBId(e.target.value)}>
                    <option value="">Track B (incoming)…</option>
                    {items.map((i) => <option key={i.meta.id} value={i.meta.id}>{i.meta.name} — {i.meta.bpm.toFixed(1)} BPM {i.meta.camelot}</option>)}
                </select>
            </div>
            {spec && tl && itemA && itemB && <>
                <div className="g-row">
                    <button type="button" className={'g-btn big play' + (playing ? ' on' : '')} onClick={() => (playing ? stopPreview() : void play())}>{playing ? 'STOP' : 'PLAY MIX'}</button>
                    <button type="button" className="g-btn" disabled={!!busy} onClick={() => void exportWav()}>{busy || 'EXPORT WAV'}</button>
                    <button type="button" className="g-btn" title="Load this pair on the live decks and switch to the DJ view" onClick={() => { stopPreview(); onLoadDecks(itemA, itemB); }}>OPEN IN LIVE</button>
                </div>
                <div className="g-row" style={{ fontSize: 12, color: 'var(--ink2)' }}>
                    <span>Blend: <b>{spec.lengthBeats} beats</b></span><span>Start: beat <b>{spec.startBeatA}</b> of A</span>
                    <span>B slide: <b>{spec.slideBeats > 0 ? '+' : ''}{spec.slideBeats}</b> beats</span>
                    <span>Tempo: <b>{spec.masterBpm.toFixed(1)}</b> BPM (B at {((tl.rateB) * 100).toFixed(1)}%{Math.abs(tl.rateB - 1) > 0.002 ? (engine.hqActive() ? ', key kept by HQ stretch' : ', pitch follows tempo') : ''})</span>
                    <span>Mix: <b>{fmt(tl.duration)}</b></span>
                    <span className="g-sp" />
                    <label className="g-theme"><span className="g-klabel">LOCK</span><button type="button" role="switch" aria-checked={spec.locked} aria-label="Lock this transition" className={'g-switch' + (spec.locked ? ' on' : '')} onClick={() => setSpec({ ...spec, locked: !spec.locked })}><i /></button></label>
                </div>
                <svg width={width} height={svgH} style={{ display: 'block', touchAction: 'none', userSelect: 'none' }}
                    onPointerMove={onDrag} onPointerUp={endDrag} onPointerCancel={endDrag} role="application" aria-label="Studio timeline">
                    {/* bar ruler */}
                    {bars.map((b) => <g key={b.n}>
                        <line x1={px(b.wall)} y1={14} x2={px(b.wall)} y2={svgH} stroke="var(--sh)" strokeWidth={b.n % 4 === 1 ? 1.6 : 0.7} opacity={b.n % 4 === 1 ? 0.9 : 0.45} />
                        <text x={px(b.wall) + 3} y={11} fontSize={9} fill="var(--ink2)">{b.n}</text>
                    </g>)}
                    {/* lane A */}
                    <rect x={px(0)} y={laneAy} width={Math.max(0, px(aLen) - px(0))} height={LANE_H} rx={10} fill="var(--inset)" opacity={0.55} />
                    <path d={wavePath(itemA.meta, laneAy, LANE_H, px(0), px(aLen), 0, tl.rateA)} stroke="var(--wave)" strokeWidth={1.1} opacity={0.9} />
                    {/* lane B (offset by the slide) */}
                    <rect x={px(tl.wallB0)} y={laneBy} width={Math.max(0, px(tl.wallB0 + bLen) - px(tl.wallB0))} height={LANE_H} rx={10} fill="var(--inset)" opacity={0.55} />
                    <path d={wavePath(itemB.meta, laneBy, LANE_H, px(tl.wallB0), px(tl.wallB0 + bLen), tl.wallB0, tl.rateB)} stroke="var(--accent)" strokeWidth={1.1} opacity={0.75} />
                    {/* transition frame */}
                    <rect x={px(tl.wallStart)} y={laneAy - 3} width={Math.max(6, px(tl.wallEnd) - px(tl.wallStart))} height={LANE_H * 2 + GAP + 6} rx={12}
                        fill="var(--accent)" opacity={0.10} />
                    <rect x={px(tl.wallStart)} y={laneAy - 3} width={Math.max(6, px(tl.wallEnd) - px(tl.wallStart))} height={LANE_H * 2 + GAP + 6} rx={12}
                        fill="none" stroke="var(--accent)" strokeWidth={1.6} opacity={0.8} />
                    {/* frame handles */}
                    <rect x={px(tl.wallStart) - 5} y={laneAy - 3} width={10} height={LANE_H * 2 + GAP + 6} rx={5} fill="var(--accent)" opacity={spec.locked ? 0.25 : 0.85} style={{ cursor: 'ew-resize' }} onPointerDown={beginDrag({ kind: 'start' })} aria-label="Drag: where the blend starts" role="slider" aria-valuenow={spec.startBeatA} />
                    <rect x={px(tl.wallEnd) - 5} y={laneAy - 3} width={10} height={LANE_H * 2 + GAP + 6} rx={5} fill="var(--accent)" opacity={spec.locked ? 0.25 : 0.85} style={{ cursor: 'ew-resize' }} onPointerDown={beginDrag({ kind: 'end' })} aria-label="Drag: how long the transition lasts" role="slider" aria-valuenow={spec.lengthBeats} />
                    {/* slide handle on lane B */}
                    <rect x={px(tl.wallB0) - 5} y={laneBy + LANE_H / 2 - 16} width={10} height={32} rx={5} fill="var(--hi)" stroke="var(--accent)" strokeWidth={1.4} opacity={spec.locked ? 0.25 : 0.95} style={{ cursor: 'ew-resize' }} onPointerDown={beginDrag({ kind: 'slide' })} aria-label="Drag: how far track B slides under track A" role="slider" aria-valuenow={spec.slideBeats} />
                    {/* A stops here */}
                    <line x1={px(tl.wallAStop)} y1={laneAy} x2={px(tl.wallAStop)} y2={laneAy + LANE_H} stroke="var(--ink2)" strokeDasharray="3 3" opacity={0.7} />
                    {/* curve lanes */}
                    {laneInfo.map((L, li) => {
                        const top = li === 0 ? curvesY : li === 1 ? curvesY + CURVE_H + 6 : curvesY + CURVE_H * 2 + 12;
                        return <g key={L.key}>
                            <text x={PAD} y={top - 4} fontSize={9} fill="var(--ink2)" letterSpacing={1.5}>{L.label}</text>
                            <rect x={px(tl.wallStart)} y={top} width={Math.max(6, px(tl.wallEnd) - px(tl.wallStart))} height={CURVE_H} rx={10} fill="var(--bg)" stroke="var(--sh)" strokeWidth={1} opacity={0.9} />
                            {L.lines.map((ln) => <g key={ln.lane}>
                                <polyline points={curvePts(ln.lane, top)} fill="none" stroke={ln.color} strokeWidth={1.8} opacity={0.95} />
                                {spec.curves[ln.lane].map((p) => {
                                    const x = px(tl.wallStart) + p.beat * beatPx;
                                    const y = top + (1 - p.v) * CURVE_H;
                                    return <circle key={p.beat} cx={x} cy={y} r={5.5} fill="var(--bg)" stroke={ln.color} strokeWidth={2} style={{ cursor: spec.locked ? 'default' : 'ns-resize' }} onPointerDown={beginDrag({ kind: 'pt', lane: ln.lane, beat: p.beat })} aria-label={`${ln.name} at beat ${p.beat}`} />;
                                })}
                            </g>)}
                        </g>;
                    })}
                    {/* playhead */}
                    {playX >= 0 && <line x1={px(playX)} y1={0} x2={px(playX)} y2={svgH} stroke="var(--accent)" strokeWidth={2} />}
                </svg>
                <div className="g-row" style={{ marginTop: 6 }}>
                    <select className="g-in" aria-label="Transition preset" value={presetName} onChange={(e) => {
                        const p = presets.find((x) => x.name === e.target.value); setPresetName(e.target.value);
                        if (p && !spec.locked) setSpec(applyPreset(spec, p));
                    }}>
                        <option value="">Preset…</option>
                        {presets.map((p) => <option key={p.name} value={p.name}>{p.name} ({p.lengthBeats}b)</option>)}
                    </select>
                    <button type="button" className="g-btn tiny" onClick={() => {
                        const name = prompt('Preset name:', spec.name); if (!name) return;
                        setPresets(savePreset({ name, lengthBeats: spec.lengthBeats, slideBeats: spec.slideBeats, curves: JSON.parse(JSON.stringify(spec.curves)) }));
                        setPresetName(name); setStatus(`Transition preset "${name}" saved on this device.`);
                    }}>SAVE PRESET</button>
                    {presetName && <button type="button" className="g-btn tiny" onClick={() => { setPresets(deletePreset(presetName)); setPresetName(''); }}>DELETE</button>}
                    <span className="g-sp" />
                    <span className="g-klabel" title="The transition never changes the audio files: the blend is data, rendered on play and export">NON-DESTRUCTIVE</span>
                </div>
            </>}
            {!spec && <p className="g-empty">Pick track A and track B from the library to open a transition frame on the timeline.</p>}
        </section>
    </div>;
}

// ---- measurement hooks (used by the offline verification harness; not part of the UI) ----
export function exposeStudioDebug(engine: Engine) {
    if (typeof window === 'undefined') return;
    (window as unknown as { __g31studio: unknown }).__g31studio = { buildMix, renderMixWav, timeline, defaultSpec, defaultCurves, newTransId, engine, linearBeats, flatBeats, evalCurve };
}
