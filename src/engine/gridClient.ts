import type { BeatGrid } from './beatgrid';
let w: Worker | null = null, seq = 0; const pend = new Map<number, (g: BeatGrid | null) => void>();
export function gridAsync(mono: Float32Array, sr: number): Promise<BeatGrid | null> {
    return new Promise((res) => {
        try {
            if (!w) { w = new Worker(new URL('./grid.worker.ts', import.meta.url)); w.onmessage = (e) => { const f = pend.get(e.data.id); pend.delete(e.data.id); f?.(e.data.grid || null); }; w.onerror = () => { pend.forEach((f) => f(null)); pend.clear(); }; }
            const id = ++seq; pend.set(id, res); const copy = new Float32Array(mono); w.postMessage({ id, mono: copy, sr }, [copy.buffer]);
        } catch { res(null); }
    });
}
