'use client';
import React, { useEffect, useState } from 'react';
import type { Engine } from '../engine/engine';
import { CueBus, cueSupported, getCue } from '../engine/cue';

/** HEADPHONES: choose an output device, per-deck CUE buttons, cue/main mix and volume. */
export function Headphones({ engine, setStatus }: { engine: Engine; setStatus: (s: string) => void }) {
    const [ok, setOk] = useState(true); // decided after mount so server and browser render the same
    const [dev, setDev] = useState<{ deviceId: string; label: string } | null>(null);
    const [list, setList] = useState<{ deviceId: string; label: string }[]>([]);
    const [on, setOn] = useState<[boolean, boolean]>([false, false]); const [mix, setMix] = useState(0); const [vol, setVol] = useState(0.7); const [open, setOpen] = useState(false); const [msg, setMsg] = useState('');
    const say = (t: string) => { setMsg(t); setStatus(t); };
    const bus = () => { engine.init(); return getCue(engine); };
    useEffect(() => { setOk(cueSupported()); try { const s = JSON.parse(localStorage.getItem('gate31.cue') || '{}'); if (typeof s.mix === 'number') setMix(s.mix); if (typeof s.volume === 'number') setVol(s.volume); if (s.deviceId) setDev({ deviceId: s.deviceId, label: s.deviceLabel || '' }); } catch { /* */ } }, []);
    const use = async (d: { deviceId: string; label: string }) => { const b = bus(); const err = await b.setDevice(d.deviceId, d.label); if (err) { say(err); return false; } b.onDeviceLost = (m) => { setDev(null); say(m); }; b.onDeviceBack = (m) => say(m); b.watchDevices(); setDev(d); setOpen(false); say(b.multi ? `${d.label || 'Controller'}: main plays on outputs 1-2 and your headphones on outputs 3-4. Press CUE A or CUE B to listen.` : `Headphones: ${d.label || 'output chosen'}. Press CUE A or CUE B to listen.`); return true; };
    const choose = async () => {
        setMsg('');
        let picked: { deviceId: string; label: string } | null = null;
        try { picked = await CueBus.pick(); } catch (e) { const n = (e as { name?: string })?.name; say(n === 'NotAllowedError' || n === 'AbortError' ? 'No output was chosen. Press Choose output and pick your headphones or controller in the list.' : 'The browser could not show its output list. Try again.'); return; }
        if (picked) { await use(picked); return; }
        const outs = await CueBus.outputs();
        if (outs.length < 2) say('Only one audio output was found. Plug in your controller or headphones (and switch them on), then press Choose output again.');
        setList(outs); setOpen(outs.length > 0);
    };
    const toggle = async (i: 0 | 1) => {
        if (!dev) { say('Choose your headphone output first (the Choose output button).'); return; }
        const b = bus();
        if (!b.deviceId) { const ok2 = await use(dev); if (!ok2) return; } // remembered from last time: connect it again on this press
        const v = !on[i]; b.setCue(i, v); setOn(i === 0 ? [v, on[1]] : [on[0], v]);
    };
    if (!ok) return <div className="g-hp" aria-label="Headphones"><span className="g-klabel">HEADPHONES</span><small className="g-hint">Needs Chrome or Edge (this browser cannot pick an audio output)</small></div>;
    return (
        <div className="g-hp" aria-label="Headphones">
            <span className="g-klabel" title="Cue a deck in your headphones before you bring it in. Pre-fader, after EQ and effects.">HEADPHONES</span>
            <button type="button" className="g-btn tiny" onClick={choose} aria-expanded={open}>{dev ? (dev.label || 'Output chosen').slice(0, 22) : 'Choose output…'}</button>
            {open && <select aria-label="Headphone output device" value="" onChange={(e) => { const d = list.find((x) => x.deviceId === e.target.value); if (d) void use(d); }}><option value="">Pick a device…</option>{list.map((d) => <option key={d.deviceId} value={d.deviceId}>{d.label}</option>)}</select>}
            {(['A', 'B'] as const).map((L, i) => <button type="button" key={L} className={'g-btn tiny' + (on[i] ? ' on' : '')} aria-pressed={on[i]} aria-label={`Cue deck ${L} in headphones`} onClick={() => void toggle(i as 0 | 1)}>CUE {L}</button>)}
            <label className="g-hpk" title="Cue only on the left, main mix added on the right"><span className="g-klabel">CUE</span><input type="range" min={0} max={1} step={0.01} value={mix} aria-label="Headphone cue to main mix" onChange={(e) => { const v = parseFloat(e.target.value); setMix(v); bus().setMix(v); }} /><span className="g-klabel">+MAIN</span></label>
            <label className="g-hpk"><span className="g-klabel">VOL</span><input type="range" min={0} max={1} step={0.01} value={vol} aria-label="Headphone volume" onChange={(e) => { const v = parseFloat(e.target.value); setVol(v); bus().setVolume(v); }} /></label>
            {msg && <small className="g-note g-hpmsg" role="status">{msg}</small>}
        </div>
    );
}
