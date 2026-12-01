# Licence audit of commit 7c4fb29

Result: no code from Mixxx, librosa, Essentia or madmom is in this tree. Checked by searching every file under src, electron, native, scripts, docs, public for those names and for GPL/SPDX/copyright lines. The beatgrid header says it was written from published methods; QA could not diff against upstream offline, so that is the author's statement, not a check.

Verified upstream facts (read 2026-12-01):
- Mixxx LICENSE (raw.githubusercontent.com/mixxxdj/mixxx/main/LICENSE): "GPL version 2 or (at your option) any later version", copyright Mixxx Development Team. The full v2 text is in the file; bundled libraries have their own licences listed there.
- A Mixxx maintainer wrote in issue #14742 (github.com/mixxxdj/mixxx/issues/14742): own code is GPL-2.0-or-later with an additional Apple App Store clause; some linked code is GPL-3.0 so the Mixxx binary is GPL-3. So Mixxx source is usable under our GPL-3.0-or-later; the App Store clause is an extra permission for them, not a restriction for us.
- Mixxx src files such as src/track/beatutils.cpp carry no per-file licence header (the file starts with #include). The repo LICENSE is the only grant: record the commit SHA it was read at for every piece.

Findings:
1. Two code comments name Mixxx (sections.ts:4, engine.ts:152) and one says "no code copied from ... Mixxx" (beatgrid.ts:2). No code taken, but they break the owner rule if read as "Mixxx only in LICENSE/NOTICE". Owner decision. Guard test pins the count at 3.
2. Montserrat (OFL-1.1) is bundled: OFL text and copyright need to ship. NOTICE.draft has the entry.
3. Signalsmith Stretch (MIT) is shipped as a minified file with no header; NOTICE entry drafted, licence text file must ship in the installer.
4. LICENSE and NOTICE do not exist yet (analyzer agent owns them). electron-builder.yml ships only out/**, electron/**, package.json: the licence files will not be in the installer until added. Guard test fails when LICENSE exists and the installer config does not list it.
5. genre_model.ts weights come from FMA clips under CC BY and CC BY-SA. Attribution list exists (docs/ml/fma-sample-credits.csv). Whether BY-SA reaches trained weights is not settled in law; flag for the owner before selling.
6. chosic-genres.json is a scraped, regrouped list with no licence found.
7. sharp/libvips (LGPL-3.0-or-later) is a prod dependency of next. Not in the Electron package list; confirm on a built installer.
8. Essentia (AGPL-3.0) and madmom models (non-commercial) must not be taken into the product. docs/knowledge/DJ-RULES.md only compares results with them.

Not verified: per-file headers of any future Mixxx file (none present), and the licences of Mixxx lib/ subfolders (qm-dsp, soundtouch, rubberband and others) until a piece from them arrives.
