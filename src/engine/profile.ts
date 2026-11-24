// Controller profile format (JSON) and its compiler. A profile lists controls: which MIDI message (type, channel, number, encoding) runs which app action.
// "outputs" is reserved for LED / hardware feedback (not used yet).
import type { Preset, CcBinding } from './presets';
export type Encoding = 'abs7' | 'abs14' | 'rel-signed' | 'rel-center64';
export interface ProfileControl { action: string; input: { type: 'note' | 'cc'; channel: number; number: number; lsb?: number; encoding?: Encoding }; curve?: 'eq' }
export interface Profile { schema: 1; id: string; name: string; vendor: string; match: string; source: string; notes: string; outputs: unknown[]; controls: ProfileControl[] }
const CURVES: Record<string, (n: number) => number> = { eq: (n) => { const db = n < 0.5 ? -24 + n * 48 : (n - 0.5) * 24; return (db + 24) / 36; } };
export function compileProfile(p: Profile): Preset {
    const ccs: Record<string, CcBinding> = {}, notes: Record<string, string> = {};
    for (const c of p.controls) {
        const i = c.input, curve = c.curve ? CURVES[c.curve] : undefined;
        if (i.type === 'note') { notes[`${i.channel}:${i.number}`] = c.action; continue; }
        const enc = i.encoding || 'abs7';
        if (enc === 'rel-signed') ccs[`${i.channel}:${i.number}`] = { tgt: c.action, kind: 'rel' };
        else if (enc === 'rel-center64') ccs[`${i.channel}:${i.number}`] = { tgt: c.action, kind: 'jog' };
        else { ccs[`${i.channel}:${i.number}`] = { tgt: c.action, kind: 'msb', curve }; if (enc === 'abs14' && i.lsb !== undefined) ccs[`${i.channel}:${i.lsb}`] = { tgt: c.action, kind: 'lsb', curve }; }
    }
    return { id: p.id, name: p.name, match: new RegExp(p.match, 'i'), ccs, notes, source: p.source };
}
