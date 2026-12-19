# Removed: the drum Types, Impact and Zap (December 2026)

Foliage now makes only synth-like sounds. Ten Types were removed: **kick, snare, clap, hat, cymbal, tom, rim, perc** (the Drums group), and **impact** and **zap** (from FX). Lead, pad, bass, pluck, riser, downlifter and drone remain.

This file says how to put them back, exactly, in terms of logic.

## What's saved

Everything is in `docs/randomize/removed/`:

| File | What it is |
|---|---|
| `drumPatches.js.txt` | The whole of `src/lib/drumPatches.js` before the removal: every drum recipe, variant and number. |
| `fxPatches.js.txt` | The whole of `src/lib/fxPatches.js` before the removal, with the impact and zap recipes. |
| `remove-drums.diff` | The exact code change that did the removal, every file. |
| `presets-drums-impact-zap.json` | The 21 removed presets (9 kick, 4 snare, 3 hat, 5 zap), in the same format as `src/lib/presets.json`. |

The last commit with them is `313f5fa`. The math of how they were rolled is in `docs/randomize/randomize-math.pdf`, sections 4 and 7.

## The quick way back

If the files touched haven't changed much since:

```bash
git apply -R docs/randomize/removed/remove-drums.diff
```

Then append the presets: concatenate `presets-drums-impact-zap.json` onto the array in `src/lib/presets.json`. Run `npm test`.

If the diff no longer applies, follow the steps below by hand.

## The steps by hand

### 1. The Type list (`src/lib/patchDefaults.js`)

Add these to `synthTypeOptions`. Order sets the Type menu and the preset groups. Pitched first, then Drums, then FX, with impact and zap between downlifter and drone.

```js
{ id: "kick", label: "Kick", group: "Drums", note: "short low transient with pitch drop energy" },
{ id: "snare", label: "Snare", group: "Drums", note: "noise-forward mid hit with quick body" },
{ id: "clap", label: "Clap", group: "Drums", note: "bright noisy snap with a short room tail" },
{ id: "hat", label: "Hat", group: "Drums", note: "tight high metallic/noise percussion" },
{ id: "cymbal", label: "Cymbal", group: "Drums", note: "long bright metallic wash" },
{ id: "tom", label: "Tom", group: "Drums", note: "pitched drum body with a falling hit" },
{ id: "rim", label: "Rim", group: "Drums", note: "short woody click with narrow tone" },
{ id: "perc", label: "Perc", group: "Drums", note: "compact synthetic percussion hit" },
// FX, after downlifter:
{ id: "impact", label: "Impact", group: "FX", note: "a deep boom that marks a drop" },
{ id: "zap", label: "Zap", group: "FX", note: "a quick laser or blip" },
```

`fxTypes` is derived from the `"FX"` group, so impact and zap rejoin it automatically.

**What this changes in a free roll.** `pickType` gives one slot to each non-FX Type and one shared slot to all FX.
- With the drums back, there are 13 slots: each pitched or drum Type is 1/13, and each of the 5 FX is 1/65.
- Today there are 5 slots: each pitched Type is 1/5, and each of the 3 FX is 1/15.

### 2. The drum recipes (`src/lib/drumPatches.js`)

Restore `drumRecipe(type, mode)` and `buildRecipe(type, mode)` from `drumPatches.js.txt`, along with their imports (`pick`, `modalMaterials`, `modalShapes`, `logRoll`, `roll`). The helpers that stayed (`pitchDrop`, `drumModulation`, `layer`, `noNoise`, the `fall` curve) are unchanged.

The logic of `drumRecipe`:
- `grit` is 0 for Clean, 0.5 for Balanced and 1 for Industrial. It raises the top of each recipe's drive range.
- Each Type picks a variant with `pick` from a list, where repeats double the odds:
  - **kick:** punchy, punchy, 808, clicky, distorted, sub
  - **snare:** a single recipe, marked `frozen: true`
  - **clap:** classic, tight, room, snappy
  - **hat:** closed, closed, open, noisy, tick
  - **cymbal:** crash, crash, ride, china, splash. Marked `objectMaterialFixed: true`, so it stays metal.
  - **tom:** rack, rack, floor, electronic, skin
  - **rim:** rimshot, rimshot, stick, woodblock
  - **perc:** object, object, cowbell, conga, bongo. A shaker branch exists in the code but isn't in the list, so it never rolls.
