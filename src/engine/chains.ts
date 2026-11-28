import { newPlugin, PLUGIN_DEFS, type PluginInstance, type PluginId } from './plugins';
import type { TransitionSpec } from './studio';
import { shapeFor } from './seamless';
import { familyOf, type Family } from './genre';
// Transition Designer chains (guide 9.3): a saved sequence of effects with their own start and length, in bars from the start of the transition.
// Built-in chains are templates. Applying one writes ordinary plugin blocks into the transition; the DJ can move, resize, switch off or delete every block afterwards.
export interface ChainStep { plugin: PluginId; startBar: number; bars: number; amount?: number; main?: number; mode?: 'lp' | 'hp'; target?: 'A' | 'B'; note: string }
export interface Chain { id: string; name: string; bars: number; steps: ChainStep[]; /** genre families this chain suits (a first draft, never heard) */ genres: Family[] }
export const CHAINS: Chain[] = [
    { id: 'progressive-16', name: 'Progressive 16-bar', bars: 16, steps: [
        // bars 1-4: Intro mix. B comes in on its mids and highs while A keeps the low end. The crossfade curves do this, no block needed.
        { plugin: 'filterSweep', startBar: 4, bars: 4, mode: 'hp', amount: 80, main: 60, note: 'Bars 5-8: high-pass sweep on A' },
        { plugin: 'bassSwap', startBar: 8, bars: 2, main: 0, note: 'Bars 9-10: bass swap on the downbeat' },
        { plugin: 'echoOut', startBar: 10, bars: 4, amount: 55, main: 50, note: 'Bars 11-14: echo tail on A' },
        { plugin: 'reverbWash', startBar: 12, bars: 3, amount: 45, main: 60, note: 'Bars 11-14: reverb tail on A' },
    ], genres: ['house', 'techno', 'trance'] },
    { id: 'quick-swap-8', name: 'Quick bass swap 8-bar', bars: 8, steps: [
        { plugin: 'filterSweep', startBar: 0, bars: 3, mode: 'hp', amount: 70, main: 50, note: 'High-pass sweep before the swap' },
        { plugin: 'bassSwap', startBar: 3, bars: 1, main: 0, note: 'Bass swap on the downbeat' },
    ], genres: ['drum and bass', 'dubstep'] },
    { id: 'echo-exit-8', name: 'Echo exit 8-bar', bars: 8, steps: [
        { plugin: 'bassSwap', startBar: 2, bars: 1, main: 0, note: 'Bass swap' },
        { plugin: 'echoOut', startBar: 6, bars: 2, amount: 60, main: 50, note: 'Echo out on the last bars' },
    ], genres: ['hip-hop', 'pop'] },
];
/** plugin blocks of a chain, in beats from the transition start (4/4), clipped to the transition length */
export function chainPlugins(c: Chain, lengthBeats: number): PluginInstance[] {
    const out: PluginInstance[] = [];
    for (const st of c.steps) {
        const start = st.startBar * 4, len = Math.min(st.bars * 4, lengthBeats - start); if (len < 1) continue;
        const p = newPlugin(st.plugin, start, len); if (st.amount !== undefined) p.amount = st.amount; if (st.main !== undefined) p.main = st.main; if (st.mode) p.mode = st.mode; if (st.target) p.target = st.target;
        out.push(p);
    }
    return out;
}
/** the beat where the chain's Bass Swap block hands the low end over (the block's start plus its swap point), or null when the chain has none */
export function chainSwapBeat(c: Chain): number | null {
    const st = c.steps.find((x) => x.plugin === 'bassSwap'); return st ? st.startBar * 4 + Math.round(st.bars * 4 * (st.main ?? 50) / 100) : null;
}
/** write a chain into a transition: its length, its plugin blocks, and curves whose crossfade is exactly half way at the chain's bass swap, with the engine's bar-line low-band hand-off on the same beat */
export function applyChain(spec: TransitionSpec, c: Chain): TransitionSpec {
    const lengthBeats = c.bars * 4, swap = chainSwapBeat(c);
    const sh = shapeFor('main-main', lengthBeats, swap ?? undefined);
    // the old effect slots that do the same job as a block in this chain are switched off, so nothing sounds twice
    const plugins = chainPlugins(c, lengthBeats), dup = new Set(plugins.map((p) => PLUGIN_DEFS[p.plugin].legacyFx).filter(Boolean));
    return { ...spec, fx: spec.fx.map((f) => (dup.has(f.type as 'filter' | 'delay' | 'reverb') ? { ...f, on: false } : f)), lengthBeats, plugins, curves: sh.curves, bassSwapBeat: swap === null ? undefined : sh.bassSwapBeat };
}

/**
 * Which ready-made chain fits the two tracks. A first draft: the outgoing track's genre family picks the chain it suits;
 * when the two genres differ, the clean echo exit is suggested instead. Returns null when the genre is unknown.
 * It only suggests: the DJ can always pick another chain.
 */
export function suggestChain(outGenre?: string, inGenre?: string): string | null {
    const fo = familyOf(outGenre), fi = familyOf(inGenre);
    if (!fo) return null;
    if (fi && fi !== fo) return 'echo-exit-8';
    return (CHAINS.find((c) => c.genres.includes(fo)) ?? null)?.id ?? null;
}

const AUTO_KEY = 'gate31.autoChain';
/** Auto ready-made: on unless the DJ turned it off. Only new transitions get a suggested chain; saved ones are never touched. */
export function autoChainOn(): boolean { try { return localStorage.getItem(AUTO_KEY) !== '0'; } catch { return true; } }
export function setAutoChain(on: boolean) { try { localStorage.setItem(AUTO_KEY, on ? '1' : '0'); } catch { /* blocked */ } }
