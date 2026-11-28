'use client';
import React from 'react';
import { Tip } from './Tip';
import type { TransitionSpec } from '../engine/studio';
import { applyEqRecipe } from '../engine/recipe';

/** the EQ lanes with the recipe written into them and the recipe switched off, so the DJ can edit the curves from there */
export const bakeRecipe = (spec: TransitionSpec): TransitionSpec => ({ ...applyEqRecipe({ ...spec, eqRecipe: true }), eqRecipe: false });

function OnOff({ label, on, onSet, disabled }: { label: string; on: boolean; onSet: (v: boolean) => void; disabled?: boolean }) {
    return <span className="g-seg" role="group" aria-label={label}>{([[true, 'ON'], [false, 'OFF']] as const).map(([v, t]) => <button key={t} type="button" className={'g-btn tiny' + (on === v ? ' on' : '')} aria-pressed={on === v} disabled={disabled} onClick={() => onSet(v)}>{t}</button>)}</span>;
}

/** EQ RECIPE and LOUDNESS MATCH switches for one transition. Both are off until the DJ turns them on. Loudness match and loop outro are shown only where they are played (the Studio preview, not set joins). */
export function AssistRow({ spec, onChange, showLoudness, disabled }: { spec: TransitionSpec; onChange: (next: TransitionSpec) => void; showLoudness: boolean; disabled?: boolean }) {
    return <span className="g-vo" role="group" aria-label="Mix helpers">
        <span className="g-klabel">EQ RECIPE</span>
        <OnOff label="EQ recipe" on={!!spec.eqRecipe} disabled={disabled} onSet={(v) => onChange({ ...spec, eqRecipe: v })} />
        {spec.eqRecipe && <><button type="button" className="g-btn tiny" disabled={disabled} title="Write the recipe into the EQ lanes and switch it off, so you can edit the curves" onClick={() => onChange(bakeRecipe(spec))}>COPY TO LANES</button><small className="g-vo-note">replaces your EQ lanes while on</small></>}
        <Tip label="About the EQ recipe" text="A standard mix under the blend: the incoming bass is cut until one swap on a bar line, the incoming highs stay low and open by the swap, the outgoing mids ease back early. While it is on it replaces the EQ lanes when you play. COPY TO LANES writes it into the lanes so you can edit it. Checked on test tones, not on real music.">i</Tip>
        <span className="g-klabel">ECHO CHECKS</span>
        <OnOff label="Echo checks" on={!!spec.echoChecks} disabled={disabled} onSet={(v) => onChange({ ...spec, echoChecks: v })} />
        <Tip label="About echo checks" text="Makes Echo Out cleaner: the echo is high-passed so no bass gets into the tail, and it starts one beat early so the tail is not late. It only changes transitions that use Echo Out, in the Studio and set preview. Not in Live yet. Checked on test tones.">i</Tip>
        {showLoudness && <>
            <span className="g-klabel">LOUDNESS MATCH</span>
            <OnOff label="Loudness match" on={!!spec.loudnessMatch} disabled={disabled} onSet={(v) => onChange({ ...spec, loudnessMatch: v })} />
            <Tip label="About loudness match" text="Trims the incoming track so its blend window is about as loud as the outgoing one (-9 to +6 dB). It is a simple estimate, not a studio loudness meter, and for now it works in the Studio preview only.">i</Tip>
            <span className="g-klabel">LOOP OUTRO</span>
            <OnOff label="Loop outro" on={!!spec.loopExtend} disabled={disabled} onSet={(v) => onChange({ ...spec, loopExtend: v })} />
            <Tip label="About loop outro" text="When the outgoing track's outro is shorter than the blend, repeats its last 4 bars until the blend ends, so the blend is not left with silence. Studio preview only for now.">i</Tip>
        </>}
    </span>;
}
