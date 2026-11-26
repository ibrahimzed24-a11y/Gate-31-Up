import { describe, expect, it } from 'vitest';
import { compileProfile, validateProfile, STATUS_LABEL, type Profile } from '../src/engine/profile';
import rev1 from '../src/engine/profiles/ddj-rev1.json';
import flx4 from '../src/engine/profiles/ddj-flx4.json';
import ddj200 from '../src/engine/profiles/ddj-200.json';

const profiles = { 'ddj-rev1': rev1, 'ddj-flx4': flx4, 'ddj-200': ddj200 } as unknown as Record<string, Profile>;

describe('built-in controller profiles', () => {
    it('all validate against the profile schema', () => {
        for (const [id, p] of Object.entries(profiles)) expect(validateProfile(p), id).toBeNull();
    });
    it('every spec-based profile is honestly labeled and cites the official MIDI list', () => {
        for (const [id, p] of Object.entries(profiles)) {
            expect(p.status, id).toBe('spec');
            expect(STATUS_LABEL[p.status!]).toMatch(/untested/i);
            expect(p.source, id).toMatch(/^https:\/\/downloads\.support\.alphatheta\.com\//);
        }
    });
    it('match regexes hit the real USB device names', () => {
        const p = (id: string) => compileProfile(profiles[id]);
        expect(p('ddj-rev1').match.test('Pioneer DDJ-REV1')).toBe(true);
        expect(p('ddj-rev1').match.test('DDJ-REV1')).toBe(true);
        expect(p('ddj-flx4').match.test('Pioneer DJ DDJ-FLX4')).toBe(true);
        expect(p('ddj-flx4').match.test('DDJ-FLX4')).toBe(true);
        expect(p('ddj-200').match.test('DDJ-200')).toBe(true);
        // and do not cross-match
        expect(p('ddj-flx4').match.test('DDJ-REV1')).toBe(false);
        expect(p('ddj-200').match.test('DDJ-FLX4')).toBe(false);
    });
    it('FLX4: play/cue/sync/jog/loop/pads come from the official numbers', () => {
        const pr = compileProfile(flx4 as unknown as Profile);
        expect(pr.notes['1:11']).toBe('A.play');   // PLAY/PAUSE deck 1
        expect(pr.notes['2:12']).toBe('B.cue');    // CUE deck 2
        expect(pr.notes['1:88']).toBe('A.sync');   // BEAT SYNC deck 1
        expect(pr.notes['1:77']).toBe('A.loop4');  // 4 BEAT / EXIT
        expect(pr.notes['8:0']).toBe('A.hot0');    // pad 1 deck 1
        expect(pr.notes['11:3']).toBe('B.hotclr3');// shift pad 4 deck 2
        expect(pr.notes['7:70']).toBe('load.A');   // LOAD deck 1
        expect(pr.ccs['1:34'].kind).toBe('jog');   // jog vinyl
        expect(pr.ccs['1:0'].kind).toBe('msb');    // tempo MSB
        expect(pr.ccs['1:32'].kind).toBe('lsb');   // tempo LSB
        expect(pr.ccs['7:31'].kind).toBe('msb');   // crossfader
        expect(pr.ccs['7:64'].kind).toBe('rel');   // browse encoder
        expect(pr.ccs['7:23'].tgt).toBe('A.filter');
    });
    it('DDJ-200: no trim/master/browse on the unit, pads and filter mapped', () => {
        const p = ddj200 as unknown as Profile;
        const acts = p.controls.map((c) => c.action);
        expect(acts).not.toContain('master');
        expect(acts).not.toContain('browse');
        expect(acts).not.toContain('A.trim');
        expect(acts).toContain('A.filter');
        expect(acts).toContain('B.hot3');
        const pr = compileProfile(p);
        expect(pr.notes['1:11']).toBe('A.play');
        expect(pr.ccs['1:19'].kind).toBe('msb'); // channel fader
        expect(pr.ccs['7:31'].kind).toBe('msb'); // crossfader
    });
    it('rejects a bad status value', () => {
        const bad = { ...(rev1 as object), status: 'verified' } as unknown as Profile;
        expect(validateProfile(bad)).toMatch(/status/);
    });
});
