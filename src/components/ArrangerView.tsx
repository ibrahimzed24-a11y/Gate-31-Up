'use client';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { Engine } from '../engine/engine';
import type { StudioHandle } from '../engine/studio';
import {
    TransitionSpec, StudioTrack, defaultSpec, evalCurve, xfadeGains, FX_DEFS,
} from '../engine/studio';
import { planSet, buildSet, renderSetWav, loadSet, saveSet, clearSet } from '../engine/arranger';
import { StudioView, StudioItem } from './StudioView';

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

export function ArrangerView({ engine, items, demoBufs, setStatus, onLoadDecks, onImport }: {
    engine: Engine;
    items: StudioItem[];
    demoBufs: Record<string, AudioBuffer>;
    setStatus: (s: string) => void;
    onLoadDecks: (a: StudioItem, b: StudioItem) => void;
    onImport?: (files: FileList) => void;
}) {
    const [trackIds, setTrackIds] = useState<string[]>([]);
    const [joins, setJoins] = useState<TransitionSpec[]>([]);
    const [openJoin, setOpenJoin] = useState<number | null>(null);
        const [showAdv, setShowAdv] = useState(false);
    const [exportPct, setExportPct] = useState<number | null>(null);
    const [hydrated, setHydrated] = useState(false);
    const bufsRef = useRef(new Map<string, AudioBuffer>());
    const rowRefs = useRef(new Map<number, HTMLElement>());
    const dragIx = useRef<number | null>(null);
    const handleRef = useRef<StudioHandle | null>(null);
    const [playing, setPlaying] = useState(false);
    const [preparing, setPreparing] = useState(false);
    const [playX, setPlayX] = useState(0);

    const stopSet = () => { handleRef.current?.stop(); handleRef.current = null; setPlaying(false); setPlayX(0); };
    useEffect(() => () => { handleRef.current?.stop(); handleRef.current = null; }, []);
    // any edit to the set stops playback: what you hear always matches what is on screen
    useEffect(() => { if (handleRef.current) stopSet(); }, [trackIds, joins]);
    useEffect(() => {
        if (!playing) return;
        let raf = 0;
        const u = () => {
            raf = requestAnimationFrame(u);
            const h = handleRef.current; if (!h) return;
            const e = h.elapsed(engine.ctx.currentTime);
            if (e >= h.duration) { stopSet(); setStatus('Set preview finished.'); return; }
            setPlayX(e);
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
            setJoins(js);
        }
        setHydrated(true);
    }, [items, hydrated]);

    // persist every change (after hydration)
    useEffect(() => {
        if (hydrated) saveSet({ name: 'My set', trackIds, joins });
    }, [trackIds, joins, hydrated]);

    const setBpm = joins.length ? joins[0].masterBpm : 120;

    /** keep a join object when its pair still exists after a reorder/removal; otherwise a fresh default at the set BPM */
    const rejoin = (ids: string[], prev: TransitionSpec[]): TransitionSpec[] =>
        ids.slice(1).map((b, k) => {
            const a = ids[k];
            const kept = prev.find((j) => j.aTrackId === a && j.bTrackId === b);
            if (kept) return kept;
            const ma = items.find((i) => i.meta.id === a)!.meta, mb = items.find((i) => i.meta.id === b)!.meta;
            return { ...defaultSpec(ma, mb), masterBpm: setBpm };
        });

    const addTrack = (id: string) => {
        const ids = [...trackIds, id];
        setTrackIds(ids);
        setJoins((prev) => rejoin(ids, prev));
        const it = items.find((i) => i.meta.id === id);
        setStatus(`Arranger: "${it?.meta.name}" added to the set (${ids.length} tracks).`);
    };
    const removeTrack = (ix: number) => {
        const ids = trackIds.filter((_, k) => k !== ix);
        setTrackIds(ids);
        setJoins((prev) => rejoin(ids, prev));
        setOpenJoin(null);
    };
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

    // pointer-drag reorder on the handle; live-moves the row under the pointer
    const onHandleMove = (e: React.PointerEvent) => {
        const from = dragIx.current; if (from === null) return;
        let best = -1, bestD = Infinity;
        rowRefs.current.forEach((el, ix) => {
            const r = el.getBoundingClientRect();
            const d = Math.abs(e.clientY - (r.top + r.height / 2));
            if (d < bestD) { bestD = d; best = ix; }
        });
        if (best >= 0 && best !== from) { moveTrack(from, best); dragIx.current = best; }
    };

    const metas = useMemo(() => trackIds.map((id) => items.find((i) => i.meta.id === id)?.meta).filter((m): m is NonNullable<typeof m> => !!m), [trackIds, items]);
    const plan = useMemo(() => {
        if (metas.length < 1) return null;
        if (metas.length === 1) return { duration: metas[0].duration };
        if (joins.length !== metas.length - 1) return null;
        try { return planSet(joins, metas); } catch { return null; }
    }, [metas, joins]);

    const bufFor = async (it: StudioItem): Promise<AudioBuffer> => {
        const c = bufsRef.current; const hit = c.get(it.meta.id); if (hit) return hit;
        engine.init();
        const buf = it.demo ? demoBufs[it.demo] : await engine.decode(it.file!);
        c.set(it.meta.id, buf); return buf;
    };

    const playSet = async () => {
        if (playing) { stopSet(); return; }
        if (preparing || metas.length < 2 || joins.length !== metas.length - 1) return;
        engine.init(); setPreparing(true);
        try {
            const tracks: StudioTrack[] = [];
            for (const id of trackIds) { const it = items.find((i) => i.meta.id === id)!; tracks.push({ buf: await bufFor(it), meta: it.meta }); }
            const h = await buildSet(engine.ctx, tracks, joins, engine.master, engine.stretchFn, engine.ctx.currentTime + 0.1);
            handleRef.current = h; setPlayX(0); setPlaying(true);
            setStatus('Playing the whole set with its transitions and effects. This is what the export will sound like.');
        } catch { setStatus('Could not play the set in this browser.'); }
        setPreparing(false);
    };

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

    if (!items.length) return <div className="g-panel" style={{ marginTop: 12 }}><span className="g-ptitle">ARRANGER</span><p className="g-empty">Import tracks in the library first, then build your set here.</p></div>;

    const nowIx = (() => {
        if (!playing || !plan || !('starts' in plan)) return -1;
        const p = plan as ReturnType<typeof planSet>; let k = 0;
        for (let i = 0; i < p.starts.length; i++) if (playX >= p.starts[i]) k = i;
        return k;
    })();
    const remaining = items.filter((i) => !trackIds.includes(i.meta.id));

    return <div style={{ marginTop: 12 }}>
        <section className="g-panel">
            <div className="g-studiohead">
                <span className="g-studioh1">GATE 31 <em>ARRANGER</em></span>
                <button type="button" className={'g-gearbtn' + (showAdv ? ' on' : '')} aria-label="Arranger settings" aria-expanded={showAdv} title="Arranger settings" onClick={() => setShowAdv((v) => !v)}>
                    <svg width={17} height={17} viewBox="0 0 24 24" aria-hidden>
                        <circle cx={12} cy={12} r={3.2} fill="none" stroke="currentColor" strokeWidth={1.8} />
                        {Array.from({ length: 8 }, (_, i) => { const a = i * Math.PI / 4; return <line key={i} x1={12 + 5.2 * Math.cos(a)} y1={12 + 5.2 * Math.sin(a)} x2={12 + 8.6 * Math.cos(a)} y2={12 + 8.6 * Math.sin(a)} stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" />; })}
                    </svg>
                </button>
            </div>
            {showAdv && <div className="g-row" style={{ marginTop: 4 }}>
                <span className="g-klabel" title="One master BPM drives every join in this version">ONE BPM FOR THE WHOLE SET</span>
                <span className="g-sp" />
                <button type="button" className="g-btn tiny" onClick={() => { clearSet(); setTrackIds([]); setJoins([]); setOpenJoin(null); setStatus('Arranger: set cleared on this device.'); }}>CLEAR SET</button>
            </div>}

            {/* master bar: set BPM, total duration, export */}
            <div className="g-arrmaster">
                <div className="g-arrbpm">
                    <span className="g-ptitle">MASTER BPM</span>
                    <div className="g-bpm">
                        <button type="button" className="g-step" aria-label="Lower the set BPM" disabled={!joins.length} onClick={() => setMasterBpm(setBpm - 1)}>−</button>
                        <span className="g-bpmn" aria-live="polite">{setBpm.toFixed(0)}</span>
                        <button type="button" className="g-step" aria-label="Raise the set BPM" disabled={!joins.length} onClick={() => setMasterBpm(setBpm + 1)}>+</button>
                    </div>
                </div>
                <div className="g-arrdur">
                    <span className="g-ptitle">TOTAL SET</span>
                    <span className="g-bpmn">{plan ? fmt(plan.duration) : '–:––'}</span>
                </div>
                <button type="button" className={'g-arrexport' + (playing ? ' busy' : '')} disabled={metas.length < 2 || !joins.length || preparing}
                    aria-label={playing ? 'Stop the set preview' : 'Play the whole set from the start, with transitions and effects'}
                    onClick={() => void playSet()}>
                    {preparing ? 'PREPARING…' : playing ? 'STOP' : 'PLAY SET'}
                </button>
                <button type="button" className={'g-arrexport' + (exportPct !== null ? ' busy' : '')} disabled={!joins.length || exportPct !== null || metas.length < 2}
                    aria-label={exportPct !== null ? `Exporting the set, ${Math.round(exportPct * 100)} percent` : 'Export the whole set as one WAV file'}
                    onClick={() => void exportSet()}>
                    {exportPct !== null ? <>EXPORTING {Math.round(exportPct * 100)}%<i className="g-arrprog" style={{ width: `${Math.round(exportPct * 100)}%` }} /></> : 'EXPORT SET'}
                </button>
            </div>

            {playing && plan && <div className="g-arrnow" role="progressbar" aria-label="Set playback position" aria-valuemin={0} aria-valuemax={Math.round(plan.duration)} aria-valuenow={Math.round(playX)}>
                <span className="g-arrnowt">{fmt(playX)} / {fmt(plan.duration)}</span>
                <span className="g-arrbar"><i style={{ width: `${Math.min(100, (playX / Math.max(1, plan.duration)) * 100)}%` }} /></span>
            </div>}

            {/* the set: track rows with a transition slot between each pair */}
            <div className="g-arrlist" onPointerMove={onHandleMove} onPointerUp={() => { dragIx.current = null; }} onPointerCancel={() => { dragIx.current = null; }}>
                {trackIds.map((id, ix) => {
                    const it = items.find((i) => i.meta.id === id);
                    if (!it) return null;
                    const j = ix > 0 ? joins[ix - 1] : null;
                    return <React.Fragment key={id}>
                        {j && <>
                            <button type="button" className={'g-arrslot' + (openJoin === ix - 1 ? ' on' : '')}
                                aria-expanded={openJoin === ix - 1}
                                aria-label={`Transition ${ix}: ${j.lengthBeats} beats, ${j.fx.filter((f) => f.on).length} effects on. Tap to ${openJoin === ix - 1 ? 'close' : 'open'} the editor.`}
                                onClick={() => setOpenJoin(openJoin === ix - 1 ? null : ix - 1)}>
                                <span className="g-arrbeats">{j.lengthBeats} BEATS</span>
                                <MiniCurve spec={j} />
                                <span className="g-arrchips">
                                    {j.fx.filter((f) => f.on).map((f, k) => <span key={k} className="g-arrchip">{FX_DEFS[f.type]?.label || f.type}</span>)}
                                </span>
                                <span className="g-arrchev" aria-hidden>›</span>
                            </button>
                            {openJoin === ix - 1 && <div className="g-arredit">
                                <StudioView engine={engine} items={items} demoBufs={demoBufs} setStatus={setStatus}
                                    selA={j.aTrackId} selB={j.bTrackId} embedded
                                    specCtl={j} onSpecChange={(ns) => setJoins((prev) => prev.map((x, k) => (k === ix - 1 ? ns : x)))}
                                    onLoadDecks={onLoadDecks} />
                            </div>}
                        </>}
                        <div className={'g-artrack' + (playing && nowIx === ix ? ' now' : '')} ref={(el) => { if (el) rowRefs.current.set(ix, el); else rowRefs.current.delete(ix); }}>
                            <button type="button" className="g-arrhandle" aria-label={`Track ${ix + 1} ${it.meta.name}: drag to reorder, or use arrow keys`} style={{ touchAction: 'none' }}
                                onPointerDown={(e) => { e.preventDefault(); (e.target as Element).setPointerCapture(e.pointerId); dragIx.current = ix; }}
                                onKeyDown={(e) => {
                                    if (e.key === 'ArrowUp') { moveTrack(ix, ix - 1); e.preventDefault(); }
                                    if (e.key === 'ArrowDown') { moveTrack(ix, ix + 1); e.preventDefault(); }
                                }}>
                                <svg width={12} height={18} viewBox="0 0 12 18" aria-hidden>{[0, 1, 2].map((r) => [0, 1].map((c) => <circle key={r * 2 + c} cx={3 + c * 6} cy={3 + r * 6} r={1.6} fill="currentColor" />))}</svg>
                            </button>
                            <span className="g-arrnum">{String(ix + 1).padStart(2, '0')}</span>
                            <span className="g-arrname"><b>{it.meta.name}</b><span className="g-arrmeta">{it.meta.bpm.toFixed(0)} BPM · {it.meta.camelot} · {fmt(it.meta.duration)}</span></span>
                            <button type="button" className="g-arrx" aria-label={`Remove ${it.meta.name} from the set`} onClick={() => removeTrack(ix)}>
                                <svg width={12} height={12} viewBox="0 0 12 12" aria-hidden><path d="M2 2l8 8M10 2l-8 8" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" /></svg>
                            </button>
                        </div>
                    </React.Fragment>;
                })}
            </div>

            <div className="g-arrlib">
                <div className="g-row"><span className="g-ptitle">LIBRARY</span><span className="g-sp" />
                    {onImport && <label className="g-btn tiny file">IMPORT<input type="file" multiple accept="audio/*,.mp3,.wav,.flac,.m4a,.ogg,.aif,.aiff" onChange={(e) => { if (e.target.files) onImport(e.target.files); e.target.value = ''; }} /></label>}
                </div>
                <div className="g-arrpick" role="list" aria-label="Library tracks">
                    {items.map((i) => { const inSet = trackIds.includes(i.meta.id); return <button type="button" role="listitem" key={i.meta.id} disabled={inSet} className="g-artrack g-arrpickrow" onClick={() => addTrack(i.meta.id)} aria-label={inSet ? `${i.meta.name}, already in the set` : `Add ${i.meta.name} to the set`}>
                        <span className="g-arrname"><b>{i.meta.name}</b><span className="g-arrmeta">{i.meta.bpm.toFixed(0)} BPM · {i.meta.camelot} · {fmt(i.meta.duration)}</span></span>
                        <span className="g-arrmeta">{inSet ? 'IN SET' : '+ ADD'}</span>
                    </button>; })}
                </div>
            </div>
            {!trackIds.length && true && <p className="g-empty">Add tracks to build your set. A transition slot appears between each pair; tap it to shape the blend, then export the whole set as one WAV.</p>}
            {trackIds.length === 1 && true && <p className="g-empty">One track in the set. Add one more to create a transition slot between them, then export the set as one WAV.</p>}
        </section>
    </div>;
}
