'use client';
import React, { useEffect, useMemo, useRef, useState, ReactNode } from 'react';
import type { Engine } from '../engine/engine';
import type { StudioHandle } from '../engine/studio';
import {
    TransitionSpec, StudioTrack, defaultSpec, evalCurve, xfadeGains, FX_DEFS,
} from '../engine/studio';
import { planSet, buildSet, renderSetWav, loadSet, saveSet, clearSet, SetPlan } from '../engine/arranger';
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


/** waveform of the part of a track that actually plays in the set (source seconds from..to), drawn from the stored 100-per-second peaks */
function Waveform({ hi, from, to, width, height }: { hi: Float32Array; from: number; to: number; width: number; height: number }) {
    const ref = useRef<HTMLCanvasElement | null>(null);
    useEffect(() => {
        const c = ref.current; if (!c) return;
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        c.width = Math.round(width * dpr); c.height = Math.round(height * dpr);
        const g = c.getContext('2d'); if (!g) return;
        g.clearRect(0, 0, c.width, c.height);
        const css = getComputedStyle(c);
        g.fillStyle = css.getPropertyValue('--accent').trim() || '#19A9DC';
        g.globalAlpha = 0.85;
        const i0 = Math.max(0, Math.floor(from * 100)), i1 = Math.min(hi.length, Math.max(i0 + 1, Math.ceil(to * 100)));
        const mid = c.height / 2, per = (i1 - i0) / c.width;
        let mx = 0; for (let i = i0; i < i1; i++) if (hi[i] > mx) mx = hi[i];
        const norm = mx > 0 ? 1 / mx : 1;
        for (let x = 0; x < c.width; x += Math.max(1, Math.round(dpr))) {
            let m = 0; const a = i0 + Math.floor(x * per), b = Math.min(i1, i0 + Math.max(Math.floor((x + 1) * per), Math.floor(x * per) + 1));
            for (let i = a; i < b; i++) if (hi[i] > m) m = hi[i];
            const h = Math.max(1, m * norm * (c.height * 0.44));
            g.fillRect(x, mid - h, Math.max(1, Math.round(dpr) - (dpr > 1 ? 0 : 0)), h * 2);
        }
    }, [hi, from, to, width, height, typeof document !== 'undefined' ? document.documentElement.dataset.theme : '']);
    return <canvas ref={ref} className="g-clipwave" style={{ width, height }} />;
}

