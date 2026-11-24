// Built-in controller presets. Message numbers come from the maker's published MIDI message list.
// DDJ-REV1: https://downloads.support.alphatheta.com/software_info/dj-controllers/DDJ-REV1/DDJ-REV1_MIDI_Message_List_E1.pdf
export type CcBinding = { tgt: string; kind: 'msb' | 'lsb' | 'rel' | 'jog'; curve?: (n: number) => number };
export type Preset = { id: string; name: string; match: RegExp; ccs: Record<string, CcBinding>; notes: Record<string, string>; source: string };

// EQ knobs: centre of the hardware knob = 0 dB (app range is -24..+12 dB)
const eq = (n: number) => { const db = n < 0.5 ? -24 + n * 48 : (n - 0.5) * 24; return (db + 24) / 36; };

function rev1(): Preset {
    const ccs: Record<string, CcBinding> = {}, notes: Record<string, string> = {};
    const pair = (ch: number, msb: number, tgt: string, curve?: (n: number) => number) => { ccs[`${ch}:${msb}`] = { tgt, kind: 'msb', curve }; ccs[`${ch}:${msb + 32}`] = { tgt, kind: 'lsb', curve }; };
    (['A', 'B'] as const).forEach((D, i) => {
        const n = i + 1; // deck 1/2 = MIDI channel 1/2 (decks 3/4 are not used by this app)
        pair(n, 4, D + '.trim'); pair(n, 19, D + '.vol'); pair(n, 7, D + '.eq.high', eq); pair(n, 11, D + '.eq.mid', eq); pair(n, 15, D + '.eq.low', eq); pair(n, 0, D + '.tempo');
        pair(7, 22 + n, D + '.filter'); // filter knobs are on channel 7, CC 23/24 (+32 LSB)
        // jog: platter vinyl-on CC34, vinyl-off CC35, side wheel CC33 (values 64 +/- ticks); touch = note 54 (platter)
        ccs[`${n}:34`] = { tgt: D + '.jog', kind: 'jog' }; ccs[`${n}:35`] = { tgt: D + '.jog', kind: 'jog' }; ccs[`${n}:33`] = { tgt: D + '.jogw', kind: 'jog' };
        ccs[`${n}:31`] = { tgt: D + '.jogs', kind: 'jog' }; ccs[`${n}:38`] = { tgt: D + '.jogw', kind: 'jog' };
        notes[`${n}:54`] = D + '.touch'; notes[`${n}:103`] = D + '.touch';
        notes[`${n}:11`] = D + '.play'; notes[`${n}:12`] = D + '.cue'; notes[`${n}:88`] = D + '.sync';
        notes[`${n}:20`] = D + '.loop4'; notes[`${n}:18`] = D + '.loophalf'; notes[`${n}:19`] = D + '.loopdouble';
        const padCh = i === 0 ? 8 : 10; // performance pads in HOT CUE mode: notes 0..7 on channel 8 / 10 (+SHIFT on 9 / 11)
        for (let k = 0; k < 4; k++) { notes[`${padCh}:${k}`] = `${D}.hot${k}`; notes[`${padCh + 1}:${k}`] = `${D}.hotclr${k}`; }
    });
    pair(7, 31, 'xfade'); pair(7, 8, 'master');
    ccs['7:64'] = { tgt: 'browse', kind: 'rel' }; // rotary selector, relative: 1..30 clockwise, 127..98 counter-clockwise
    notes['7:70'] = 'load.A'; notes['7:71'] = 'load.B'; // LOAD buttons (left / right)
    return { id: 'ddj-rev1', name: 'Pioneer DDJ-REV1', match: /DDJ-?\s?REV\s?1/i, ccs, notes, source: 'AlphaTheta official MIDI message list for the DDJ-REV1' };
}
export const PRESETS: Preset[] = [rev1()];
