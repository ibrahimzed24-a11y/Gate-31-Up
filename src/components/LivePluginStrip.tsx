'use client';
import React from 'react';
import { PLUGIN_DEFS, type PluginInstance } from '../engine/plugins';

/** Live strip: the transition plugins of the next transition as big, hand-fired buttons. Presentational: the parent owns the runner. */
export function LivePluginStrip({ items, secondsToStart, firedIds, onFire }: {
    items: PluginInstance[]; secondsToStart: number | null; firedIds: string[];
    onFire: (p: PluginInstance) => void; 
}) {
    items = items.filter((p) => PLUGIN_DEFS[p.plugin].audio);
    if (!items.length) return null;
    return <section className="g-panel g-lps" aria-label="Transition plugins on Live">
        <div className="g-row"><span className="g-ptitle">TRANSITION PLUGINS</span><span className="g-sp" />
            <span className="g-ptitle">{secondsToStart == null ? 'NO TRANSITION ARMED' : secondsToStart > 0 ? `NEXT TRANSITION IN ${Math.floor(secondsToStart / 60)}:${String(Math.floor(secondsToStart % 60)).padStart(2, '0')}` : 'TRANSITION RUNNING'}</span></div>
        <div className="g-lps-row">
            {items.map((p) => {
                const d = PLUGIN_DEFS[p.plugin], fired = firedIds.includes(p.id), auto = p.trigger === 'auto';
                return <button key={p.id} type="button" className={'g-lps-btn' + (fired ? ' fired' : '') + (d.audio ? '' : ' mute')} style={{ ['--pc' as string]: d.color }} aria-pressed={fired}
                    onClick={() => onFire(p)} title={d.audio ? `Fire ${d.label} now` : undefined}>
                    <b>{d.label}</b>
                    <small>{fired ? 'FIRED' : auto ? `AUTO · beat ${p.startBeat + 1} · ${p.lengthBeats} beats` : `MANUAL · tap to fire · ${p.lengthBeats} beats`}</small>
                </button>;
            })}
            <span className="g-sp" />
        </div>
    </section>;
}
