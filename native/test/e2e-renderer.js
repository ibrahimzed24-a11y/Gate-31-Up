(async () => {
  const overrides = [], PA = __A__, PB = __B__, G = window.__g31, out = [], SR = 48000, T = 142;
  await window.__ready;
  const goertzel = (x, f, s, n) => { let re = 0, im = 0; const w = 2 * Math.PI * f / SR; for (let i = 0; i < n; i++) { const v = x[s + i] * (0.5 - 0.5 * Math.cos(2 * Math.PI * i / (n - 1))); re += v * Math.cos(w * i); im -= v * Math.sin(w * i); } return 4 * Math.hypot(re, im) / n; };
  async function run(split) {
    G.setE2eSeconds(T); await G.startAudio();
    for (const d of G.decks) { d.window = null; }
    await G.loadDeck(0, await window.g31.openAudio(PA)); await G.loadDeck(1, await window.g31.openAudio(PB));
    for (const d of G.decks) if (d.analysis.tempo.value.variable) { d.analysis.tempo.value.variable = false; overrides.push(`deck ${d.name}`); }
    const p = G.plan(); if (!p.ok) return { refused: p.reason };
    const mx = G.getMixer(), rate = G.decks[0].rate, startA = Math.round(p.sync.startSampleA * rate / p.sync.sampleRate);
    mx.setSplit(split); mx.play(0, 1, startA - 4 * rate); await mx.sync();
    G.decks[0].pos = startA - 4 * rate; G.decks[0].playing = true;
    const r = await G.transition(); if (!r.ok) return { refused: r.reason, plan: p };
    const t0 = performance.now(); const buf = await G.getCtx().startRendering();
    return { p, r, buf, renderMs: performance.now() - t0, startA, rate };
  }
  // --- refusal check: A not playing
  G.setE2eSeconds(5); await G.startAudio(); await G.loadDeck(0, await window.g31.openAudio(PA)); await G.loadDeck(1, await window.g31.openAudio(PB));
  const rf = await G.transition(); out.push('Refusal check (A stopped): ' + (rf.ok ? 'UNEXPECTED OK' : rf.reason));
  const m = await run(false);
  if (m.refused) { out.push('REFUSED: ' + m.refused); return out.join('\n'); }
  out.unshift('E2E OVERRIDE (not a product behaviour): analyzer set tempo.variable=true on a constant-tempo SYNTHETIC track after resampling; forced to false for ' + [...new Set(overrides)].join(', ') + ' to exercise the rest of the chain');
  const { p, r, buf } = m, x = buf.getChannelData(0), S = r.t.startFrame;
  out.push(`Plan: A ${p.sync.bpmA} BPM, B ${p.sync.bpmB} BPM, rateB ${p.sync.rateB.toFixed(4)}, window A ${(p.sync.startSampleA / p.sync.sampleRate).toFixed(1)} s, max beat error from grids ${p.sync.maxBeatErrorMs.toFixed(2)} ms, order ${p.order.join('>')}, warnings: ${p.warnings.join(' | ') || 'none'}`);
  out.push(`Scheduled start frame ${S} (${(S / SR).toFixed(3)} s), end frame ${r.t.endFrame}; offline render ${(m.renderMs / 1000).toFixed(1)} s for ${T} s of audio`);
  // band tracking (A bass 55 Hz, B bass 65 Hz) in 1 s windows at sampled times
  const rows = []; for (const [lab, sec] of [['both in', 4], ['after high cut', 60], ['after mid cut', 92], ['after low cut', 124], ['near end', 126], ['after window', 132]]) { const s = S + Math.round(sec * SR); rows.push(`${lab} (+${sec}s): A bass ${goertzel(x, 55, s, SR).toFixed(3)}, B bass ${goertzel(x, 65, s, SR).toFixed(3)}`); }
  out.push('Bass tones (A=55 Hz, B=65 Hz), amplitude per 1 s:\n  ' + rows.join('\n  '));
  // level: RMS per beat pair (1 s at 120 BPM) over window, dB vs first 16 s
  const win = Math.round(SR * 1), rms = (s) => { let a = 0; for (let i = 0; i < win; i++) a += x[s + i] * x[s + i]; return Math.sqrt(a / win); };
  const ref = []; for (let k = 2; k < 16; k++) ref.push(rms(S + k * win)); const refM = ref.reduce((a, b) => a + b, 0) / ref.length;
  let worst = 0, at = 0; for (let k = 2; k < 126; k++) { const d = 20 * Math.log10(rms(S + k * win) / refM); if (d < worst) { worst = d; at = k; } }
  out.push(`Level: reference RMS ${refM.toFixed(4)} (both in); worst 1 s dip over the window ${worst.toFixed(2)} dB at +${at}s`);
  let peak = 0; for (let i = S; i < S + 128 * SR; i++) { const v = Math.abs(x[i]); if (v > peak) peak = v; }
  out.push(`Peak over window ${peak.toFixed(3)} (clip if >= 1.0: ${peak >= 1 ? 'YES' : 'no'})`);
  // sync: split render, envelope cross-correlation A vs B over first 16 bars (before any cut)
  const m2 = await run(true), a = m2.buf.getChannelData(0), b = m2.buf.getChannelData(1), S2 = m2.r.t.startFrame;
  const dec = 48, env = (c) => { const n = Math.floor(16 * SR / dec), e = new Float32Array(n); for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k < dec; k++) s += Math.abs(c[S2 + 2 * SR + i * dec + k]); e[i] = s / dec; } let mu = 0; for (const v of e) mu += v; mu /= n; return e.map((v) => v - mu); };
  const ea = env(a), eb = env(b); let best = -Infinity, lag = 0; const norm = Math.sqrt(ea.reduce((s, v) => s + v * v, 0) * eb.reduce((s, v) => s + v * v, 0));
  for (let L = -120; L <= 120; L++) { let c = 0; for (let i = 0; i < ea.length; i++) { const j = i + L; if (j >= 0 && j < eb.length) c += ea[i] * eb[j]; } if (c > best) { best = c; lag = L; } }
  out.push(`Sync (split render, A vs B kick envelope, 2 s to 18 s into the window): peak lag ${lag} ms (1 ms steps), normalised correlation ${(best / norm).toFixed(3)}`);
  // leave the UI showing the planned state for the screenshot
  G.decks[0].pos = m.startA; G.decks[0].playing = true; G.render(0); G.render(1);
  document.title = 'done';
  return out.join('\n');
})()
