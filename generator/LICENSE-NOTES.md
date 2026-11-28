# License notes - Gate 31 Generate Engine

Gate 31's generate engine is built so that everything about it is yours:

## Model: ACE-Step 1.5 (MIT License)

- Source: https://github.com/ace-step/ACE-Step-1.5 (code) and
  https://huggingface.co/ACE-Step (weights), used through the Hugging Face
  `diffusers` library (Apache-2.0).
- Gate 31 ships its own unmodified copy of the weights from its own release
  (engine-weights-v1 on the Gate-31-Up repo), with the MIT license and
  attribution inside the archive, so installing and running never depends on
  Hugging Face or any other third party.
- The ACE-Step 1.5 model card states the model is **Commercial-Ready**: trained
  on licensed, royalty-free/public-domain and synthetic data, and generated
  music may be used commercially.
- MIT covers the code and weights: use, copy, modify, merge, publish,
  distribute, sublicense, sell. Keep the MIT copyright notice with distributed
  copies of the weights/code.

## Your tracks

Tracks you generate with your own copy of the engine are yours. No account, no
watermark, no revenue share, no expiry.

## Backup

The model weights are plain files. Keep a copy of the `~/.cache/huggingface`
model folder (or a fresh download) with your Gate 31 backups and the product is
fully self-contained: code in your repo, weights on your drive, no vendor
anywhere in the loop.

## Deliberately avoided (license hygiene)

- Meta MusicGen, MMAudio: CC-BY-NC (non-commercial) weights.
- Stable Audio Open: Stability Community License (revenue cap).
- MuLaCover weights: CC-BY-NC.
