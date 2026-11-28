# Genre learning experiment (FMA sample) - not shipped
Data: Free Music Archive dataset (https://github.com/mdeff/fma). Metadata CC BY 4.0. Audio under each artist's own licence. Only tracks whose licence has no NonCommercial and no NoDerivatives term were used (Attribution, Attribution-ShareAlike, CC0, public domain). 497 tracks, one 30 s clip each, single top-level genre. Credits: fma-sample-credits.csv. Audio was streamed, turned into numbers and deleted; only features are kept here (fma-sample-features.json).
Labels are the uploaders' FMA tags, not expert labels. Sample is small and uneven (drum and bass 14, pop 39, others 42-60).
Scripts: sel.py (choose), get.py (fetch clip by HTTP range from fma_large.zip), feat.ts (existing Gate 31 features), rich.py (24-band spectrum + rhythm periodicity), ml_eval.py (5-fold cross-validation).
Results (5-fold CV, so each clip is scored by a model that did not train on it): see git log message / report. Nothing here is wired into the app.
