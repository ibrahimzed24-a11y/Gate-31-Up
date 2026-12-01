'use client';
import React from 'react';
import type { AnalysisObject } from '../../engine/core/analysisobject';
import type { TrackMeta } from '../../engine/engine';
import type { TransitionSpec } from '../../engine/studio';
import { genreView, gridView, cuesFromMeta, latencyView, planView, mixPlanView, type LatencySnapshot, type MixPlanLike } from './model';

const Rows = ({ rows }: { rows: [string, string][] }) => <dl className="g-pdl">{rows.map(([k, v]) => <React.Fragment key={k}><dt>{k}</dt><dd>{v}</dd></React.Fragment>)}</dl>;

export function GenrePanel({ o }: { o: AnalysisObject }) {
    const g = genreView(o);
    return <section className="g-panel" aria-label={'Genre of ' + o.name}><h5 className="g-tctitle">GENRE</h5>
        {g.primary === null ? <p className="g-arrmeta">{g.note}</p> : <><Rows rows={[['Primary', `${g.primary} (${g.confidence})`], ['Secondary', g.secondary], ['Subgenres', g.subgenres], ['Characteristics', g.characteristics], ['Evidence', g.evidence.join('; ') || 'none recorded'], ['Classifier version', g.version ?? '']]} /><p className="g-arrmeta">{g.note}</p></>}
    </section>;
}
export function GridPanel({ o }: { o: AnalysisObject }) {
    const g = gridView(o);
    return <section className="g-panel" aria-label={'Beat grid of ' + o.name}><h5 className="g-tctitle">BEAT GRID: {g.status.toUpperCase()}</h5><ul className="g-autolist">{g.lines.map((l, i) => <li key={i}>{l}</li>)}</ul></section>;
}
export function CuePanel({ m, sampleRate }: { m: TrackMeta; sampleRate: number }) {
    const c = cuesFromMeta(m, sampleRate);
    return <section className="g-panel" aria-label={'Cues of ' + m.name}><h5 className="g-tctitle">CUES</h5>{c.length ? <ul className="g-autolist">{c.map((x) => <li key={x.cueId}>{cueRow(x)}</li>)}</ul> : <p className="g-arrmeta">No hot cues set on this track.</p>}</section>;
}
export function LatencyPanel({ snap }: { snap: LatencySnapshot }) {
    const v = latencyView(snap);
    return <section className="g-set-sec" aria-label="Audio latency"><span className="g-ptitle">AUDIO LATENCY</span><Rows rows={v.rows} /></section>;
}
export function PlanPanel({ spec, a, b }: { spec: TransitionSpec; a: AnalysisObject; b: AnalysisObject }) {
    const p = planView(spec, a, b);
    return <section className="g-panel" aria-label="Transition plan"><h5 className="g-tctitle">TRANSITION PLAN</h5><Rows rows={p.fields} /></section>;
}
export function MixPlanPanel({ plan, nameA, nameB }: { plan: MixPlanLike; nameA?: string; nameB?: string }) {
    const v = mixPlanView(plan, nameA, nameB);
    return <section className="g-panel" aria-label="Mix engine plan"><h5 className="g-tctitle">MIX PLAN</h5><Rows rows={v.fields} />{v.warnings.map((w, i) => <p key={i} className="g-arrmeta" role="status">{w}</p>)}</section>;
}
import { useState } from 'react';
import { CUE_TYPES, addCueAtPlayhead, moveCueByMs, moveCueByBeats, relabelCue, removeCue, nudgeGridMs, setDownbeatAt, setBeatsPerBar, unlockGrid, gridLockText, type LibraryEditApi, type EditResult } from './editModel';
import { cueRow } from './model';