- Each variant returns a full recipe:
  - `oscillators`
  - `envelope`
  - `pitch` (a `pitchDrop`)
  - `filter` (with an optional `max`) and an optional `filter2`
  - `noise` (including `snap: "snare"` or `"clap"`)
  - `drive`, `tone`, `ring`, `reverb`
  - `object`, and an optional `bodyFade`
- `drumRecipe` adds `reverbDecay: roll(0.4, 1.2, 2)` unless the recipe sets its own.

### 3. Impact and zap (`src/lib/fxPatches.js`)

Restore the `kind === "impact"` and `kind === "zap"` branches from `fxPatches.js.txt`, between downlifter and drone, and the `pitchDrop` import.
- **impact:** variants boom, boom, gong, crash, sub. Note length 1/1, `reverbDecayFloor` 2.5, a pitch drop on every variant.
- **zap:** variants laser, laser, blip, chirp, noise. Note length 1/8, reverb 0.08–0.2.

### 4. The roll (`src/lib/randomizer/rollPatch.js`)

- Import `drumRecipe` from `../drumPatches.js`, and pick the recipe as `drumRecipe(type, mode) ?? fxRecipe(type, mode)`.
- **The frozen snare** needs three checks:
  - `capFilterLfo` returns the recipe unchanged when `recipe.frozen`;
  - the second push is skipped for it: `drumMore = drum && !drum.frozen ? … : null`;
  - so the snare gets Character's shading (`shapeDrum`) but not `drum.more` or Quality's `drum` push.
- **The fixed cymbal material:** in `shapeDrum`, Character replaces a recipe object's material only if `!drum.objectMaterialFixed`.
- Everything else (`shapeDrum`, `pushDrum`, `capFilterLfo`, `applyDrumRecipe`, the `effectRanges.drum` odds, the Motion `drum.lfo` chance) still exists and works unchanged for drums.

### 5. Profiles (`src/lib/randomizer/profiles.js`)

Add back to `typeProfiles`:

```js
kick: { crush: 0.12, lfoTargets: ["pitch", "off"], lfoRate: [6, 12] },
snare: { crush: 0.12, lfoTargets: ["off", "filter"], lfoRate: [0.2, 8] },
clap: { crush: 0.12, lfoTargets: ["off"], lfoRate: [0.1, 2] },
hat: { crush: 0.12, lfoTargets: ["off"], lfoRate: [0.1, 2] },
cymbal: { crush: 0.12, lfoTargets: ["off"], lfoRate: [0.05, 3] },
tom: { crush: 0.12, lfoTargets: ["pitch", "off"], lfoRate: [3, 10] },
rim: { crush: 0.12, lfoTargets: ["off"], lfoRate: [0.1, 2] },
perc: { crush: 0.12, lfoTargets: ["off"], lfoRate: [0.2, 9] },
impact: { crush: 0.1, lfoTargets: ["off"], lfoRate: [0.1, 2] },
zap: { crush: 0.1, lfoTargets: ["off"], lfoRate: [0.1, 2] },
```

Without an entry, a Type falls back to the lead profile and would be rolled as a pitched sound.

The Character, Quality and Motion `drum` fields were never removed: they shade riser, downlifter and drone too.

### 6. Phrases (`src/lib/phrases.js`)

Add `if (type === "cymbal") return run([0, 0], 1.3, 0.1, [1, 0.6]);` before the FX line. Other drums already fall through to the default (three short hits, `run([0, 0, 0], 0.42, 0.08, [1, 0.55, 1])`). Impact and zap get the FX tap automatically.

### 7. Presets, tests and text

- Append `presets-drums-impact-zap.json` to `src/lib/presets.json`.
- In `nudgePatch.test.js`, the Type list was `["lead", "pad", "bass", "pluck", "kick", "snare", "hat", "perc", "riser", "drone"]`.
- Comments in `rollPatch.js`, `profiles.js`, `drumPatches.js`, `fxPatches.js` and `drumRecipe.js` were reworded from "drum" to "FX". The diff has the old wording.

## What was never removed

- **The noise Snap control** (Off, Snare, Clap): it's a feature of the noise source, and the engine's transients for it are untouched.
- **The struck object's Drum (membrane) shape.**
- **The taste model** (`src/lib/tasteModel.json`): it still has its per-Type entries for the removed Types, which are now unused.
- **Check-up data and scripts** in `data/checkup/`.
- **Saved sounds with a removed Type** load as the default Type: `patchFile.js` falls back when the Type isn't in the list. Their settings load as saved.
