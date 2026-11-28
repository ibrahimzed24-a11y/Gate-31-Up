'use client';
import React, { useState } from 'react';
import { getHelpers, setHelpers, resetHelpers, HELPER_FACTORY, type HelperDefaults } from '../engine/helpers';
import { Tip } from './Tip';

function Seg<T extends string>({ label, value, opts, onSet }: { label: string; value: T; opts: [T, string][]; onSet: (v: T) => void }) {
    return <span className="g-seg" role="group" aria-label={label}>{opts.map(([v, t]) => <button key={v} type="button" className={'g-btn tiny' + (value === v ? ' on' : '')} aria-pressed={value === v} onClick={() => onSet(v)}>{t}</button>)}</span>;
}
const OO: [string, string][] = [['on', 'ON'], ['off', 'OFF']];

/** Settings: how the automatic mix helpers behave for every transition. They run on their own; this is only where to change the defaults. All are estimates. */
export function HelpersSettings() {
    const [h, setH] = useState<HelperDefaults>(getHelpers());
    const set = (p: Partial<HelperDefaults>) => { setHelpers(p); setH(getHelpers()); };
    const bool = (k: 'echoChecks' | 'loudnessMatch' | 'loopExtend' | 'eqRecipe', label: string, text: string) => <div className="g-set-row"><span className="g-klabel">{label}</span>
        <Seg label={label} value={h[k] ? 'on' : 'off'} opts={OO} onSet={(v) => set({ [k]: v === 'on' } as Partial<HelperDefaults>)} /><Tip label={'About ' + label.toLowerCase()} text={text}>i</Tip></div>;
    return <section className="g-set-sec"><span className="g-ptitle">MIX HELPERS</span>
        <div className="g-set-row"><span className="g-klabel">VOCAL OUT</span>
            <Seg label="Vocal out" value={h.vocalOut} opts={[['auto', 'AUTO'], ['on', 'ON'], ['off', 'OFF']]} onSet={(v) => set({ vocalOut: v })} />
            <Tip label="About vocal out" text="Takes the outgoing track's centred vocal out where both tracks sing, so the incoming vocal is clear. AUTO acts only where the app estimates both tracks sing at once. The vocal map is an estimate.">i</Tip></div>
        <div className="g-set-row"><span className="g-klabel">BASS HAND-OFF</span>
            <Seg label="Bass hand-off" value={h.gradualBass} opts={[['auto', 'AUTO'], ['on', 'GRADUAL'], ['off', 'ONE STEP']]} onSet={(v) => set({ gradualBass: v })} />
            <Tip label="About the bass hand-off" text="Gradual hands the bass from one track to the other over about two bars, with no hole and no pile-up. One step swaps it at once.">i</Tip></div>
        {bool('echoChecks', 'ECHO CHECKS', 'Makes Echo Out cleaner: the echo is high-passed so no bass gets into the tail, and it starts one beat early.')}
        {bool('loudnessMatch', 'LOUDNESS MATCH', 'Trims the incoming track so its blend window is about as loud as the outgoing one (-9 to +6 dB). A simple estimate, not a loudness meter.')}
        {bool('loopExtend', 'LOOP OUTRO', "When the outgoing track's outro is shorter than the blend, repeats its last 4 bars until the blend ends.")}
        {bool('eqRecipe', 'EQ RECIPE', 'A standard mix under the blend: the incoming bass is cut until one swap on a bar line, the incoming highs open by the swap, the outgoing mids ease back. While on it replaces the EQ lanes of every transition.')}
        <div className="g-set-row"><button type="button" className="g-btn tiny" onClick={() => { resetHelpers(); setH({ ...HELPER_FACTORY }); }}>RESET TO DEFAULTS</button></div>
    </section>;
}
