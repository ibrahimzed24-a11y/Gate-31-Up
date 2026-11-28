'use client';
import React, { useEffect, useState } from 'react';
import type { Engine } from '../engine/engine';
import { CueBus, cueSupported, getCue } from '../engine/cue';

/** HEADPHONES: choose an output device, per-deck CUE buttons, cue/main mix and volume. Not tested with real headphone hardware yet. */
export function Headphones({ engine, setStatus }: { engine: Engine; setStatus: (s: string) => void }) {
    const [ok, setOk] = useState(true); // decided after mount so server and browser render the same
    const [dev, setDev] = useState<{ deviceId: string; label: string } | null>(null);
    const [list, setList] = useState<{ deviceId: string; label: string }[]>([]);
    const [on, setOn] = useState<[boolean, boolean]>([false, false]); const [mix, setMix] = useState(0); const [vol, setVol] = useState(0.7); const [open, setOpen] = useState(false);
    const bus = () => { engine.init(); return getCue(engine); };
    useEffect(() => { setOk(cueSupported()); try { const s = JSON.parse(localStorage.getItem('gate31.cue') || '{}'); if (typeof s.mix === 'number') setMix(s.mix); if (typeof s.volume === 'number') setVol(s.volume); if (s.deviceId) setDev({ deviceId: s.deviceId, label: s.deviceLabel || '' }); } catch { /* */ } }, []);
    const use = async (d: { deviceId: string; label: string }) => { const b = bus(); const err = await b.setDevice(d.deviceId, d.label); if (err) { setStatus(err); return; } setDev(d); setOpen(false); setStatus(`Headphones: ${d.label || 'output chosen'}. Press CUE A or CUE B to listen.`); };
    const choose = async () => {
        try { const d = await CueBus.pick(); if (d) { await use(d); return; } } catch { /* user dismissed the picker */ return; }
        setList(await CueBus.outputs()); setOpen((v) => !v);
    };
    const toggle = (i: 0 | 1) => { if (!dev) { setStatus('Choose your headphone output first.'); return; } const b = bus(); const v = !on[i]; b.setCue(i, v); setOn(i === 0 ? [v, on[1]] : [on[0], v]); };
    if (!ok) return <div className="g-hp" aria-label="Headphones"><span className="g-klabel">HEADPHONES</span><small className="g-hint">Needs Chrome or Edge (this browser cannot pick an audio output)</small></div>;
    return (
        <div className="g-hp" aria-label="Headphones">
            <span className="g-klabel" title="Cue a deck in your headphones before you bring it in. Pre-fader, after EQ and effects.">HEADPHONES</span>
            <button type="button" className="g-btn tiny" onClick={choose} aria-expanded={open}>{dev ? (dev.label || 'Output chosen').slice(0, 22) : 'Choose output…'}</button>
            {open && <select aria-label="Headphone output device" value="" onChange={(e) => { const d = list.find((x) => x.deviceId === e.target.value); if (d) void use(d); }}><option value="">Pick a device…</option>{list.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label}</option>)}</select>}
            {(['A', 'B'] as const).map((L, i) => <button type="button" key={L} className={'g-btn tiny' + (on[i] ? ' on' : '')} aria-pressed={on[i]} aria-label={`Cue deck ${L} in headphones`} onClick={() => toggle(i as 0 | 1)}>CUE {L}</button>)}
            <label className="g-hpk" title="Cue only on the left, main mix added on the right"><span className="g-klabel">CUE</span><input type="range" min={0} max={1} step={0.01} value={mix} aria-label="Headphone cue to main mix" onChange={(e) => { const v = parseFloat(e.target.value); setMix(v); bus().setMix(v); }} /><span className="g-klabel">+MAIN</span></label>
            <small className="g-hint g-hpnote" title="Headphone cue has been checked in software only, not with real headphone hardware">not tested with hardware</small>
            <label className="g-hpk"><span className="g-klabel">VOL</span><input type="range" min={0} max={1} step={0.01} value={vol} aria-label="Headphone volume" onChange={(e) => { const v = parseFloat(e.target.value); setVol(v); bus().setVolume(v); }} /></label>
        </div>
    );
}
