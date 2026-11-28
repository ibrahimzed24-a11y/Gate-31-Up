import { describe, expect, it } from 'vitest';
import { autoDjOnManualTransport, autoDjRate, camelotCompatible, pickNext, transitionSeconds, AutoDjTrack } from '../src/engine/autodj';

const T = (idx: number, camelot: string, bpm: number, bpmConf = 1): AutoDjTrack => ({ idx, name: 't' + idx, camelot, bpm, bpmConf });

describe('camelotCompatible', () => {
    it('accepts same key, relative mode and neighbours', () => {
        expect(camelotCompatible('8A', '8A')).toBe(true);
        expect(camelotCompatible('8A', '8B')).toBe(true); // relative major
        expect(camelotCompatible('8A', '7A')).toBe(true);
        expect(camelotCompatible('8A', '9A')).toBe(true);
    });
    it('wraps around the wheel', () => {
        expect(camelotCompatible('12A', '1A')).toBe(true);
        expect(camelotCompatible('1B', '12B')).toBe(true);
    });
    it('rejects distant keys and mode mismatch on neighbours', () => {
        expect(camelotCompatible('8A', '10A')).toBe(false);
        expect(camelotCompatible('8A', '7B')).toBe(false);
        expect(camelotCompatible('8A', '3B')).toBe(false);
    });
});

describe('pickNext', () => {
    it('prefers a harmonic match over a smaller tempo change', () => {
        const tracks = [T(0, '8A', 124), T(1, '8B', 126), T(2, '3B', 125)];
        // from 8A at 124: 8B is harmonic (+1.6% tempo), 3B is not (+0.8%)
        expect(pickNext(tracks, 0, 124)!.idx).toBe(1);
    });
    it('rejects tracks needing more than 10% tempo change', () => {
        const tracks = [T(0, '8A', 124), T(1, '8B', 140), T(2, '3B', 100)];
        expect(pickNext(tracks, 0, 124)).toBeNull();
    });
    it('rejects low-confidence BPM and the current track', () => {
        const tracks = [T(0, '8A', 124), T(1, '8B', 124, 0.1)];
        expect(pickNext(tracks, 0, 124)).toBeNull();
    });
    it('falls back to a non-harmonic track when it is the only tempo fit', () => {
        const tracks = [T(0, '8A', 124), T(1, '3B', 125)];
        expect(pickNext(tracks, 0, 124)!.idx).toBe(1);
    });
});

describe('autoDjRate / transitionSeconds', () => {
    it('computes the matching rate', () => {
        expect(autoDjRate(130, 124)).toBeCloseTo(124 / 130, 6);
    });
    it('computes transition wall time', () => {
        expect(transitionSeconds(16, 0.5, 1.25)).toBeCloseTo(6.4, 6); // 16 beats at 120bpm played at 1.25x
    });
});

describe('autoDjOnManualTransport', () => {
    it('stays armed when the DJ presses play/pause and no fade is running', () => {
        const r = autoDjOnManualTransport(true);
        expect(r.autoDjOn).toBe(true); expect(r.cancelFade).toBe(false); expect(r.announce).toBeNull();
    });
    it('cancels only a running fade and stays on', () => {
        const r = autoDjOnManualTransport(true, true);
        expect(r.autoDjOn).toBe(true); expect(r.cancelFade).toBe(true); expect(r.announce).toBeTruthy();
    });
    it('is a no-op when auto-DJ was off', () => {
        const r = autoDjOnManualTransport(false, true);
        expect(r.autoDjOn).toBe(false); expect(r.cancelFade).toBe(false); expect(r.announce).toBeNull();
    });
});
