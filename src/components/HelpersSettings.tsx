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
        {bool('echoChecks', 'ECHO CHECKS', 'Makes Echo Out cleaner: the echo is high-passed so no bass gets into the tail, and it starts one beat early.')}
        {bool('loudnessMatch', 'LOUDNESS MATCH', 'Trims the incoming track so its blend window is about as loud as the outgoing one (-9 to +6 dB). A simple estimate, not a loudness meter.')}
    </section>;
}
