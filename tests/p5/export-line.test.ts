import { describe, it, expect } from 'vitest';
import { exportLine } from '../../src/engine/arranger';

// The set readout on the timeline and the line the export prints have to name the same length for the same set.
describe('the set export line', () => {
    it('reports the set length, not the padded file length', () => {
        // 175.65 s of set rendered into a 176.45 s file: padStart 0.05 + padEnd 0.75 in renderSetWav
        expect(exportLine(175.65, 176.45, 2)).toBe('Set exported (2:55 of set, 2 tracks, WAV 24-bit 48 kHz, plus 0.80 s of tail for effects).');
    });
    it('says nothing about a tail when there is none', () => {
        expect(exportLine(175.65, 175.65, 2)).toBe('Set exported (2:55 of set, 2 tracks, WAV 24-bit 48 kHz).');
    });
    it('floors the clock the same way the timeline does', () => {
        expect(exportLine(119.9, 120.7, 3)).toBe('Set exported (1:59 of set, 3 tracks, WAV 24-bit 48 kHz, plus 0.80 s of tail for effects).');
    });
});
