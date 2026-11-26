// Controller profile format (JSON) and its compiler. A profile lists controls: which MIDI message (type, channel, number, encoding) runs which app action.
// "outputs" is reserved for LED / hardware feedback (not used yet).
import type { Preset, CcBinding } from './presets';
export type Encoding = 'abs7' | 'abs14' | 'rel-signed' | 'rel-center64';
export type InputType = 'note' | 'cc' | 'pitchbend';
export interface ProfileControl { action: string; input: { type: InputType; channel: number; number: number; lsb?: number; encoding?: Encoding }; curve?: 'eq' }
export type ProfileStatus = 'tested' | 'spec' | 'user';
export interface Profile { schema: 1; id: string; name: string; vendor: string; match: string; source: string; status?: ProfileStatus; notes: string; outputs: unknown[]; controls: ProfileControl[] }
export const STATUS_LABEL: Record<ProfileStatus, string> = { tested: 'Tested on hardware', spec: 'Official spec, untested', user: 'User-made' };
const CURVES: Record<string, (n: number) => number> = { eq: (n) => { const db = n < 0.5 ? -24 + n * 48 : (n - 0.5) * 24; return (db + 24) / 36; } };
export function compileProfile(p: Profile): Preset {
    const ccs: Record<string, CcBinding> = {}, notes: Record<string, string> = {};
    for (const c of p.controls) {
        const i = c.input, curve = c.curve ? CURVES[c.curve] : undefined;
        if (i.type === 'pitchbend') { ccs[`${i.channel}:pb`] = { tgt: c.action, kind: 'pb14', curve }; continue; }
        if (i.type === 'note') { notes[`${i.channel}:${i.number}`] = c.action; continue; }
        const enc = i.encoding || 'abs7';
        if (enc === 'rel-signed') ccs[`${i.channel}:${i.number}`] = { tgt: c.action, kind: 'rel' };
        else if (enc === 'rel-center64') ccs[`${i.channel}:${i.number}`] = { tgt: c.action, kind: 'jog' };
        else if (enc === 'abs7') ccs[`${i.channel}:${i.number}`] = { tgt: c.action, kind: 'abs7', curve };
        else { ccs[`${i.channel}:${i.number}`] = { tgt: c.action, kind: 'msb', curve }; if (enc === 'abs14' && i.lsb !== undefined) ccs[`${i.channel}:${i.lsb}`] = { tgt: c.action, kind: 'lsb', curve }; }
    }
    return { id: p.id, name: p.name, match: new RegExp(p.match, 'i'), ccs, notes, source: p.source, status: p.status || 'user' };
}

const BAD = /^$/;
/** Validate a profile coming from a file. Returns an error text or null. Profiles only map messages to app actions; no code runs from them. */
export function validateProfile(x: unknown): string | null {
    const p = x as Profile; if (!p || typeof p !== 'object') return 'not a profile file';
    if (p.schema !== 1) return 'unknown schema version';
    if (typeof p.id !== 'string' || !/^[a-z0-9._-]{1,40}$/i.test(p.id)) return 'bad id';
    if (typeof p.name !== 'string' || p.name.length > 80) return 'bad name';
    if (typeof p.match !== 'string' || p.match.length > 60) return 'bad device match';
    if (p.status !== undefined && !['tested', 'spec', 'user'].includes(p.status)) return 'bad status';
    try { new RegExp(p.match, 'i'); } catch { return 'bad device match'; }
    if (!Array.isArray(p.controls) || p.controls.length > 600) return 'bad controls list';
    for (const c of p.controls) {
        if (!c || typeof c.action !== 'string' || !/^[A-Za-z0-9._]{1,40}$/.test(c.action)) return 'bad action name';
        const i = c.input; if (!i || !['note', 'cc', 'pitchbend'].includes(i.type)) return 'bad input type';
        if (!Number.isInteger(i.channel) || i.channel < 1 || i.channel > 16) return 'bad channel';
        if (!Number.isInteger(i.number) || i.number < 0 || i.number > 127) return 'bad number';
        if (i.lsb !== undefined && (!Number.isInteger(i.lsb) || i.lsb < 0 || i.lsb > 127)) return 'bad lsb';
        if (i.encoding !== undefined && !['abs7', 'abs14', 'rel-signed', 'rel-center64'].includes(i.encoding)) return 'bad encoding';
        if (c.curve !== undefined && c.curve !== 'eq') return 'bad curve';
    }
    void BAD; return null;
}