export function ArrangerView({ engine, items, demoBufs, setStatus, onLoadDecks, onImport, assistants, addRequest, onAddHandled }: {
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
    const [asstOpen, setAsstOpen] = useState(false);
    const [query, setQuery] = useState('');
    const [zoom, setZoom] = useState(1);
    const [boxW, setBoxW] = useState(900);
    const scrollRef = useRef<HTMLDivElement | null>(null);
    const [exportPct, setExportPct] = useState<number | null>(null);
    const [hydrated, setHydrated] = useState(false);
    const bufsRef = useRef(new Map<string, AudioBuffer>());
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

        useEffect(() => {
        const el = scrollRef.current; if (!el) return;
        const ro = new ResizeObserver(() => setBoxW(el.clientWidth)); ro.observe(el); setBoxW(el.clientWidth);
        return () => ro.disconnect();
    }, [items.length]);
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

    const lastReq = useRef(0);
    useEffect(() => {
        if (!addRequest || !hydrated || addRequest.n === lastReq.current) return;
        lastReq.current = addRequest.n;
        if (items.some((i) => i.meta.id === addRequest.id) && !trackIds.includes(addRequest.id)) addTrack(addRequest.id);
        onAddHandled?.();
    }, [addRequest, hydrated]); // eslint-disable-line react-hooks/exhaustive-deps
    const addTrack = (id: string) => {
        const ids = [...trackIds, id];
        setTrackIds(ids);
        setJoins((prev) => rejoin(ids, prev));
        const it = items.find((i) => i.meta.id === id);
        setStatus(`Studio: "${it?.meta.name}" added to the set (${ids.length} tracks).`);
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

    const metas = useMemo(() => trackIds.map((id) => items.find((i) => i.meta.id === id)?.meta).filter((m): m is NonNullable<typeof m> => !!m), [trackIds, items]);
    const plan = useMemo<SetPlan | null>(() => {
        if (metas.length < 2 || joins.length !== metas.length - 1) return null;
        try { return planSet(joins, metas); } catch { return null; }
    }, [metas, joins]);
    const totalSec = plan ? plan.duration : metas.length === 1 ? metas[0].duration : 0;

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

    const LANE_H = 76, RULER_H = 30, HDR_W = 150;
    const fitPps = Math.max(2, (boxW - 24) / Math.max(60, totalSec + 6));
    const pps = fitPps * zoom;
    const canvasW = Math.max(boxW, Math.ceil((totalSec + 6) * pps));
    const nLanes = trackIds.length;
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
    const nowIx = (() => {
        if (!playing || !plan) return -1;
        let k = 0; for (let i = 0; i < plan.starts.length; i++) if (playX >= plan.starts[i]) k = i; return k;
    })();
    useEffect(() => { if (openJoin !== null) inspRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }, [openJoin]);
    // keep the playhead in view while playing
    useEffect(() => {
        const el = scrollRef.current; if (!playing || !el) return;
        const x = playX * pps;
        if (x < el.scrollLeft + 20 || x > el.scrollLeft + el.clientWidth - 60) el.scrollLeft = Math.max(0, x - el.clientWidth * 0.25);
    }, [playX, playing, pps]);
    const tick = pps >= 14 ? 10 : pps >= 7 ? 20 : pps >= 3.5 ? 30 : 60;
    const ticks: number[] = []; for (let t = 0; t <= totalSec + 6; t += tick) ticks.push(t);
    const barPx = (4 * 60 / Math.max(60, setBpm)) * pps;
    const q = query.trim().toLowerCase();
    const shown = items.filter((i) => !q || i.meta.name.toLowerCase().includes(q));
    const inspRef = useRef<HTMLElement | null>(null);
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
            <div className="g-tread" aria-live="off"><span className="g-ptitle">POSITION</span><span className="g-tnum">{fmt(playing ? playX : 0)} <i>/ {totalSec ? fmt(totalSec) : '–:––'}</i></span></div>
            <div className="g-tread"><span className="g-ptitle">SET BPM</span>
                <span className="g-bpm"><button type="button" className="g-step" aria-label="Lower the set BPM" disabled={!joins.length} onClick={() => setMasterBpm(setBpm - 1)}>−</button><span className="g-tnum" aria-live="polite">{setBpm.toFixed(0)}</span><button type="button" className="g-step" aria-label="Raise the set BPM" disabled={!joins.length} onClick={() => setMasterBpm(setBpm + 1)}>+</button></span></div>
            <span className="g-sp" />
            <div className="g-tzoom" role="group" aria-label="Timeline zoom"><button type="button" className="g-step" aria-label="Zoom out" disabled={zoom <= 0.5} onClick={() => setZoom((z) => Math.max(0.5, z / 1.5))}>−</button><span className="g-ptitle">ZOOM</span><button type="button" className="g-step" aria-label="Zoom in" disabled={zoom >= 6} onClick={() => setZoom((z) => Math.min(6, z * 1.5))}>+</button></div>
            {assistants && <button type="button" className={'g-btn tiny' + (asstOpen ? ' on' : '')} aria-expanded={asstOpen} onClick={() => setAsstOpen((v) => !v)}>ASSISTANTS</button>}
            <button type="button" className="g-btn tiny g-libtoggle" aria-expanded={libOpen} onClick={() => setLibOpen((v) => !v)}>LIBRARY</button>
            <button type="button" className={'g-arrexport g-texport' + (exportPct !== null ? ' busy' : '')} disabled={!joins.length || exportPct !== null || metas.length < 2}
                aria-label={exportPct !== null ? `Exporting the set, ${Math.round(exportPct * 100)} percent` : 'Export the whole set as one WAV file'} onClick={() => void exportSet()}>
                {exportPct !== null ? <>EXPORTING {Math.round(exportPct * 100)}%<i className="g-arrprog" style={{ width: `${Math.round(exportPct * 100)}%` }} /></> : 'EXPORT SET'}
            </button>
        </div>
        {assistants && asstOpen && <section className="g-panel g-autopanel" style={{ marginTop: 10 }}><span className="g-ptitle">ASSISTANTS</span>{assistants}</section>}

        <div className="g-studiobody">
            {/* library: always visible on laptop, a drawer on phones */}
            <aside className={'g-lib' + (libOpen ? ' open' : '')} aria-label="Library">
                <div className="g-row"><span className="g-ptitle">LIBRARY</span><span className="g-sp" />{importBtn}</div>
                <input className="g-libsearch" type="search" placeholder="Search tracks" aria-label="Search library" value={query} onChange={(e) => setQuery(e.target.value)} />
                <div className="g-liblist" role="list">
                    {shown.map((i) => { const inSet = trackIds.includes(i.meta.id); return <button type="button" role="listitem" key={i.meta.id} className={'g-librow' + (inSet ? ' in' : '')} draggable={!inSet}
                        onDragStart={(e) => { e.dataTransfer.setData('text/g31-track', i.meta.id); e.dataTransfer.effectAllowed = 'copy'; }}
                        disabled={inSet} onClick={() => { addTrack(i.meta.id); setLibOpen(false); }}
                        aria-label={inSet ? `${i.meta.name}, already in the set` : `Add ${i.meta.name} to the set`}>
                        <span className="g-arrname"><b>{i.meta.name}</b><span className="g-arrmeta">{i.meta.bpm.toFixed(0)} BPM · {i.meta.camelot} · {fmt(i.meta.duration)}</span></span>
                        <span className="g-libadd">{inSet ? 'IN SET' : '+'}</span>
                    </button>; })}
                    {!shown.length && <p className="g-empty">No track matches "{query}".</p>}
                </div>
                <p className="g-libhint">Tap a track to add it to the end of the set, or drag it onto the timeline.</p>
            </aside>

            {/* timeline */}
            <section className="g-tl" aria-label="Set timeline"
                onDragOver={(e) => { if (e.dataTransfer.types.includes('text/g31-track')) e.preventDefault(); }}
                onDrop={(e) => { const id = e.dataTransfer.getData('text/g31-track'); if (id && !trackIds.includes(id)) { e.preventDefault(); addTrack(id); } }}>
                <div className="g-tlhead" style={{ width: HDR_W }}>
                    <div style={{ height: RULER_H }} className="g-tlcorner"><span className="g-ptitle">TRACKS</span></div>
                    {lanes.map(({ it, ix }) => <div key={it.meta.id} className={'g-tlh' + (nowIx === ix ? ' now' : '')} style={{ height: LANE_H }}>
                        <span className="g-arrnum">{String(ix + 1).padStart(2, '0')}</span>
                        <span className="g-tlhn"><b title={it.meta.name}>{it.meta.name}</b><span className="g-arrmeta">{it.meta.bpm.toFixed(0)} BPM · {it.meta.camelot}</span></span>
                        <span className="g-tlhb">
                            <button type="button" aria-label={`Move ${it.meta.name} earlier`} disabled={ix === 0} onClick={() => moveTrack(ix, ix - 1)}>▲</button>
                            <button type="button" aria-label={`Move ${it.meta.name} later`} disabled={ix === nLanes - 1} onClick={() => moveTrack(ix, ix + 1)}>▼</button>
                            <button type="button" aria-label={`Remove ${it.meta.name} from the set`} onClick={() => removeTrack(ix)}>✕</button>
                        </span>
                    </div>)}
                    <div className="g-tlh gen" style={{ height: LANE_H - 18 }}><span className="g-ptitle">GENERATE</span></div>
                </div>
                <div className="g-tlscroll" ref={scrollRef}>
                    <div className="g-tlcanvas" style={{ width: canvasW, height: RULER_H + nLanes * LANE_H + (LANE_H - 18) + 6, ['--bar' as string]: `${barPx}px` }}>
                        <div className="g-ruler" style={{ height: RULER_H }}>{ticks.map((t) => <span key={t} style={{ left: t * pps }}>{fmt(t)}</span>)}</div>
                        <div className="g-lanebg" style={{ top: RULER_H, height: nLanes * LANE_H }} />
                        {lanes.map(({ it, ix, start, stop, srcOff, rate }) => <div key={it.meta.id} className={'g-clip' + (nowIx === ix ? ' now' : '')}
                            style={{ left: start * pps, width: Math.max(8, (stop - start) * pps), top: RULER_H + ix * LANE_H + 6, height: LANE_H - 12 }}>
                            <Waveform hi={it.meta.hi} from={srcOff} to={srcOff + (stop - start) * rate} width={Math.max(8, Math.round((stop - start) * pps))} height={LANE_H - 12} />
                            <span className="g-clipname">{it.meta.name}</span>
                        </div>)}
                        {plan && joins.map((j, k) => {
                            const x0 = plan.joinStart[k] * pps, w = Math.max(14, (plan.joinEnd[k] - plan.joinStart[k]) * pps);
                            return <button type="button" key={k} className={'g-zone' + (openJ === k ? ' on' : '')} aria-expanded={openJ === k}
                                aria-label={`Transition ${k + 1}: ${j.lengthBeats} beats, ${j.fx.filter((f) => f.on).length} effects on. Tap to ${openJ === k ? 'close' : 'open'} the editor.`}
                                style={{ left: x0, width: w, top: RULER_H + k * LANE_H + 2, height: LANE_H * 2 - 4 }}
                                onClick={() => setOpenJoin(openJ === k ? null : k)}>
                                {w > 30 && <span className="g-zlen">{w > 60 ? `${j.lengthBeats} BEATS` : j.lengthBeats}</span>}{w > 60 && <><MiniCurve spec={j} />{w > 90 && <span className="g-arrchips">{j.fx.filter((f) => f.on).map((f, n) => <span key={n} className="g-arrchip">{FX_DEFS[f.type]?.label || f.type}</span>)}</span>}</>}
                            </button>;
                        })}
                        <div className="g-genlane" style={{ top: RULER_H + nLanes * LANE_H + 6, height: LANE_H - 18 }}><span>AI-generated tracks will land here</span></div>
                        {playing && <div className="g-playhead" style={{ left: playX * pps }} />}
                        {!nLanes && <div className="g-tlempty"><p>Your set is empty.</p><p className="g-arrmeta">Add tracks from the library. Each pair gets a transition you can shape on the timeline.</p><button type="button" className="g-btn tiny g-libtoggle" onClick={() => setLibOpen(true)}>OPEN LIBRARY</button></div>}
                    </div>
                </div>
            </section>
        </div>

        {/* inspector: the selected transition, edited with the same Studio editor */}
        {openJ !== null && joins[openJ] && <section className="g-panel g-inspect" aria-label="Transition editor" ref={inspRef}>
            <div className="g-row"><span className="g-ptitle" style={{ margin: 0 }}>TRANSITION {openJ + 1} · {metas[openJ]?.name} → {metas[openJ + 1]?.name}</span><span className="g-sp" /><button type="button" className="g-btn tiny" onClick={() => setOpenJoin(null)}>CLOSE</button></div>
            <StudioView engine={engine} items={items} demoBufs={demoBufs} setStatus={setStatus}
                selA={joins[openJ].aTrackId} selB={joins[openJ].bTrackId} embedded
                specCtl={joins[openJ]} onSpecChange={(ns) => setJoins((prev) => prev.map((x, k) => (k === openJ ? ns : x)))}
                onLoadDecks={onLoadDecks} />
        </section>}
        {nLanes === 1 && <p className="g-empty">One track in the set. Add one more to create a transition on the timeline.</p>}
        <div className="g-row" style={{ marginTop: 10, justifyContent: 'flex-end' }}>
            <button type="button" className="g-btn tiny" onClick={() => { stopSet(); clearSet(); setTrackIds([]); setJoins([]); setOpenJoin(null); setStatus('Studio: set cleared on this device.'); }} disabled={!nLanes}>CLEAR SET</button>
        </div>
    </div>;
}
