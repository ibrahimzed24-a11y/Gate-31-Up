'use client';
import React, { useEffect, useRef, useState } from 'react';

/**
 * GENERATE — instrumental club tracks from Gate 31's own engine.
 * The engine is a small local service (see /generator) that runs ACE-Step 1.5
 * (MIT license, commercial use allowed) fully on this device: no cloud, no
 * subscription, no account. The model weights come from Gate 31's own release
 * and download once, inside this tab, on first run. The finished master lands
 * in the library like any imported track.
 */

const ENGINE_URL = 'http://127.0.0.1:8787';

interface StylePreset { id: string; label: string; bpm: number; key: string; caption: string; }
const STYLES: StylePreset[] = [
    { id: 'deep-house', label: 'Deep House', bpm: 124, key: 'A minor', caption: 'instrumental deep house club track, groovy rolling bassline, punchy four-on-the-floor kick, crisp open hats, warm analog pads, subtle fx sweeps, clean club mixdown' },
    { id: 'tech-house', label: 'Tech House', bpm: 126, key: 'G minor', caption: 'instrumental tech house, chunky percussive groove, tight punchy kick, rubbery bassline, crisp shakers and hats, minimal synth stabs, festival energy' },
    { id: 'melodic', label: 'Melodic', bpm: 122, key: 'F minor', caption: 'instrumental melodic house and techno, emotional arpeggiated synth, deep warm bass, atmospheric pads, slow tension build, wide stereo, cinematic club track' },
    { id: 'techno', label: 'Techno', bpm: 130, key: 'F minor', caption: 'instrumental driving peak-time techno, hypnotic synth arpeggio, rumbling hard kick, dark warehouse atmosphere, industrial percussion, long tension build' },
    { id: 'trance', label: 'Trance', bpm: 138, key: 'F# minor', caption: 'instrumental uplifting trance, euphoric supersaw lead melody, lush emotional breakdown pads, epic snare-roll build-up, driving offbeat bassline, festival anthem' },
    { id: 'dnb', label: 'Drum & Bass', bpm: 174, key: 'D minor', caption: 'instrumental liquid drum and bass, fast rolling breakbeat, deep warm sub bass, smooth atmospheric pads, crisp snare, energetic but clean' },
    { id: 'progressive', label: 'Progressive', bpm: 126, key: 'E minor', caption: 'instrumental progressive house, hypnotic evolving layers, deep driving bassline, long gradual build, airy pads, peak-time club journey' },
    { id: 'afro', label: 'Afro House', bpm: 122, key: 'C minor', caption: 'instrumental afro house, organic percussion groove, congas and shakers, deep warm bass, tribal drums, soulful marimba melody, sunset club vibe' },
];

const KEYS = ['A minor', 'A# minor', 'B minor', 'C minor', 'C# minor', 'D minor', 'D# minor', 'E minor', 'F minor', 'F# minor', 'G minor', 'G# minor', 'A major', 'B major', 'C major', 'D major', 'E major', 'F major', 'G major'];

type WeightsState = { state: 'missing' | 'downloading' | 'verifying' | 'extracting' | 'ready' | 'error'; progress: number; detail: string; error: string };
type EngineInfo = { ok: boolean; device?: string; model?: string; busy?: boolean; weights?: WeightsState };
type GenResult = { url: string; file: File; name: string; qc: string };

