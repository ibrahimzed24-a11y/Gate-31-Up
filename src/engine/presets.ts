// Built-in controller presets. Message numbers come from the maker's published MIDI message list.
// DDJ-REV1: https://downloads.support.alphatheta.com/software_info/dj-controllers/DDJ-REV1/DDJ-REV1_MIDI_Message_List_E1.pdf
export type CcBinding = { tgt: string; kind: 'msb' | 'lsb' | 'abs7' | 'pb14' | 'rel' | 'jog'; curve?: (n: number) => number };
export type Preset = { id: string; name: string; match: RegExp; ccs: Record<string, CcBinding>; notes: Record<string, string>; source: string; status?: 'tested' | 'spec' | 'user' };

// EQ knobs: centre of the hardware knob = 0 dB (app range is -24..+12 dB)
const eq = (n: number) => { const db = n < 0.5 ? -24 + n * 48 : (n - 0.5) * 24; return (db + 24) / 36; };

import rev1Json from './profiles/ddj-rev1.json';
import flx4Json from './profiles/ddj-flx4.json';
import ddj200Json from './profiles/ddj-200.json';
import { compileProfile, type Profile } from './profile';
export const PROFILES: Profile[] = [rev1Json as unknown as Profile, flx4Json as unknown as Profile, ddj200Json as unknown as Profile];
export const PRESETS: Preset[] = PROFILES.map(compileProfile);
