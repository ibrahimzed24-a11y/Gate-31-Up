# Gate 31 DJ rules (code: src/knowledge/rules.ts)

All knowledge about mixing, music, DJing and track analysis lives in the code, in `src/knowledge/rules.ts`. This page is the readable version. Each rule id below is also in the code, and `tests/rules.test.ts` fails if the two drift apart.
Numbers marked DRAFT were tuned without listening. Only Ibrahim can judge sound.

- R1-golden-drums: a transition starts and ends only where both tracks have drums on the beat. AUTO SET follows it; hand edits stay free.
- R2-analysis-first: AUTO SET waits until every track is fully analysed. Old imports are re-checked in the background.
- R3-labels: SURE / CHECK / NOT SURE on every analysis. NOT SURE is never used to choose.
- R4-beat-trust: beats count only in steady runs of 16 or more.
- R5-same-bpm: one Set BPM from the opener; the opener is chosen within 6% of the median tempo.
- R6-stretch-limit: warn above the stretch limit (DRAFT).
- R7-tempo-agree: two tempo methods must agree; half/double is flagged.
- R8-phrases: transitions sit on phrase boundaries.
- R9-never-off-beat-or-key: minimised, not guaranteed.
- R10-manual-control: everything automatic can be changed by hand and undone.
- R11-genre-flow: not built yet.
- R12-plain-ui: plain words, hover hints for technical names, no clutter, nothing unwired.
- R13-kick-delay: calibration of the kick detector.
- R15-flat-filters: transition filters are flat, 12 dB/oct per stage, resonance only on purpose and capped. Sources S1.
- R16-minimum-phase: blends use only minimum-phase EQ (no linear-phase delay). Source S3.
- R17-analyse-on-import: analysis starts at import, with plain progress; old imports in the background on open.
- R18-mixing-basics: one track owns the low end, cuts before boosts, bass centred, blend keeps headroom (about -3 dB), transitions are automation.
- R19-sequencing-flow: smooth shaped fades, similar loudness between tracks, no sudden level step (limit 3 dB is a draft), ramped moves, no heavy processing of finished masters.
- R20-level-balance: balance at the summed output, main first, no clipping, comparisons at matched level, volume paired with EQ space, judged in context.
- R21-low-centre-mono: low end centred, blend mono safe, no lopsided image (1 dB limit is a draft).
- R22-drum-vocal-knowledge: drum check cues (kick 60-80 Hz, rumble below 40 Hz, snare/hat 2-5 kHz) and vocal rules (one lead vocal, boost wide cut narrow). Not enforced yet.
- R23-pulse-check: drums found by a regular 100-300 Hz pulse at the tempo (not by printed beats), with a 12%-off-tempo control that must fail; trusted beats must sit on the pulse within 12 ms.
- R25-long-transition: Ibrahim 12:05am. Every transition is 32 bars (128 beats). Bars 1-16 track 2 in with low closed and volume rising to full; bars 17-32 track 1 mids and highs close; last beat of bar 32 the lows swap. Only inside drum-backed spans of both tracks (golden rule, tested). Judgement calls: smooth S-curves, closed = -40 dB, swap = 1/16-beat ramp starting at beat 127. Not heard by him yet. R14 (drum tail) is an optional style, not the default: both styles are selectable, 32-bar is the default (his 12:11am answer).
- R14-drum-tail: core mixing rule, 16-bar drum tail. Two wordings, confirm with him: (A) outgoing keeps only drums, no bass; (B) kick, bass and drums stay 16 bars, then a gradual mix-out. Not built yet.

Owner specs, stored verbatim: transition-plugins-spec.md, transition-position-engine-spec.md.

## EQ notes (src/knowledge/eq.ts)

Source: Sonarworks, "EQ Curves Defined" (13 Feb 2020), https://www.sonarworks.com/blog/learn/eq-curves-defined. A general mixing article: filter types, gain, cut-off, Q, bell shapes, shelf shapes, flat vs resonant pass filters. It has no DJ transition rules. The "use here" lines in the code are drafts by the agent, not from the article and not listened to.

Sources read in full (10:31): S1 EQ Curves Defined, S2 Types of Equalizers and How to Use Them, S3 Should You Be Using Linear Phase EQ?. All general mixing articles, no DJ rules. Code: src/knowledge/eqmoves.ts (designs, filter maths) and tests/eqmoves.test.ts. Used in code: flat pass filters, slopes, shelf for the bass swap, resonance cap, minimum phase. Read but NOT used: graphic, dynamic, passive and transient EQs, console EQ history, Pultec/Baxandall shapes (the Web Audio shelf has a fixed shape), proportional-Q (Web Audio peaking is constant-Q), brickwall 24 to 48 dB/oct (kept out on purpose: steep filters can hurt phase, S3).

## Mixing notes (src/knowledge/mixing.ts)

Source: Avid, "How to Mix Music" (read in full 10:52), https://www.avid.com/pro-tools/learn/mixing. General studio mixing, no DJ rules. Used: five elements, masking and low-end ownership, centred bass, headroom (peaks about -3 to -6 dB), automation. Read, NOT used: DAW and session setup, vocal and reverb details, export formats, LUFS target (-14 to -10 is genre dependent, loudness match stays his choice). Rule R18 is partial: tested checks, not yet measured live in the engine.

