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
- R14-drum-tail: core mixing rule, 16-bar drum tail. Two wordings, confirm with him: (A) outgoing keeps only drums, no bass; (B) kick, bass and drums stay 16 bars, then a gradual mix-out. Not built yet.

Owner specs, stored verbatim: transition-plugins-spec.md, transition-position-engine-spec.md.

## EQ notes (src/knowledge/eq.ts)

Source: Sonarworks, "EQ Curves Defined" (13 Feb 2020), https://www.sonarworks.com/blog/learn/eq-curves-defined. A general mixing article: filter types, gain, cut-off, Q, bell shapes, shelf shapes, flat vs resonant pass filters. It has no DJ transition rules. The "use here" lines in the code are drafts by the agent, not from the article and not listened to.
