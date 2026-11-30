// Gate 31: does importing a track block the UI? SYNTHETIC 6 min track through Engine.analyseAsync (the import path).
// Reports the longest main-thread block (long tasks) and the worst gap between animation frames while the analysis runs, plus total time.
// Usage: npm run build && PUPPETEER_CORE=... node scripts/perf-import.mjs   Exit 1 when the longest block is over BUDGET_MS (default 100).
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const puppeteer = require(process.env.PUPPETEER_CORE || 'puppeteer-core');
const BUDGET = Number(process.env.BUDGET_MS || 100), PORT = process.env.PORT || 3919;
const srv = spawn('npx', ['next', 'start', '-p', String(PORT)], { stdio: 'ignore' }); const stop = () => { try { srv.kill(); } catch { /* */ } }; process.on('exit', stop);
for (let i = 0; i < 60; i++) { try { if ((await fetch(`http://localhost:${PORT}/`)).ok) break; } catch { /* wait */ } await new Promise((r) => setTimeout(r, 500)); }
const browser = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
const page = await browser.newPage(); await page.setViewport({ width: 390, height: 844 });
await page.goto(`http://localhost:${PORT}/`, { waitUntil: 'networkidle0' });
const r = await page.evaluate(async () => {
    const e = window.__dj; e.init(); await new Promise((q) => setTimeout(q, 1500));
    const ctx = e.ctx, sr = ctx.sampleRate, secs = 360, beat = 60 / 128, buf = ctx.createBuffer(2, sr * secs, sr);
    for (let ch = 0; ch < 2; ch++) { const d = buf.getChannelData(ch); for (let b = 0; b * beat < secs; b++) { const s0 = Math.floor(b * beat * sr); for (let i = 0; i < 0.12 * sr && s0 + i < d.length; i++) { const t = i / sr; d[s0 + i] += Math.sin(2 * Math.PI * (50 + 100 * Math.exp(-t * 30)) * t) * Math.exp(-t * 18) * 0.9; } } }
    await new Promise((q) => setTimeout(q, 500));
    const longs = []; const po = new PerformanceObserver((l) => { for (const x of l.getEntries()) longs.push(Math.round(x.duration)); }); po.observe({ entryTypes: ['longtask'] });
    let last = performance.now(), worstGap = 0, run = true; const tick = () => { const n = performance.now(); worstGap = Math.max(worstGap, n - last); last = n; if (run) requestAnimationFrame(tick); }; requestAnimationFrame(tick);
    const t0 = performance.now(); const meta = await e.analyseAsync(buf, 'SYNTH 6min'); const totalMs = performance.now() - t0;
    await new Promise((q) => setTimeout(q, 300)); run = false; po.disconnect();
    return { totalMs: Math.round(totalMs), longTasksMs: longs, longestBlockMs: Math.max(0, ...longs), worstFrameGapMs: Math.round(worstGap), bpm: meta.bpm, key: meta.camelot, bandsCols: meta.bands && meta.bands.low.length };
});
await browser.close(); stop(); console.log(JSON.stringify(r, null, 1)); console.log(`longest main-thread block ${r.longestBlockMs} ms (budget ${BUDGET} ms)`); process.exit(r.longestBlockMs > BUDGET ? 1 : 0);
