import { analyseBeatgrid } from './beatgrid';
self.onmessage = (e: MessageEvent<{ id: number; mono: Float32Array; sr: number }>) => {
    try { (self as unknown as Worker).postMessage({ id: e.data.id, grid: analyseBeatgrid(e.data.mono, e.data.sr) }); } catch (err) { (self as unknown as Worker).postMessage({ id: e.data.id, error: String(err) }); }
};