/** cue list with add, move, rename, retype and delete. `onChange` is called after every successful edit so the screen can redraw. */
export function CueEditPanel({ lib, trackId, playheadSample, onChange }: { lib: LibraryEditApi; trackId: string; playheadSample: number; onChange?: () => void }) {
    const [msg, setMsg] = useState<EditResult | null>(null), [snap, setSnap] = useState(true), [, bump] = useState(0);
    const t = lib.get(trackId); if (!t) return <p className="g-arrmeta">Track not found.</p>;
    const go = (r: EditResult) => { setMsg(r); if (r.ok) { bump((n) => n + 1); onChange?.(); } };
    return <section className="g-panel" aria-label="Edit cues"><h5 className="g-tctitle">EDIT CUES</h5>
        <div className="g-set-row"><button type="button" className="g-btn tiny" onClick={() => go(addCueAtPlayhead(lib, trackId, playheadSample, 'user', snap))}>ADD CUE AT PLAYHEAD</button>
            <label className="g-klabel"><input type="checkbox" checked={snap} onChange={(e) => setSnap(e.target.checked)} /> snap to beat</label></div>
        {t.cues.length === 0 && <p className="g-arrmeta">No cues yet.</p>}
        <ul className="g-autolist">{t.cues.map((c) => <li key={c.cueId}>
            <span>{cueRow({ ...c, phrasePosition: null } as never)}{c.meta.origin === 'manual' ? ' (yours)' : ''}</span>
            <span className="g-autoact">
                <button type="button" className="g-btn tiny" aria-label={`Move ${c.cueId} one beat earlier`} onClick={() => go(moveCueByBeats(lib, trackId, c.cueId, -1))}>-1 beat</button>
                <button type="button" className="g-btn tiny" aria-label={`Move ${c.cueId} one beat later`} onClick={() => go(moveCueByBeats(lib, trackId, c.cueId, 1))}>+1 beat</button>
                <button type="button" className="g-btn tiny" aria-label={`Move ${c.cueId} 1 ms earlier`} onClick={() => go(moveCueByMs(lib, trackId, c.cueId, -1))}>-1 ms</button>
                <button type="button" className="g-btn tiny" aria-label={`Move ${c.cueId} 1 ms later`} onClick={() => go(moveCueByMs(lib, trackId, c.cueId, 1))}>+1 ms</button>
                <select aria-label={`Type of ${c.cueId}`} value={c.type} onChange={(e) => go(relabelCue(lib, trackId, c.cueId, { type: e.target.value }))}>{[...new Set([c.type, ...CUE_TYPES])].map((x) => <option key={x}>{x}</option>)}</select>
                <button type="button" className="g-btn tiny" aria-label={`Delete ${c.cueId}`} onClick={() => go(removeCue(lib, trackId, c.cueId))}>DELETE</button>
            </span></li>)}</ul>
        {msg && <p className="g-arrmeta" role="status">{msg.ok ? '' : 'Not done: '}{msg.message}</p>}
    </section>;
}
/** beat-grid editing: nudge, set bar 1 at the playhead, beats per bar, unlock. Any edit locks the grid. */
export function GridEditPanel({ lib, trackId, playheadSample, onChange }: { lib: LibraryEditApi; trackId: string; playheadSample: number; onChange?: () => void }) {
    const [msg, setMsg] = useState<EditResult | null>(null), [, bump] = useState(0);
    const t = lib.get(trackId); if (!t) return <p className="g-arrmeta">Track not found.</p>;
    const go = (r: EditResult) => { setMsg(r); if (r.ok) { bump((n) => n + 1); onChange?.(); } };
    return <section className="g-panel" aria-label="Edit beat grid"><h5 className="g-tctitle">EDIT BEAT GRID</h5><p className="g-arrmeta">{gridLockText(t)}</p>
        <div className="g-set-row">{[-10, -1, 1, 10].map((d) => <button key={d} type="button" className="g-btn tiny" aria-label={`Move the grid ${d} ms`} onClick={() => go(nudgeGridMs(lib, trackId, d))}>{d > 0 ? '+' : ''}{d} ms</button>)}
            <button type="button" className="g-btn tiny" onClick={() => go(setDownbeatAt(lib, trackId, playheadSample))}>BAR 1 AT PLAYHEAD</button>
            {[3, 4, 6].map((n) => <button key={n} type="button" className="g-btn tiny" onClick={() => go(setBeatsPerBar(lib, trackId, n))}>{n}/4</button>)}
            <button type="button" className="g-btn tiny" disabled={!t.gridLockedByUser} onClick={() => go(unlockGrid(lib, trackId))}>UNLOCK</button></div>
        {msg && <p className="g-arrmeta" role="status">{msg.ok ? '' : 'Not done: '}{msg.message}</p>}
    </section>;
}