Second Avid page (read in full 10:54): Mixing vs Mastering, https://www.avid.com/pro-tools/learn/mixing/mixing-vs-mastering. Used: sequencing and fades between songs, consistent loudness (LUFS) track to track, no sudden level changes, scope (finished masters get subtle changes), error checking (no clicks). Read, NOT used: learning paths, formal training, format conversion, DAW advice.

Third Avid page (read in full 10:55): Volume Balancing, https://www.avid.com/pro-tools/learn/mixing/volume-balancing. Used: main element first with peaks -12 to -6 dB, level-matched reference comparison, no clipping, judge in context not solo, volume is not enough without EQ space. Read, NOT used: recording gain staging, session colour coding and templates, grouping, panning of unlike instruments (a DJ blend has two stereo masters).

Fourth Avid page (read in full 10:56): Panning, https://www.avid.com/pro-tools/learn/mixing/audio-panning. Used: low frequencies centred, mono check, symmetry, sparing auto-pan. Read, NOT used: stage-realism panning of instruments, podcast, film, game and Dolby Atmos examples (a DJ blend has two finished stereo masters, the tool does not re-pan them).

Fifth and sixth Avid pages (read in full 10:57): How to Mix Drums, https://www.avid.com/pro-tools/learn/mixing-drums, and How to EQ Vocals, https://www.avid.com/pro-tools/learn/vocal-mixing/vocal-eq. Code: src/knowledge/drumsvocals.ts. Used: kick and snare as foundation, drum frequency cues, drum and final peak levels, boost wide cut narrow, vocal frequency bands, one vocal at a time. Read, NOT used: mic naming and colour coding, drum bus routing, tom and overhead panning, compressor settings, reverb types, de-esser use.

## Pulse check (R23, src/analysis/combpulse.ts)

Why: the old check (kick 40-150 Hz on the printed beats) said Deep Rolling Groove 5% and Ethereal 24% drum-backed, but all six tracks have drums (his ear). The printed beats are guesses in sparse parts (Ellis 2007: regular beats are forced), and the kick sits in different bands per track. Method: 16-beat windows, comb score of the 100-300 Hz onset envelope at the track tempo (tempo refined +-3% per window), best phase vs median phase over 24 phases, level floor, 60% of beats hit, both 8-beat halves also pulse. Control: same audio at tempo x1.12 and x0.88 must stay low. Measured on his six (local, private, window shares): Deep Focus 70% (control 0/2), Ethereal 85% (2/0), From the Narrow Room 70% (1/3), Deep Rolling Groove 53% (3/0), Call and Answer 60% (8/5), Beyond the noise 98% (6/4). A transition span = trusted beats AND (pulse aligned OR old kick lock). New drum-backed share of each track: 63, 64, 59, 32, 54, 87%. Wide multi-band "any band" locks were tried and REJECTED: they passed shifted beats too (control failed).

Ear check of the pulse check (Ibrahim, 11:12): all six beat-check files made with the new drum-backed spans are correct by his ear (clicks on the kick). Scope: the 2 to 3 clips of about 22 s per track that were played, not whole tracks, and nothing about spans the check rejects.

Ear check of the pulse-based beat repair (prototype, src/analysis/combpulse.ts repairBeats), Ibrahim 11:18 to 11:19, clips from repaired parts only: Deep Rolling Groove: NO (clicks late, behind the beat). Ethereal A Minor: YES (correct). Call and Answer: pending. The repair is NOT wired into the grid; it needs a per-track safe condition before it is.

Pulse repair is now wired (R23, grid v6, src/analysis/combpulse.ts repairIfSafe, called in src/engine/beatgrid.ts). It runs only when the safe test passes (at least 40 trusted windows, pulse grid agrees with printed beats within 15 ms in at least 95%). Measured on his six: Deep Focus 109 windows 100%, Ethereal 97 100%, From the Narrow Room 91 98%, Call and Answer 69 96%, Beyond the noise 142 100% (all applied), Deep Rolling Groove 37 windows 92% (rejected, beats NOT SURE, AUTO SET says so). Drum-backed share after repair: 71, 87, 74, 32, 67, 97% (Deep Focus, Ethereal, From the Narrow Room, Deep Rolling Groove, Call and Answer, Beyond the noise). By ear: repaired parts of Ethereal and Call and Answer correct, Deep Rolling Groove late (so excluded). Deep Focus, From the Narrow Room and Beyond the noise are applied by the same test but NOT yet heard.

## By-ear ground truth (Ibrahim's ear, Nov 29 2026; his judgement, not measured)
- Ethereal A Minor: techno. Deep Focus: techno. (The genre model's house-to-techno flips on these two were right.)
- Beyond the noise: not judged yet (model says techno 0.57, old rules said house 0.49).
- Pair 3 (Ethereal to Beyond the noise) beat sync after R26: correct by his ear.
- Keys: no by-ear ground truth. Beyond the noise key is ambiguous across tools (ours/zip Fm, librosa Fm, essentia F major).
