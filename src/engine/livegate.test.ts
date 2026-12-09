import { describe, it, expect, vi } from 'vitest';
import { plannerGate, armThroughGate, KEY_VETO_DISTANCE } from './livegate';
import type { AnalysisObject } from './core/analysisobject';

const A = {} as AnalysisObject, B = {} as AnalysisObject;
const withKey = (camelot: string): AnalysisObject => ({ key: { value: { key: camelot, camelot }, confidence: 0.9 } } as unknown as AnalysisObject);
const x = new Float32Array(8);

describe('plannerGate', () => {
    it('passes the planner refusal through verbatim', () => {
        const reason = 'best of 4 window pairs and 6 leaving orders still dips 5.2 dB in the rendered output (limit 3 dB)';
        const g = plannerGate(A, B, x, x, () => ({ ok: false, reason }));
        expect(g).toEqual({ ok: false, reason });
    });

    it('allows a pair the planner accepts', () => {
        expect(plannerGate(A, B, x, x, () => ({ ok: true }))).toEqual({ ok: true });
    });

    it('refuses when analysis is missing, in its own words', () => {
        const g = plannerGate(null, B, x, x, () => ({ ok: true }));
        expect(g.ok).toBe(false);
        if (!g.ok) expect(g.reason).toMatch(/needs both tracks analysed/);
    });

    it('refuses when the audio is missing', () => {
        const g = plannerGate(A, B, null, x, () => ({ ok: true }));
        expect(g.ok).toBe(false);
        if (!g.ok) expect(g.reason).toMatch(/needs the audio of both tracks/);
    });

    it('refuses, loudly, when the planner refuses without a reason', () => {
        const g = plannerGate(A, B, x, x, () => ({ ok: false }));
        expect(g.ok).toBe(false);
        if (!g.ok) expect(g.reason).toMatch(/refused this pair without saying why/);
    });
});

describe('armThroughGate', () => {
    it('does not arm a refused pair', () => {
        const arm = vi.fn(() => '');
        const msg = armThroughGate(() => ({ ok: false, reason: 'track B lacks: low' }), arm);
        expect(arm).not.toHaveBeenCalled();
        expect(msg).toBe('track B lacks: low');
    });

    it('arms an accepted pair and returns the runner message', () => {
        const arm = vi.fn(() => '');
        expect(armThroughGate(() => ({ ok: true }), arm)).toBe('');
        expect(arm).toHaveBeenCalledTimes(1);
    });

    it('reports the runner error instead of arming silently', () => {
        const arm = vi.fn(() => 'Deck A must be playing: it is the track you mix out of.');
        expect(armThroughGate(() => ({ ok: true }), arm)).toMatch(/must be playing/);
    });
});

describe('harmonic protection on the live path', () => {
    it('refuses a tritone pair and names both keys in plain words', () => {
        const g = plannerGate(withKey('8A'), withKey('2A'), x, x, () => ({ ok: true }));
        expect(g.ok).toBe(false);
        if (!g.ok) { expect(g.reason).toMatch(/8A/); expect(g.reason).toMatch(/2A/); expect(g.reason).toMatch(/tritone/); }
    });
    it('allows the relationships a DJ actually mixes: same key, a fifth, the relative major or minor', () => {
        for (const [a, b] of [['8A', '8A'], ['8A', '9A'], ['8A', '7A'], ['8A', '8B']] as const) expect(plannerGate(withKey(a), withKey(b), x, x, () => ({ ok: true })).ok).toBe(true);
    });
    it('refuses at the documented distance and not one step earlier', () => {
        expect(plannerGate(withKey('8A'), withKey('10A'), x, x, () => ({ ok: true })).ok).toBe(true);   // distance 2
        expect(plannerGate(withKey('8A'), withKey('11A'), x, x, () => ({ ok: true })).ok).toBe(false);  // distance 3
        expect(KEY_VETO_DISTANCE).toBe(3);
    });
    it('does not veto when either key is unknown: it cannot judge what it did not measure', () => {
        expect(plannerGate(withKey('8A'), A, x, x, () => ({ ok: true })).ok).toBe(true);
    });
});
