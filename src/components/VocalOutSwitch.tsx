'use client';
import React from 'react';
import { Tip } from './Tip';
import { vocalOutActive, type TrackGrid, type VocalOutMode } from '../engine/vocalout';

const REASON: Record<string, string> = { 'both vocals': 'both tracks sound vocal', 'forced on': 'you set it on', 'forced off': 'you set it off', unsure: 'not sure, left alone', 'no vocals': 'no vocal found' };
/** The words next to the switch: what Vocal Out will do for this pair and why. Pure, so it can be tested. */
export function vocalOutLabel(mode: VocalOutMode, a?: Partial<TrackGrid>, b?: Partial<TrackGrid>): string {
    const r = vocalOutActive({ vocalOut: mode }, a as TrackGrid | undefined, b as TrackGrid | undefined);
    return mode === 'auto' ? `auto: ${r.active ? 'on' : 'off'}, ${REASON[r.reason] ?? r.reason}` : mode;
}

/** VOCAL OUT: AUTO / ON / OFF for one transition. It takes the outgoing track's centred vocal out while the blend runs. Auto turns it on only when both tracks are estimated to have vocals. */
export function VocalOutSwitch({ value, onChange, a, b, disabled }: { value: VocalOutMode; onChange: (v: VocalOutMode) => void; a?: Partial<TrackGrid>; b?: Partial<TrackGrid>; disabled?: boolean }) {
    return <span className="g-vo" role="group" aria-label="Vocal out">
        <span className="g-klabel">VOCAL OUT</span>
        <span className="g-seg">{(['auto', 'on', 'off'] as const).map((m) => <button key={m} type="button" className={'g-btn tiny' + (value === m ? ' on' : '')} aria-pressed={value === m} disabled={disabled} onClick={() => onChange(m)}>{m.toUpperCase()}</button>)}</span>
        <small className="g-vo-note">{vocalOutLabel(value, a, b)}</small>
        <Tip label="About vocal out" text="Takes the outgoing track's centred vocal out during the transition, so the incoming vocal is clear. The vocal check is an estimate from the sound: it can miss a voice or mistake a lead synth. It works best on stereo tracks with the vocal in the centre, and it also thins other centred sounds. You can switch it on or off any time.">i</Tip>
    </span>;
}
