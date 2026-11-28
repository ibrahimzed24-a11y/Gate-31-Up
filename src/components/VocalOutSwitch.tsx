'use client';
import React from 'react';
import { Tip } from './Tip';
import { vocalOutActive, gradualBassOn, vocalLengthAdvice, type TrackGrid, type VocalOutMode, type VocalMode } from '../engine/vocalout';

export interface VocalSpec { vocalOut?: VocalOutMode; vocalMode?: VocalMode; gradualBass?: 'auto' | 'on' | 'off'; startBeatA?: number; lengthBeats?: number; slideBeats?: number; bInBeat?: number }
const REASON: Record<string, string> = { 'both vocals': 'both tracks sing here', 'forced on': 'you set it on', 'forced off': 'you set it off', unsure: 'not sure, left alone', 'no vocals': 'no vocal found', 'no overlap': 'the mix sits in a gap, nothing to remove' };

/** The words next to the switch: what Vocal Out will do for this pair and why. Pure, so it can be tested. */
export function vocalOutLabel(spec: VocalSpec, a?: TrackGrid, b?: TrackGrid): string {
    const m = spec.vocalOut ?? 'auto', r = vocalOutActive(spec, a, b);
    return m === 'auto' ? `auto: ${r.active ? 'on' : 'off'}, ${REASON[r.reason] ?? r.reason}` : m;
}
/** the bass hand-off words: what AUTO will pick for this pair */
export function bassLabel(spec: VocalSpec & { startBeatA: number; lengthBeats: number }, a?: TrackGrid): string {
    const m = spec.gradualBass ?? 'auto';
    return m === 'auto' ? `auto: ${gradualBassOn(spec, a) ? 'gradual, a vocal leans on the bass' : 'one step'}` : m === 'on' ? 'gradual' : 'one step';
}

function Seg<T extends string>({ value, opts, onSet, disabled, label }: { value: T; opts: [T, string][]; onSet: (v: T) => void; disabled?: boolean; label: string }) {
    return <span className="g-seg" role="group" aria-label={label}>{opts.map(([v, t]) => <button key={v} type="button" className={'g-btn tiny' + (value === v ? ' on' : '')} aria-pressed={value === v} disabled={disabled} onClick={() => onSet(v)}>{t}</button>)}</span>;
}

/** VOCAL OUT for one transition: AUTO / ON / OFF, REMOVE or DIP, and the bass hand-off. Estimates only, always overridable. Live passes only the vocal switch (the rest is a Studio setting). */
export function VocalOutSwitch({ spec, onChange, a, b, disabled, compact }: { spec: VocalSpec; onChange: (patch: Partial<VocalSpec>) => void; a?: TrackGrid; b?: TrackGrid; disabled?: boolean; compact?: boolean }) {
    const mode = spec.vocalOut ?? 'auto', vo = vocalOutActive(spec, a, b);
    const full = !compact && spec.startBeatA !== undefined && spec.lengthBeats !== undefined;
    const adv = full ? vocalLengthAdvice({ ...spec, startBeatA: spec.startBeatA!, lengthBeats: spec.lengthBeats!, slideBeats: spec.slideBeats ?? 0, bInBeat: spec.bInBeat ?? 0 }, a, b) : null;
    return <span className="g-vo" role="group" aria-label="Vocal out">
        <span className="g-klabel">VOCAL OUT</span>
        <Seg label="Vocal out mode" value={mode} disabled={disabled} onSet={(v) => onChange({ vocalOut: v })} opts={[['auto', 'AUTO'], ['on', 'ON'], ['off', 'OFF']]} />
        {mode !== 'off' && !compact && <Seg label="How the vocal leaves" value={spec.vocalMode ?? 'remove'} disabled={disabled} onSet={(v) => onChange({ vocalMode: v })} opts={[['remove', 'REMOVE'], ['dip', 'DIP']]} />}
        <small className="g-vo-note">{vocalOutLabel(spec, a, b)}{vo.reason === 'both vocals' && vo.overlap && spec.lengthBeats ? `, beats ${Math.round(vo.overlap[0])} to ${Math.round(vo.overlap[1])} of ${spec.lengthBeats}` : ''}</small>
        <Tip label="About vocal out" text="Takes the outgoing track's centred vocal out where both tracks sing, so the incoming vocal is clear. REMOVE cancels the centre. DIP only lowers the voice range (about 1 to 4 kHz) a few dB, a gentler option. The vocal map is an estimate from the sound: it can miss a voice or mistake a lead synth. It works best on stereo tracks with the vocal in the centre. You can switch it on or off any time.">i</Tip>
        {full && <>
            <span className="g-klabel">BASS SWAP</span>
            <Seg label="Bass hand-off" value={spec.gradualBass ?? 'auto'} disabled={disabled} onSet={(v) => onChange({ gradualBass: v })} opts={[['auto', 'AUTO'], ['on', 'GRADUAL'], ['off', 'ONE STEP']]} />
            <small className="g-vo-note">{bassLabel({ ...spec, startBeatA: spec.startBeatA!, lengthBeats: spec.lengthBeats! }, a)}</small>
            {adv && adv.capBeats !== null && <small className="g-vo-note warn">{adv.reason}</small>}
        </>}
    </span>;
}
