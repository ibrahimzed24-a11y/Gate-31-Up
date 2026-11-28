'use client';
import React, { useRef, useState } from 'react';
import { FAMILIES, PLUGIN_DEFS, PLUGIN_ORDER, newPlugin, type PluginFamily, type PluginInstance, type PluginCurve } from '../engine/plugins';
import { Splitter } from './Splitter';
void Splitter;

/** Transition plugin panel: FX lane in beats, family rack, parameter panel. Everything is editable by hand; nothing fires on its own unless the DJ left it on AUTO. */
export function PluginPanel({ plugins, lengthBeats, locked, onChange, fx }: {
    fx?: { type: string; on: boolean }[]; plugins: PluginInstance[]; lengthBeats: number; locked: boolean; onChange: (p: PluginInstance[]) => void;
}) {
    const [sel, setSel] = useState<string | null>(plugins[0]?.id ?? null);
    const laneRef = useRef<HTMLDivElement>(null);
    const drag = useRef<{ id: string; mode: 'move' | 'len'; x: number; start: number; len: number } | null>(null);
    const cur = plugins.find((p) => p.id === sel) ?? null;
    const L = Math.max(1, lengthBeats);
    const upd = (id: string, patch: Partial<PluginInstance>) => onChange(plugins.map((p) => (p.id === id ? { ...p, ...patch } : p)));
    const add = (pl: (typeof PLUGIN_ORDER)[number]) => {
        if (locked) return;
        const d = PLUGIN_DEFS[pl]; const len = Math.min(d.defaultLength, L);
        const np = newPlugin(pl, 0, len); onChange([...plugins, np]); setSel(np.id);
    };
    const beatPx = () => (laneRef.current ? laneRef.current.clientWidth / L : 10);
    const snap = (p: PluginInstance, v: number) => (p.sync === 'beat' ? Math.round(v) : Math.round(v * 4) / 4);
    const down = (p: PluginInstance, mode: 'move' | 'len') => (e: React.PointerEvent) => {
        e.stopPropagation(); setSel(p.id); if (locked) return;
        (e.currentTarget as Element).setPointerCapture(e.pointerId); drag.current = { id: p.id, mode, x: e.clientX, start: p.startBeat, len: p.lengthBeats };
    };
    const move = (e: React.PointerEvent) => {
        const d = drag.current; if (!d) return; const p = plugins.find((q) => q.id === d.id); if (!p) return;
        const db = (e.clientX - d.x) / beatPx();
        if (d.mode === 'move') upd(p.id, { startBeat: Math.max(0, Math.min(L - p.lengthBeats, snap(p, d.start + db))) });
        else upd(p.id, { lengthBeats: Math.max(snap(p, 0.25) || 1, Math.min(L - p.startBeat, snap(p, d.len + db))) });
    };
    // first-fit rows so overlapping blocks never hide each other
    const rowOf: Record<string, number> = {}; const rowEnd: number[] = [];
    for (const p of plugins) { let r = rowEnd.findIndex((e) => e <= p.startBeat + 1e-6); if (r < 0) { r = rowEnd.length; rowEnd.push(0); } rowEnd[r] = p.startBeat + p.lengthBeats; rowOf[p.id] = r; }
    const laneH = Math.max(62, 12 + Math.max(1, rowEnd.length) * 26);
    const fmtMain = cur ? PLUGIN_DEFS[cur.plugin].main : null;
    const st = useRef<{ y: number; v: number } | null>(null);
    const Knob = ({ label, value, shown, onSet }: { label: string; value: number; shown: string; onSet: (v: number) => void }) => {
        return <div key={label} className="g-pp-knob" role="slider" tabIndex={0} aria-label={label} aria-valuenow={Math.round(value)} aria-valuemin={0} aria-valuemax={100}
            onPointerDown={(e) => { if (locked) return; (e.currentTarget as Element).setPointerCapture(e.pointerId); st.current = { y: e.clientY, v: value }; }}
            onPointerMove={(e) => { const s = st.current; if (s) onSet(Math.max(0, Math.min(100, Math.round(s.v + (s.y - e.clientY) * 0.7)))); }}
            onPointerUp={() => { st.current = null; }}
            onKeyDown={(e) => { if (e.key === 'ArrowUp' || e.key === 'ArrowRight') { e.preventDefault(); onSet(Math.min(100, value + (e.shiftKey ? 10 : 2))); } if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') { e.preventDefault(); onSet(Math.max(0, value - (e.shiftKey ? 10 : 2))); } }}>
            <div className="g-pp-dial"><i style={{ transform: `rotate(${-135 + value * 2.7}deg)` }} /></div>
            <b>{shown}</b><span>{label}</span>
        </div>;
    };
    const Seg = <T extends string>({ label, value, opts, onSet }: { label: string; value: T; opts: [T, string][]; onSet: (v: T) => void }) =>
        <div key={label}><span className="g-ptitle">{label}</span><div className="g-pp-seg" role="group" aria-label={label}>{opts.map(([v, l]) => <button key={v} type="button" className={value === v ? 'on' : ''} aria-pressed={value === v} disabled={locked} onClick={() => onSet(v)}>{l}</button>)}</div></div>;

    return <div className="g-pp">
        <div className="g-row"><span className="g-ptitle">FX LANE · {L} BEATS</span><span className="g-sp" /><span className="g-ptitle">TRANSITION PLUGINS</span></div>
        <div className="g-pp-lane" style={{ height: laneH }} ref={laneRef} onPointerMove={move} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} onClick={() => setSel(null)}>
            {Array.from({ length: L + 1 }, (_, b) => <i key={b} className={'g-pp-tick' + (b % 4 === 0 ? ' bar' : '')} style={{ left: `${(b / L) * 100}%` }} />)}
            {plugins.length === 0 && <span className="g-pp-hint">Pick a plugin below. It lands on the lane and you drag it where you want it.</span>}
            {plugins.map((p) => {
                const d = PLUGIN_DEFS[p.plugin];
                return <div key={p.id} className={'g-pp-blk' + (sel === p.id ? ' sel' : '') + (p.on ? '' : ' off')} role="button" tabIndex={0} aria-label={`${d.label}, beat ${p.startBeat} for ${p.lengthBeats} beats`}
                    style={{ left: `${(p.startBeat / L) * 100}%`, width: `${(p.lengthBeats / L) * 100}%`, top: 6 + (rowOf[p.id] ?? 0) * 26, background: d.color }}
                    onPointerDown={down(p, 'move')} onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => { if (e.key === 'Delete' || e.key === 'Backspace') { if (!locked) { onChange(plugins.filter((q) => q.id !== p.id)); setSel(null); } } }}>
                    <span>{d.label.toUpperCase()}{p.trigger === 'manual' ? ' · MANUAL' : ''}{d.audio ? '' : ' · NO SOUND YET'}</span>
                    <i className="g-pp-edge" onPointerDown={down(p, 'len')} aria-label="Drag to change the length" />
                </div>;
            })}
        </div>
        <div className="g-pp-body">
            <div className="g-pp-rack">
                {(Object.keys(FAMILIES) as PluginFamily[]).map((f) => {
                    const ids = PLUGIN_ORDER.filter((id) => PLUGIN_DEFS[id].family === f);
                    return <div key={f} className={'g-pp-fam' + (ids.length ? '' : ' soon')}>
                        <span className="g-ptitle">{f} · {FAMILIES[f]}</span>
                        {ids.map((id) => <button key={id} type="button" className={'g-pp-chip' + (PLUGIN_DEFS[id].audio ? '' : ' mute')} disabled={locked} onClick={() => add(id)} title={`Add ${PLUGIN_DEFS[id].label} to the lane`}><b>{PLUGIN_DEFS[id].label}</b><small>{PLUGIN_DEFS[id].blurb}</small>{!PLUGIN_DEFS[id].audio && <em className="g-pp-ui">UI only, not yet audible</em>}</button>)}
                        {!ids.length && <div className="g-pp-chip soon"><b>Coming</b><small>Not built yet</small></div>}
                    </div>;
                })}
            </div>
            <div className="g-pp-params">
                {cur && fmtMain ? <>
                    <div className="g-row"><b>{PLUGIN_DEFS[cur.plugin].label}</b><span className="g-sp" />
                        <button type="button" className="g-btn tiny" disabled={locked} onClick={() => upd(cur.id, { on: !cur.on })}>{cur.on ? 'ON' : 'OFF'}</button>
                        <button type="button" className="g-btn tiny" disabled={locked} onClick={() => { onChange(plugins.filter((q) => q.id !== cur.id)); setSel(null); }}>REMOVE</button></div>
                    {!PLUGIN_DEFS[cur.plugin].audio && <p className="g-pp-note">UI only, not yet audible. This plugin saves with the transition but makes no sound until the engine is wired.</p>}
                    {PLUGIN_DEFS[cur.plugin].legacyFx && cur.on && (fx ?? []).some((f) => f.on && f.type === PLUGIN_DEFS[cur.plugin].legacyFx) && <p className="g-pp-note warn">The old {PLUGIN_DEFS[cur.plugin].legacyFx!.toUpperCase()} effect is also on for this transition. Both will sound. Switch one off.</p>}
                    <div className="g-pp-knobs">
                        {Knob({ label: 'AMOUNT', value: cur.amount, shown: Math.round(cur.amount) + '%', onSet: (v) => upd(cur.id, { amount: v }) })}
                        {Knob({ label: fmtMain.label, value: cur.main, shown: fmtMain.fmt(cur.main), onSet: (v) => upd(cur.id, { main: v }) })}
                        <div className="g-pp-len"><span className="g-ptitle">LENGTH</span><div className="g-row" style={{ gap: 6 }}>
                            <button type="button" className="g-btn tiny" disabled={locked} aria-label="Shorter" onClick={() => upd(cur.id, { lengthBeats: Math.max(1, cur.lengthBeats - 1) })}>-</button>
                            <b>{cur.lengthBeats} {cur.lengthBeats === 1 ? 'beat' : 'beats'}</b>
                            <button type="button" className="g-btn tiny" disabled={locked} aria-label="Longer" onClick={() => upd(cur.id, { lengthBeats: Math.min(L - cur.startBeat, cur.lengthBeats + 1) })}>+</button></div>
                            <span className="g-ptitle" style={{ marginTop: 6 }}>STARTS AT BEAT</span><div className="g-row" style={{ gap: 6 }}>
                            <button type="button" className="g-btn tiny" disabled={locked} aria-label="Earlier" onClick={() => upd(cur.id, { startBeat: Math.max(0, cur.startBeat - 1) })}>-</button>
                            <b>{cur.startBeat + 1}</b>
                            <button type="button" className="g-btn tiny" disabled={locked} aria-label="Later" onClick={() => upd(cur.id, { startBeat: Math.min(L - cur.lengthBeats, cur.startBeat + 1) })}>+</button></div></div>
                    </div>
                    <div className="g-pp-opts">
                        {Seg({ label: 'SYNC', value: cur.sync, opts: [['beat', 'BEAT'], ['free', 'FREE']], onSet: (v) => upd(cur.id, { sync: v }) })}
                        {Seg<PluginCurve>({ label: 'CURVE', value: cur.curve, opts: [['lin', 'LIN'], ['ease', 'EASE'], ['step', 'STEP'], ['draw', 'DRAW']], onSet: (v) => upd(cur.id, { curve: v }) })}
                        {Seg({ label: 'TRIGGER', value: cur.trigger, opts: [['auto', 'AUTO'], ['manual', 'MANUAL']], onSet: (v) => upd(cur.id, { trigger: v }) })}
                    </div>
                    <p className="g-libhint">AUTO fires when the transition reaches this beat. MANUAL gives you a button on the Live strip and you fire it yourself. DRAW curve editing comes with the engine.</p>
                </> : <p className="g-libhint">Select a block on the lane to edit it. Drag a block to move it, drag its right edge to stretch it, Delete removes it.</p>}
            </div>
        </div>
    </div>;
}
