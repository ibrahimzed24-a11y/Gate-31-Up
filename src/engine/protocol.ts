// Level 1: MIDI protocol layer. Turns raw bytes into typed messages. Nothing here knows about the DJ app.
export type MsgKind = 'noteon' | 'noteoff' | 'cc' | 'pitchbend' | 'program' | 'polyat' | 'chanat' | 'sysex' | 'realtime' | 'other';
export interface MidiMsg { kind: MsgKind; ch: number; d1: number; d2: number; raw: number[]; value14?: number }
export function parseMidi(raw: number[]): MidiMsg | null {
    if (!raw || !raw.length) return null;
    const st = raw[0], d1 = raw[1] ?? 0, d2 = raw[2] ?? 0;
    if (st < 0x80) return null; // running status is resolved by the browser; ignore stray data bytes
    if (st === 0xf0) return { kind: 'sysex', ch: 0, d1: 0, d2: 0, raw }; // passed through and logged, not interpreted
    if (st >= 0xf8) return { kind: 'realtime', ch: 0, d1: 0, d2: 0, raw }; // clock, start, stop, active sensing
    if (st >= 0xf0) return { kind: 'other', ch: 0, d1, d2, raw };
    const ch = (st & 0x0f) + 1;
    switch (st & 0xf0) {
        case 0x80: return { kind: 'noteoff', ch, d1, d2: 0, raw };
        case 0x90: return { kind: d2 === 0 ? 'noteoff' : 'noteon', ch, d1, d2, raw };
        case 0xa0: return { kind: 'polyat', ch, d1, d2, raw };
        case 0xb0: return { kind: 'cc', ch, d1, d2, raw };
        case 0xc0: return { kind: 'program', ch, d1, d2: 0, raw };
        case 0xd0: return { kind: 'chanat', ch, d1, d2: 0, raw };
        case 0xe0: return { kind: 'pitchbend', ch, d1, d2, raw, value14: (d2 << 7) | d1 }; // d1 = LSB, d2 = MSB
    }
    return { kind: 'other', ch, d1, d2, raw };
}
export function describe(m: MidiMsg, dev: string): string {
    const hex = (a: number[]) => a.slice(0, 12).map((x) => x.toString(16).padStart(2, '0')).join(' ') + (a.length > 12 ? ' ...' : '');
    switch (m.kind) {
        case 'noteon': case 'noteoff': return `${dev} ch${m.ch} ${m.kind} ${m.d1} vel ${m.d2}`;
        case 'cc': return `${dev} ch${m.ch} cc ${m.d1} = ${m.d2}`;
        case 'pitchbend': return `${dev} ch${m.ch} pitchbend ${m.value14}`;
        case 'sysex': return `${dev} sysex ${m.raw.length} bytes: ${hex(m.raw)}`;
        default: return `${dev} ch${m.ch} ${m.kind} ${m.d1} ${m.d2}`;
    }
}