export function GenerateView({ setStatus, onAddToLibrary }: { setStatus: (s: string) => void; onAddToLibrary: (f: File) => void }) {
    const [eng, setEng] = useState<EngineInfo>({ ok: false });
    const [preset, setPreset] = useState<string>('deep-house');
    const [caption, setCaption] = useState(STYLES[0].caption);
    const [bpm, setBpm] = useState(124);
    const [key, setKey] = useState('A minor');
    const [seconds, setSeconds] = useState(120);
    const [quality, setQuality] = useState<'draft' | 'hifi'>('draft');
    const [busy, setBusy] = useState(false);
    const [elapsed, setElapsed] = useState(0);
    const [result, setResult] = useState<GenResult | null>(null);
    const timer = useRef<number>(0);

    const downloading = !!eng.ok && !!eng.weights && eng.weights.state !== 'ready' && eng.weights.state !== 'error';
    const dlFailed = !!eng.ok && eng.weights?.state === 'error';
    const ready = !!eng.ok && eng.weights?.state === 'ready';

    const check = async () => {
        try {
            const r = await fetch(`${ENGINE_URL}/health`, { signal: AbortSignal.timeout(2500) });
            if (!r.ok) throw new Error();
            setEng(await r.json());
        } catch { setEng({ ok: false }); }
    };
    useEffect(() => {
        void check();
        const id = window.setInterval(() => { void check(); }, downloading ? 2000 : 15000);
        return () => window.clearInterval(id);
    }, [downloading]);

    const retryDownload = async () => {
        try { await fetch(`${ENGINE_URL}/weights/retry`, { method: 'POST' }); } catch { /* shown by next health poll */ }
        void check();
    };

    const pickPreset = (id: string) => {
        const p = STYLES.find((s) => s.id === id); if (!p) return;
        setPreset(id); setCaption(p.caption); setBpm(p.bpm); setKey(p.key);
    };

    const generate = async () => {
        setBusy(true); setResult(null); setElapsed(0);
        const t0 = Date.now(); timer.current = window.setInterval(() => setElapsed(Math.floor((Date.now() - t0) / 1000)), 1000);
        try {
            const r = await fetch(`${ENGINE_URL}/generate`, {
                method: 'POST', headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ prompt: caption, bpm, key_scale: key, audio_duration: seconds, quality }),
            });
            if (r.status === 425) { setStatus('The model is still downloading - it starts generating as soon as the download finishes.'); return; }
            if (!r.ok) throw new Error(await r.text().catch(() => `engine error ${r.status}`));
            const blob = await r.blob();
            const name = r.headers.get('X-Track-Name') || `generated-${bpm}bpm`;
            const qc = r.headers.get('X-QC') || '';
            const file = new File([blob], `${name}.wav`, { type: 'audio/wav' });
            setResult({ url: URL.createObjectURL(blob), file, name, qc });
            setStatus(`Generated "${name}" - add it to your library below.`);
        } catch (e) {
            setStatus(`Generation failed: ${e instanceof Error ? e.message : 'engine not reachable'}.`);
        } finally { window.clearInterval(timer.current); setBusy(false); }
    };

    return <section className="g-panel" style={{ maxWidth: 640, margin: '0 auto' }}>
        <span className="g-ptitle">Generate</span>
        <p className="g-hint">Your own instrumental tracks, made on this device by Gate 31's engine. No cloud, no subscription, yours to keep and sell. Pick a style, set the tempo and key, generate, then add the master to your library.</p>

        {!eng.ok && <div className="g-warn" style={{ marginBottom: 12 }}>
            Engine not running on this device. In the Gate 31 desktop app it starts by itself with the app. Running the web version? Start the engine once:
            <code style={{ display: 'block', marginTop: 6, direction: 'ltr' }}>cd generator &amp;&amp; ./start.sh</code>
            It downloads the model once (from Gate 31's own release, about 11 GB), then works offline forever.
        </div>}

        {downloading && eng.weights && <div style={{ marginBottom: 12 }}>
            <span className="g-klabel">FIRST RUN - DOWNLOADING THE MODEL · {Math.round((eng.weights.progress || 0) * 100)}%</span>
            <div style={{ height: 8, background: 'var(--line, #ddd)', borderRadius: 4, overflow: 'hidden', margin: '6px 0' }}>
                <div style={{ height: '100%', width: `${Math.round((eng.weights.progress || 0) * 100)}%`, background: 'currentColor', transition: 'width 1s linear' }} />
            </div>
            <p className="g-hint" style={{ margin: 0 }}>{eng.weights.detail || 'working'} · about 11 GB, one time only, from Gate 31's own release. It resumes by itself if the connection drops.</p>
        </div>}

        {dlFailed && eng.weights && <div className="g-warn" style={{ marginBottom: 12 }}>
            The model download failed: {eng.weights.error}
            <button type="button" className="g-btn tiny" style={{ marginLeft: 8 }} onClick={() => void retryDownload()}>RETRY</button>
        </div>}

        {ready && <p className="g-hint" style={{ marginTop: 0 }}>Engine: ready ({eng.device || 'device'}{eng.model ? `, ${eng.model}` : ''}{eng.busy ? ', busy' : ''})</p>}

        <span className="g-klabel">STYLE</span>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, margin: '6px 0 12px' }}>
            {STYLES.map((s) => <button key={s.id} type="button" className={'g-btn tiny' + (preset === s.id ? ' on' : '')} onClick={() => pickPreset(s.id)}>{s.label}</button>)}
        </div>

        <span className="g-klabel">DESCRIBE THE TRACK (OPTIONAL)</span>
        <textarea className="g-in" rows={3} value={caption} aria-label="Track description" style={{ width: '100%', margin: '6px 0 12px', resize: 'vertical' }} onChange={(e) => { setCaption(e.target.value); setPreset(''); }} />

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(130px, 1fr))', gap: 12, marginBottom: 12 }}>
            <label className="g-kcol"><span className="g-klabel">BPM</span>
                <input type="number" className="g-in" min={60} max={200} value={bpm} aria-label="Tempo in BPM" onChange={(e) => setBpm(Math.max(60, Math.min(200, parseInt(e.target.value, 10) || 120)))} /></label>
            <label className="g-kcol"><span className="g-klabel">KEY</span>
                <select className="g-in" value={key} aria-label="Musical key" onChange={(e) => setKey(e.target.value)}>{KEYS.map((k) => <option key={k} value={k}>{k}</option>)}</select></label>
            <label className="g-kcol"><span className="g-klabel">LENGTH · {seconds >= 60 ? `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}` : `${seconds}s`}</span>
                <input type="range" min={30} max={360} step={30} value={seconds} aria-label="Track length in seconds" onChange={(e) => setSeconds(parseInt(e.target.value, 10))} /></label>
        </div>

        <div className="g-modetabs" role="tablist" aria-label="Render quality" style={{ marginBottom: 12 }}>
            <button type="button" role="tab" aria-selected={quality === 'draft'} className={'g-btn tiny' + (quality === 'draft' ? ' on' : '')} onClick={() => setQuality('draft')}>DRAFT · FAST</button>
            <button type="button" role="tab" aria-selected={quality === 'hifi'} className={'g-btn tiny' + (quality === 'hifi' ? ' on' : '')} onClick={() => setQuality('hifi')}>HI-FI · SLOWER</button>
        </div>

        <button type="button" className="g-btn" style={{ width: '100%', minHeight: 48, fontSize: 16 }} disabled={busy || !ready} onClick={() => void generate()}>
            {busy ? `Generating… ${elapsed}s` : 'GENERATE TRACK'}
        </button>
        {busy && <p className="g-hint">Keep this tab open. On a GPU this takes seconds; on a CPU it can take minutes - the engine is doing real work on your device.</p>}

        {result && <div style={{ marginTop: 14 }}>
            <span className="g-klabel">MASTER · {result.name}</span>
            <audio controls src={result.url} style={{ width: '100%', margin: '8px 0' }} />
            {result.qc && <p className="g-hint" style={{ margin: '4px 0 8px' }}>{result.qc}</p>}
            <button type="button" className="g-btn" style={{ width: '100%', minHeight: 44 }} onClick={() => { onAddToLibrary(result.file); setStatus(`Sent "${result.name}" to your library - analysing beats and key.`); }}>ADD TO LIBRARY</button>
        </div>}
    </section>;
}
