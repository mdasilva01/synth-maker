# Sound check-up data (December 2026)

The record of the sound check-up: every Randomize sound that was rated, how
each one measured, and the scripts that turned that into the fixes in commit
`e3b9260` and the presets in `src/lib/presets.json`.

## What's here

- **`ratings.json.gz`**: the check-up export.
  - 1,490 sounds, made from:
    - three passes (Character, Motion, Quality), each changing one choice and holding the others plain;
    - every Type;
    - seeds 1–5.
  - 1,195 are rated Good, OK or Bad. Tom and rim were never rated.
  - Each rated sound has its tags, comments and full patch file (v5), so it plays exactly as rated whatever Randomize does now.
  - The top-level `comments` are the general notes.
  - Since the seed fix, the same seed rolls a different sound, so use the patches in this file, not new rolls.
- **`renders/`**: measurements of each sound rendered offline through the real engine, playing the check-up's phrase for its Type. One JSON line per sound, gzipped.
  - **`original.jsonl.gz`** covers the rated sounds:
    - a `full` render;
    - versions with one part taken out: `dry`, `noReverb`, `noDelay`, `noChorus`, `noNoise`, `noiseShort`, `noiseDark`, `noCrush`, `noDrive`. These were used to find what causes a trait, such as clap hiss.
  - **`before-fixes.jsonl.gz`** and **`after-fixes.jsonl.gz`** cover the same grid on the fixed seeds, rolled with the randomizer before and after the fixes. They hold the `full` render only, plus the rolled patch and variant.
  - Each render's measures:
    - level and dynamics: loudness (LUFS), peak, crest factor, stereo width;
    - spectrum: brightness (spectral centroid), 85% rolloff, band shares from 20 Hz to 22 kHz, a 40-band spectrum;
    - noise and highs: noisiness (flatness, overall and above 4 kHz), share of energy above 4 kHz, narrow peaks;
    - after each hit: energy, noisiness and high end of the ring-out and tail;
    - movement while held: level, brightness and spectral change;
    - envelope and clicks: attack time, ring-out, clicks (a second-difference detector), and a 120-point envelope.
- **`scripts/`** (Python with numpy, pandas, scipy, scikit-learn and statsmodels; the `free_coding` conda env has them):
  - `data.py` loads the ratings, with settings features read from each patch, and the original renders.
  - `comments.py` is the hand coding of every comment: whether it's a name, a complaint or praise, plus its themes and words.
  - `analysis.py` runs the full analysis and writes `out.json`. It covers:
    - each complaint theme tested against unflagged sounds of the same Type (permutation tests, Benjamini–Hochberg);
    - seed and option effects;
    - rows against columns;
    - the hiss ablations;
    - prediction with seed-grouped cross-validation.
  - `report.py [themes|rows|changes|hiss|industrial|seed|predict|vocab]` prints sections of `out.json`.
  - `gen_page.py` rebuilds the findings page, `docs/checkup/findings.html`, from `out.json`, `within.json` and the page parts (`page_head.html`, `body.html`, `page.js`).
  - `within.json` holds the saved within-Type prediction results the page shows.
  - `score.py [render sets…]` trains the rating model and scores render sets by name, for example `score.py before-fixes after-fixes`.
    - The model is a logistic regression on within-Type audio measures, normalised by the rated set's per-Type mean and SD. It predicts "not Good".
    - Seed-grouped AUC is 0.74 with Type included, 0.67 within Type.
    - It also writes `scored.pkl`.
  - `compare.py [before] [after]` gives paired comparisons of two scored sets: the model's score, high end, clap hiss, clicks and drone Motion.
  - `export_judge.py` writes that model into the app as `src/lib/tasteModel.json` (the taste judge, `src/lib/judges.js`), with a few sounds whose answers its test checks.
  - `server.py <name>` is the local collector the harness posts to (port 8787). It writes `renders/<name>.jsonl`.
- **`harness/`**: the browser render harness, kept as it ran. It isn't built or linted.
  - `checkupAnalysis.js` is the renderer and measurer.
  - `checkup.js` is the check-up's grid and sound list (it was `src/lib/checkup.js`).
  - `checkup-analysis.html` is the page that ran it.
  - To render again:
    1. Put them back under `src/dev/`, `src/lib/` and the repo root.
    2. Start `server.py`.
    3. Open the page on the dev server, in a few tabs with `?part=i&parts=n`.

    Once `patchToSound` is out of `App.jsx` (ideas.md, step 2), the harness's `toSound` copy can go.

## Reproduce

```bash
cd data/checkup/scripts
python analysis.py && python gen_page.py
python score.py before-fixes after-fixes && python compare.py
```
