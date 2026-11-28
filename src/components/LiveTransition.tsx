'use client';
import React, { useEffect, useRef, useState } from 'react';
import { actions } from '../engine/midi';
import type { Engine } from '../engine/engine';
import { VocalOutSwitch } from './VocalOutSwitch';
import type { VocalOutMode } from '../engine/vocalout';
import { loadPresets } from '../engine/studio';
import { builtinShapes, shapeFromPreset, type LiveShape, type LiveTransitionRunner, type StartChoice } from '../engine/livetrans';

/** Live TRANSITION panel: pick a shape (built-in or saved in Studio), pick where it starts, ARM. Runs between the two live decks. */
export function LiveTransition({ engine, runner, setStatus, autoDjOn, stopAutoDj, tick }: { engine: Engine; runner: LiveTransitionRunner; setStatus: (s: string) => void; autoDjOn: boolean; stopAutoDj?: () => void; tick: number }) {
    const [shapes, setShapes] = useState<LiveShape[]>(() => builtinShapes());
    const [sel, setSel] = useState(0);
    const [start, setStart] = useState('bars:4');
    const [dir, setDir] = useState<'auto' | '0' | '1'>('auto');
    const [vo, setVo] = useState<VocalOutMode>('auto');
    const [, force] = useState(0);
    useEffect(() => { setShapes([...builtinShapes(), ...loadPresets().map(shapeFromPreset)]); }, []);
    useEffect(() => { runner.onUpdate = (m) => { setStatus(m); force((n) => n + 1); }; return () => { runner.onUpdate = () => undefined; }; }, [runner, setStatus]);
    void tick;
    const refresh = () => setShapes([...builtinShapes(), ...loadPresets().map(shapeFromPreset)]);
    const cur = shapes[Math.min(sel, shapes.length - 1)];
    const playing = engine.ready ? engine.decks.map((d) => d.playing) : [false, false];
    const from: 0 | 1 = dir === 'auto' ? (playing[1] && !playing[0] ? 1 : 0) : (parseInt(dir, 10) as 0 | 1);
    const phase = runner.state.phase;
    // MIDI (learnable in Settings > Controller): live.arm arms with the settings shown here, or cancels when armed/running; live.cancel always cancels. Buttons act on press (value > 0).
    const go = useRef<() => void>(() => undefined); go.current = () => { if (runner.state.phase !== 'idle') { runner.cancel(); return; } arm(); };
    useEffect(() => { actions.set('live.arm', (v) => { if (v > 0) go.current(); }); actions.set('live.cancel', (v) => { if (v > 0) runner.cancel(); }); return () => { actions.delete('live.arm'); actions.delete('live.cancel'); }; }, [runner]);
    const outDeck = engine.ready ? engine.decks[from] : null;
    const phr = outDeck ? outDeck.phraseCues() : [], posNow = outDeck && outDeck.meta ? outDeck.pos() : 0, bl8 = outDeck?.meta?.bpm ? (60 / outDeck.meta.bpm) * 8 : 4;
    const upcoming = phr.filter((c) => c.t > posNow + bl8 * 0.5), tm = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
    const choice = (): StartChoice => {
        const [k, v] = start.split(':');
        if (k === 'cue') return { kind: 'cue', slot: parseInt(v, 10) };
        if (k === 'phrase') { const bar = parseInt(v, 10); const c = phr.find((q) => q.bar === bar); return c ? { kind: 'time', src: c.t } : { kind: 'bars', bars: 0 }; }
        if (k === 'nextphrase') { const c = upcoming[0]; return c ? { kind: 'time', src: c.t } : { kind: 'bars', bars: 0 }; }
        return { kind: 'bars', bars: parseInt(v, 10) };
    };
    const arm = () => {
        if (autoDjOn) { if (!stopAutoDj) { setStatus('Turn Auto-DJ off first: it is already mixing the decks.'); return; } stopAutoDj(); } // the DJ pressed ARM: that is a manual transition, so Auto-DJ steps aside
        engine.init(); const err = runner.arm(cur, choice(), from, undefined, { vocalOut: vo }); if (err) setStatus(err); force((n) => n + 1);
    };
    return (
        <div className="g-lt" aria-label="Live transition">
            <span className="g-klabel" title="Mixes out of the playing deck into the other one with a transition shape, starting exactly where you choose">TRANSITION</span>
            <select aria-label="Transition shape" value={sel} disabled={phase !== 'idle'} onFocus={refresh} onChange={(e) => setSel(parseInt(e.target.value, 10))}>
                {shapes.map((s, i) => <option key={s.name + i} value={i}>{s.builtin ? s.name : 'Studio: ' + s.name + ` (${s.lengthBeats} beats)`}</option>)}
            </select>
            <select aria-label="Where the transition starts" value={start} disabled={phase !== 'idle'} onChange={(e) => setStart(e.target.value)}>
                <option value="bars:0">on the next beat</option>
                {[1, 2, 4, 8, 16, 32].map((n) => <option key={n} value={'bars:' + n}>in {n} bar{n > 1 ? 's' : ''}</option>)}
                {upcoming.length > 0 && <option value="nextphrase:0">at the next phrase</option>}
                {outDeck && [0, 1, 2, 3].some((i) => outDeck.cues[i] !== null) && <optgroup label="Hot cues">{[0, 1, 2, 3].filter((i) => outDeck.cues[i] !== null).map((i) => <option key={i} value={'cue:' + i}>at hot cue {i + 1} ({tm(outDeck.cues[i] as number)})</option>)}</optgroup>}
                {upcoming.length > 0 && <optgroup label="Phrase cues">{upcoming.map((c) => <option key={c.bar} value={'phrase:' + c.bar}>at bar {c.bar} ({tm(c.t)})</option>)}</optgroup>}
            </select>
            <select aria-label="Direction" value={dir} disabled={phase !== 'idle'} onChange={(e) => setDir(e.target.value as 'auto' | '0' | '1')}>
                <option value="auto">auto (from the playing deck)</option><option value="0">A to B</option><option value="1">B to A</option>
            </select>
            <VocalOutSwitch compact spec={{ vocalOut: vo }} onChange={(p) => p.vocalOut && setVo(p.vocalOut)} disabled={phase !== 'idle'} a={outDeck?.meta ?? undefined} b={engine.ready ? engine.decks[from === 0 ? 1 : 0].meta ?? undefined : undefined} />
            {phase === 'idle' ? <button type="button" className="g-btn tiny" onClick={arm}>ARM</button> : <button type="button" className="g-btn tiny on" onClick={() => runner.cancel()}>{phase === 'armed' ? 'ARMED - CANCEL' : 'RUNNING - STOP'}</button>}
        </div>
    );
}
