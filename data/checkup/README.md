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

## Round 2 (December 2026)

A second check-up, on its own page (since removed from the app; its code is in
`round2/page/`). Each column drew its own other two choices instead of holding
them plain, each pass had its own seeds (101–105, 201–205, 301–305), drums got
3 columns and everything else 5, and every phrase was played an octave down
(rooted on C3). The Motion pass left out every drum and Zap. Rows were rated on
a quota: 1 Good, 3 OK, 1 Bad of 5, and 1-1-1 of 3, so a rating says where a
sound stands in its row, not how good it is outright.

- **`round2/ratings.json.gz`**: the 1,157 rated sounds, each with the patch that
  was heard. 119 (Zap, Impact, and the Motion and Quality drones) were rated
  before an indexing bug was fixed; their patches are the re-rolled ones the
  rating heard, marked `repatched`.
- **`round2/export-raw.json.gz`**: the page's export as downloaded, untouched.
- **`renders/round2.jsonl.gz`**: each rated sound rendered through the engine
  (`src/audio/batch.js`) and measured (`src/audio/measures.js`), playing its
  Type's phrase an octave down, as heard.
- **`scripts/round2.py`** writes `round2/analysis.json`: within-row Good vs Bad
  and passable vs Bad for every measure and setting, per Type, per group and
  overall. It covers:
  - sign-flip permutation tests with Benjamini–Hochberg; pooled results flip each pass of a Type as one unit;
  - near-duplicates (sounds of one column that measure almost alike) counted as one sound;
  - column consistency: whether one column won every row;
  - tags against the measures they name.
- **`scripts/round2_page.py`** builds the findings page, `docs/checkup/round2.html`.
- **`scripts/models.py`** fits the rating models on both rounds and tests them on held-out passes and seeds, against the old judge and chance. It writes `round2/models.json` (six core measures) and, with `FEATS=all`, `round2/models-all.json`. **`scripts/models_page.py`** builds `docs/checkup/models.html`: a scoreboard, confusion tables and the kinds of misses.
- **`round2/render.html`** renders again: start `server.py round2`, write
  `round2/jobs.json` (each sound's `id`, `type` and `patch` from the ratings),
  and open the page on the dev server (`/data/checkup/round2/render.html`).

```bash
cd data/checkup/scripts
python round2.py && python round2_page.py
python models.py && FEATS=all python models.py && python models_page.py
```

## Round 3: the by-ear test (December 2026)

A blind test of the rating judges on fresh rolls. Rated outright (Good, OK or
Bad, no quota), with a favourite picked per Type.

- **`round3/roll.mjs`** rolls 30 fresh sounds per Type (no Impact), seeds 3001 and up, each with a random Character, Motion and Quality as a free Randomize would: `round3/rolls.json`.
- **`renders/round3.jsonl.gz`**: every roll rendered and measured (`round2/render.html?jobs=../round3/rolls.json`, collector `server.py round3`).
- **`scripts/round3_pick.py`** scores every roll with the old judge and the new one (`models.py`'s "both, centred on categories", fitted on all of rounds 1 and 2), and per Type picks each judge's top 3, the bottom 3 by both, and 3 at random. It writes `round3/picks.json` (who picked what, ranks, scores) and `round3/set.json` (the blind set the page plays: no roles).
- **`round3/rate.html`** is the rating page, dev-only (not part of the app). Open `/data/checkup/round3/rate.html` on the dev server. Ratings stay in the browser's localStorage until downloaded.
- **`round3/ratings.json.gz`**: your blind ratings, as downloaded. **`scripts/round3_score.py`** scores both judges against them and builds `docs/checkup/round3.html`.
- **`scripts/issues.py`** traces each recurring tag (Thin, Muddy, Harsh, Clicks, Quiet, Short) to the settings and measures behind it, across all three rounds, and writes `round3/issues.json`. The write-up, with the causes checked against the randomizer's code, is `docs/checkup/issues.html`.
- **`round3/roll.mjs fix`** rolls round 3's seeds again with the current code (`round3/rolls-fix.json`, ids `r3fix:…`), rendered to `renders/round3fix.jsonl` (`round2/render.html?jobs=../round3/rolls-fix.json`, collector `server.py round3fix`). **`scripts/round3_fix.py`** compares them with the rated rolls (risky settings, measure shifts, the new judge) and writes `round3/fix.json`; the results are in `docs/checkup/issues.html` under "What changed".
