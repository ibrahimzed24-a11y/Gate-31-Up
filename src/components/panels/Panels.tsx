'use client';
import React from 'react';
import type { AnalysisObject } from '../../engine/core/analysisobject';
import type { TrackMeta } from '../../engine/engine';
import type { TransitionSpec } from '../../engine/studio';
import { genreView, gridView, cuesFromMeta, cueRow, latencyView, planView, mixPlanView, type LatencySnapshot, type MixPlanLike } from './model';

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
