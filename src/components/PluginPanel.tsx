'use client';
import React, { useRef, useState } from 'react';
import { FAMILIES, PLUGIN_DEFS, PLUGIN_ORDER, newPlugin, usesDeckSwitch, type PluginFamily, type PluginInstance, type PluginCurve } from '../engine/plugins';
import { Splitter } from './Splitter';
import { Tip } from './Tip';
import { fmtBarBeat, fmtLength, lengthOptions, endBeat, beatsToSeconds } from '../engine/musical';
void Splitter;

/** Transition plugin panel: FX lane in beats, family rack, parameter panel. Everything is editable by hand; nothing fires on its own unless the DJ left it on AUTO. */
const AMOUNT_LABEL: Partial<Record<string, string>> = { filterSweep: 'DEPTH', bassSwap: 'BASS CUT', echoOut: 'FEEDBACK', delayThrow: 'FEEDBACK', beatRepeat: 'MIX', reverbWash: 'WET', freezeReverb: 'WET', vocalOut: 'DEPTH' };
/** plugins whose main input has three steps in the engine: shown as three buttons, not a knob */
const DISCRETE: Partial<Record<string, [number, string][]>> = { echoOut: [[17, '1/2'], [50, '1/4'], [83, '1/8']], delayThrow: [[17, '1 BEAT'], [50, '3/4 BEAT'], [83, '1/2 BEAT']], beatRepeat: [[17, '1/2 BEAT'], [50, '1/4 BEAT'], [83, '1/8 BEAT']] };
export function PluginPanel({ plugins, lengthBeats, locked, onChange, fx, bpm, takes }: {
    /** takes of this transition (copies you can change and switch between) */
    takes?: { count: number; cur: number; onSwitch: (n: number) => void; onAdd: () => void; onDelete: () => void; onKeep: () => void };
    /** master tempo of the transition, to show the length in seconds */
    bpm?: number;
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
    // A blocks (outgoing deck) on the top rows, B blocks (incoming deck) below them
    const rowOf: Record<string, number> = {}; const rowEndA: number[] = [], rowEndB: number[] = [];
    const place = (p: PluginInstance, ends: number[]) => { let r = ends.findIndex((e) => e <= p.startBeat + 1e-6); if (r < 0) { r = ends.length; ends.push(0); } ends[r] = p.startBeat + p.lengthBeats; return r; };
    for (const p of plugins) if (p.target !== 'B') rowOf[p.id] = place(p, rowEndA);
    const nA = Math.max(rowEndA.length, 1);
    for (const p of plugins) if (p.target === 'B') rowOf[p.id] = nA + place(p, rowEndB);
    const rowCount = nA + rowEndB.length, laneH = Math.max(62, 12 + rowCount * 26);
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
        {takes && <div className="g-takes" role="group" aria-label="Takes of this transition">
            <span className="g-ptitle" style={{ margin: 0 }}>TAKES</span>
            {Array.from({ length: takes.count }, (_, n) => <button key={n} type="button" className={'g-take' + (takes.cur === n ? ' on' : '')} aria-pressed={takes.cur === n} onClick={() => takes.onSwitch(n)}>{String.fromCharCode(65 + n)}</button>)}
            <button type="button" className="g-btn tiny" onClick={takes.onAdd} title="Copy this transition as a new take and change it">+ NEW TAKE</button>
            <button type="button" className="g-btn tiny" disabled={takes.count < 2} onClick={takes.onDelete}>DELETE TAKE</button>
            <span className="g-sp" />
            <button type="button" className="g-btn tiny" onClick={takes.onKeep} title="Save this take as a preset you can use in any set">SAVE TO MY TRANSITIONS</button>
        </div>}
        <div className="g-row"><span className="g-ptitle">FX LANE · {L} BEATS</span><span className="g-sp" /><span className="g-ptitle">TRANSITION PLUGINS</span></div>
        <div className="g-pp-lane" style={{ height: laneH }} ref={laneRef} onPointerMove={move} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} onClick={() => setSel(null)}>
            {Array.from({ length: L + 1 }, (_, b) => <i key={b} className={'g-pp-tick' + (b % 4 === 0 ? ' bar' : '')} style={{ left: `${(b / L) * 100}%` }} />)}
            {plugins.length === 0 && <span className="g-pp-hint">Pick a plugin below. It lands on the lane and you drag it where you want it.</span>}
            {plugins.map((p) => {
                const d = PLUGIN_DEFS[p.plugin];
                return <div key={p.id} className={'g-pp-blk' + (sel === p.id ? ' sel' : '') + (p.on ? '' : ' off')} role="button" tabIndex={0} aria-label={`${d.label} on deck ${p.target === 'B' ? 'B' : 'A'}, beat ${p.startBeat} for ${p.lengthBeats} beats`}
                    style={{ left: `${(p.startBeat / L) * 100}%`, width: `${(p.lengthBeats / L) * 100}%`, top: 6 + (rowOf[p.id] ?? 0) * 26, background: d.color }}
                    onPointerDown={down(p, 'move')} onClick={(e) => e.stopPropagation()}
                    onKeyDown={(e) => { if (e.key === 'Delete' || e.key === 'Backspace') { if (!locked) { onChange(plugins.filter((q) => q.id !== p.id)); setSel(null); } } }}>
                    <span>{d.label.toUpperCase()}{p.target === 'B' ? ' · B' : ''}</span>
                    <i className="g-pp-edge" onPointerDown={down(p, 'len')} aria-label="Drag to change the length" />
                </div>;
            })}
        </div>
        <div className="g-pp-body">
            <div className="g-pp-rack">
                {(Object.keys(FAMILIES) as PluginFamily[]).map((f) => {
                    const ids = PLUGIN_ORDER.filter((id) => PLUGIN_DEFS[id].audio && PLUGIN_DEFS[id].family === f);
                    if (!ids.length) return null;
                    return <div key={f} className={'g-pp-fam' + (ids.length ? '' : ' soon')}>
                        <span className="g-ptitle">{f} · {FAMILIES[f]}</span>
                        {ids.map((id) => <button key={id} type="button" className={'g-pp-chip' + (PLUGIN_DEFS[id].audio ? '' : ' mute')} disabled={locked} onClick={() => add(id)} title={`Add ${PLUGIN_DEFS[id].label} to the lane`}><b>{PLUGIN_DEFS[id].label}</b><small>{PLUGIN_DEFS[id].blurb}</small></button>)}
                    </div>;
                })}
            </div>
            <div className="g-pp-params">
                {cur && fmtMain ? <>
                    <div className="g-pp-devh" style={{ ['--pc' as string]: PLUGIN_DEFS[cur.plugin].color }}>
                        <i className="g-pp-devdot" /><div className="g-pp-devname"><b>{PLUGIN_DEFS[cur.plugin].label}</b><small>{PLUGIN_DEFS[cur.plugin].blurb}</small></div><span className="g-sp" />
                        <button type="button" role="switch" aria-checked={cur.on} aria-label={cur.on ? 'Plugin on' : 'Plugin off'} className={'g-switch' + (cur.on ? ' on' : '')} disabled={locked} onClick={() => upd(cur.id, { on: !cur.on })}><i /></button>
                        <button type="button" className="g-btn tiny" disabled={locked} onClick={() => { onChange(plugins.filter((q) => q.id !== cur.id)); setSel(null); }}>REMOVE</button></div>
                    {PLUGIN_DEFS[cur.plugin].legacyFx && cur.on && (fx ?? []).some((f) => f.on && f.type === PLUGIN_DEFS[cur.plugin].legacyFx) && <p className="g-pp-note warn">The old {PLUGIN_DEFS[cur.plugin].legacyFx!.toUpperCase()} effect is also on for this transition. Both will sound. Switch one off.</p>}
                    <div className="g-pp-face">
                        <section className="g-pp-card"><span className="g-ptitle">SOUND</span><div className="g-pp-knobs">
                        {Knob({ label: AMOUNT_LABEL[cur.plugin] ?? 'AMOUNT', value: cur.amount, shown: cur.plugin === 'bassSwap' ? '-' + Math.round(10 + 34 * cur.amount / 100) + ' dB' : Math.round(cur.amount) + '%', onSet: (v) => upd(cur.id, { amount: v }) })}
                        {DISCRETE[cur.plugin] ? Seg<string>({ label: fmtMain.label, value: String(DISCRETE[cur.plugin]!.find(([v]) => Math.abs(v - cur.main) < 17)?.[0] ?? DISCRETE[cur.plugin]![1][0]), opts: DISCRETE[cur.plugin]!.map(([v, l]) => [String(v), l] as [string, string]), onSet: (v) => upd(cur.id, { main: +v }) }) : Knob({ label: fmtMain.label, value: cur.main, shown: cur.plugin === 'filterSweep' && cur.mode === 'hp' ? Math.round(150 + 350 * (cur.main / 100) * (0.35 + (cur.amount / 100) * 0.65)) + ' Hz' : fmtMain.fmt(cur.main, cur.amount), onSet: (v) => upd(cur.id, { main: v }) })}
                            {cur.plugin === 'filterSweep' && Seg<'lp' | 'hp'>({ label: 'TYPE', value: cur.mode ?? 'lp', opts: [['lp', 'LOW-PASS'], ['hp', 'HIGH-PASS']], onSet: (v) => upd(cur.id, { mode: v }) })}</div></section>
                        <section className="g-pp-card"><span className="g-ptitle">TIMING</span><div className="g-pp-sde" role="group" aria-label="Start, duration and end">
                            <span className="g-ptitle">START</span><span className="g-ptitle">DURATION</span><span className="g-ptitle">END</span>
                            <div className="g-row" style={{ gap: 4, justifyContent: 'center', flexWrap: 'nowrap' }}>
                                <button type="button" className="g-btn tiny" disabled={locked} aria-label="Earlier" onClick={() => upd(cur.id, { startBeat: Math.max(0, cur.startBeat - 1) })}>-</button>
                                <b>{fmtBarBeat(cur.startBeat)}</b>
                                <button type="button" className="g-btn tiny" disabled={locked} aria-label="Later" onClick={() => upd(cur.id, { startBeat: Math.min(L - cur.lengthBeats, cur.startBeat + 1) })}>+</button></div>
                            <div className="g-row" style={{ gap: 4, justifyContent: 'center', flexWrap: 'nowrap' }}>
                                <select className="g-btn tiny" aria-label="Length" disabled={locked} value={cur.lengthBeats} onChange={(e) => upd(cur.id, { lengthBeats: Math.max(1, Math.min(L - cur.startBeat, +e.target.value)) })}>
                                    {lengthOptions(cur.lengthBeats, L - cur.startBeat).map((o) => <option key={o.beats} value={o.beats}>{o.label}</option>)}</select>
                                <button type="button" className="g-btn tiny" disabled={locked} aria-label="Shorter by a beat" onClick={() => upd(cur.id, { lengthBeats: Math.max(1, cur.lengthBeats - 1) })}>-</button>
                                <button type="button" className="g-btn tiny" disabled={locked} aria-label="Longer by a beat" onClick={() => upd(cur.id, { lengthBeats: Math.min(L - cur.startBeat, cur.lengthBeats + 1) })}>+</button></div>
                            <div className="g-row" style={{ gap: 4, justifyContent: 'center', flexWrap: 'nowrap' }}><button type="button" className="g-btn tiny" disabled={locked || cur.lengthBeats <= 1} aria-label="End earlier" onClick={() => upd(cur.id, { lengthBeats: Math.max(1, cur.lengthBeats - 1) })}>-</button>
                                <b>{fmtBarBeat(endBeat(cur.startBeat, cur.lengthBeats))}</b>
                                <button type="button" className="g-btn tiny" disabled={locked || cur.startBeat + cur.lengthBeats >= L} aria-label="End later" onClick={() => upd(cur.id, { lengthBeats: Math.min(L - cur.startBeat, cur.lengthBeats + 1) })}>+</button>{(() => { const g = PLUGIN_DEFS[cur.plugin].guide; if (!g) return null; return <Tip label={'Usual placement for ' + PLUGIN_DEFS[cur.plugin].label} text={`Starts: ${g.start}. Usual length: ${fmtLength(g.minBeats)} to ${fmtLength(g.maxBeats)}. Ends: ${g.end}.`}>i</Tip>; })()}</div>
                            <small />
                            <small>{cur.lengthBeats} {cur.lengthBeats === 1 ? 'beat' : 'beats'}{bpm ? ` · ${beatsToSeconds(cur.lengthBeats, bpm).toFixed(1)} s` : ''}</small>
                                                        <small />
                        </div></section>
                        <section className="g-pp-card"><span className="g-ptitle">BEHAVIOUR</span><div className="g-pp-opts">
                        {usesDeckSwitch(cur.plugin) && Seg<'A' | 'B'>({ label: 'DECK', value: cur.target ?? 'A', opts: [['A', 'A OUT'], ['B', 'B IN']], onSet: (v) => upd(cur.id, { target: v }) })}
                        
                        {Seg({ label: 'SYNC', value: cur.sync, opts: [['beat', 'BEAT'], ['free', 'FREE']], onSet: (v) => upd(cur.id, { sync: v }) })}
                        {Seg<PluginCurve>({ label: 'CURVE', value: cur.curve, opts: [['lin', 'LIN'], ['ease', 'EASE'], ['step', 'STEP']], onSet: (v) => upd(cur.id, { curve: v }) })}
                    </div></section>
                    </div>
                </> : <p className="g-libhint">Select a block to edit it.</p>}
            </div>
        </div>
    </div>;
}
