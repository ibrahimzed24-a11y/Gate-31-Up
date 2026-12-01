const R = document.getElementById('decks');
for (const i of [0, 1]) R.insertAdjacentHTML('beforeend', `<div class="deck" id="deck${i}"><div class="row"><b>Deck ${'AB'[i]}</b><button data-act="open:${i}">Open file</button><button data-act="play:${i}">Play / Pause</button><span id="info${i}" class="dim">No file</span></div>
<canvas id="wave${i}" width="1000" height="80"></canvas>
<div class="row">Hot cues (click: set/jump, right-click: clear) ${[0,1,2,3].map(n => `<button id="cue${i}_${n}" data-act="cue:${i}:${n}">${n+1}  set</button>`).join('')}
 <span class="loops"> Loop ${['in','out','beat:0.25','beat:0.5','beat:1','beat:2','beat:4','beat:8','beat:16','beat:32','half','double','move:-1','move:1','exit','reloop','snap'].map(a => `<button data-loop="${a}">${a.replace('beat:','')}</button>`).join('')}</span><span id="loopmsg${i}" class="dim"></span></div>
<div id="tp${i}"></div><pre id="report${i}" class="rep">No analysis.</pre></div>`);
