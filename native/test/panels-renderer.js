(async () => {
  const G = window.__g31, out = {}, $ = (id) => document.getElementById(id), click = (root, label) => { const b = [...root.querySelectorAll('button')].find((x) => x.textContent === label); if (!b) throw new Error('no button ' + label); b.click(); };
  await window.__ready; G.setE2eSeconds(1); await G.startAudio();
  await G.loadDeck(0, await window.g31.openAudio(__A__));
  const d = G.decks[0], L = G.getLib(), tp = $('tp0'); out.panelTitles = [...tp.querySelectorAll('h5')].map((x) => x.textContent);
  out.genre = tp.querySelector('section dl') ? tp.querySelector('section dl').textContent : tp.querySelector('section').textContent;
  const before = L.get(d.libId).analysis.beatgrid.value.beatsSamples[0], mapBefore = d.map.beats[0];
  d.pos = 5 * d.rate; G.cueBtn(0, 0);
  out.hotcue1 = L.get(d.libId).cues.map((c) => [c.cueId, c.type, c.samplePosition, c.sampleRate]);
  click($('tp0'), 'ADD CUE AT PLAYHEAD'); out.afterAdd = L.get(d.libId).cues.map((c) => c.cueId);
  click($('tp0'), '+10 ms'); const after = L.get(d.libId).analysis.beatgrid.value.beatsSamples[0];
  out.gridNudge = { before, after, delta: after - before, expected: Math.round(10 * 22050 / 1000), locked: L.get(d.libId).gridLockedByUser, deckMapMovedSamples: d.map.beats[0] - mapBefore };
  out.gridText = [...$('tp0').querySelectorAll('section')].filter((s) => /GRID/.test(s.querySelector('h5').textContent)).map((s) => s.textContent.slice(0, 160));
  click($('tp0'), 'DELETE'); out.afterDelete = L.get(d.libId).cues.map((c) => c.cueId);
  out.refusal = (() => { click($('tp0'), '+1 beat'); return $('tp0').textContent.includes('Not done') || 'no refusal shown'; })();
  await G.libSaveNow(); out.latency = $('lat').textContent.slice(0, 400);
  out.planner = (G.plan(), 'n/a');
  const p = G.plan(); G.showPlanner ? 0 : 0; out.plan = p.ok ? 'ok' : p.reason;
  return JSON.stringify(out, null, 1);
})()
