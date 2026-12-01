// Type-only shim for the bundled UI build. The real analysisobject.ts lives in the analyzer repo (not edited here); fields mirror what planMix64 reads.
export interface Part<T> { value: T | null; confidence: number | null; reason?: string }
export interface AnalysisObject {
    version: string; trackId: string; name: string; durationSec: number; sampleRate: number;
    tempo: Part<{ bpm: number; variable: boolean }>;
    beatgrid: Part<{ beatsSamples: number[]; downbeatSamples: number[]; beatsPerBar: number; driftMs: number | null }>;
    mixRegions: Part<{ drumSpansSec: { from: number; to: number }[] }>;
    [k: string]: any;
}
