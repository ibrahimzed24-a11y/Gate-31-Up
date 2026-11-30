import { handleAnalysis } from './analyzecore';
self.onmessage = (e: MessageEvent<{ id: number; chs: Float32Array[]; sr: number; dur: number }>) => {
    const r = handleAnalysis(e.data); const bands = (r as { bands?: { low: Float32Array; mid: Float32Array; high: Float32Array } }).bands;
    (self as unknown as Worker).postMessage(r, bands ? [bands.low.buffer, bands.mid.buffer, bands.high.buffer] : []);
};
