import { describe, it, expect } from 'vitest';
import { render, meta } from './fixture';
import { structureLine } from '../../src/engine/structureview';
import type { TrackMeta } from '../../src/engine/engine';

describe('deck header structure line (SYNTHETIC audio)', () => {
    it('names each section once, at the bar it starts on', () => {
        const m = meta(render(128).x);
        const line = structureLine(m);
        console.log(`[SYNTHETIC audio] header line: ${line}`);
        expect(line).toBe('intro 0 · build 8 · drop 16 · breakdown 32 · drop 40 · outro 56');
    });
    it('says nothing at all when there is no structure to show', () => {
        expect(structureLine(null)).toBe('');
        expect(structureLine({ id: 'x', name: 'x', duration: 100, bpm: 0, firstBeat: 0, bpmConf: 0, hi: new Float32Array(0) } as unknown as TrackMeta)).toBe('');
    });
});
