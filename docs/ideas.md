# Ideas for Foliage

A running list of ideas for later. Each one is a sketch, not a decision.

## Sound Tree: the patch drawn as a tree

The idea: show the whole sound as a tree.

- **Branches** are the sound sources: each oscillator, noise, the object (modal), and the sampler if it returns.
- **Leaves** on a branch are what affects only that source: wave, octave, detune, level, pan, unison, FM, table position.
- **The trunk** is where the sources mix into one voice.
- **Roots** are what affects every source together: the filter, the volume envelope, voicing (mono, legato, glide), effects, OTT.

Sound flows the way sap would: from the leaves, down the branches, through the trunk, out through the roots into the ground (the speakers). So the tree is also an honest signal-flow diagram.

### Why it fits

- The engine is already built this way. Each oscillator has its own part with level, pitch, pan, FM and position (the `osc{n}.*` routing targets), and they all meet in one shared chain after that.
- It teaches signal flow without saying "signal flow". If you change a leaf, one branch changes; if you change a root, everything changes.
- It's on brand. The header is already a forest.

### How it could behave

- **A view, not a replacement (to start with).** A "Tree" view next to the normal panels. Tapping a leaf or root opens that control, either in place or by jumping to it in the panels. Replace the panels only if the tree turns out to be better.
- **Alive.**
  - Each branch sways with its own source's level.
  - Leaves are coloured by value, or brighter when moved from default.
  - A source that's off is a bare branch.
  - Adding an oscillator grows a new branch, and removing one drops it.
- **Modulation as vines or fireflies.** An LFO or envelope routed to something draws a vine from the modulator to that leaf or root and pulses along it at the LFO's rate. "Via" routes chain through another vine.
- **Locks** show as a small band around a branch or root.

### Open questions

- **Density.** An oscillator has a dozen or more controls. Show only the main leaves (wave, octave, level, pan) and fold the rest into a cluster that opens when tapped.
- **Leaves that don't exist yet.** A filter or envelope per source would make branches much richer, but each needs engine work, and it costs CPU per voice. Decide whether the tree should push the engine there or only show what exists.
- **Phones.** A tree is wide. It could stack (trunk across the top, branches downward), or zoom into one branch at a time.
- **Accessibility.** Every leaf and root needs to be a real button with a label, reachable by keyboard, not just a picture.
- **Where it lives.** It could be its own view, or take the scope's spot when the scope slides off.

### Possible build order

1. Draw a static tree from the patch, where tapping a leaf jumps to its control. This proves the layout.
2. Make it alive: branches sway with level and leaves react to changes.
3. Draw vines for routes.
4. Optionally, edit directly on the tree, and add per-source filter and envelope in the engine.

## Field Guide: learn by making 10 sounds

A guided tutorial: ten lessons, each building a sound with a different job, from a clean start.

The sounds:

1. Sub bass
2. Pluck
3. Pad
4. Lead
5. Kick
6. Hi-hat or snare
7. Bell
8. Wobble bass
9. Texture
10. Your signature (from Chaos)

How each lesson works:

1. Hear the finished goal sound.
2. Start from a clean patch. Groups the lesson doesn't use are dimmed and locked.
3. Spotlit steps, each with a coach card. A step checks itself once the patch is close enough. Every step has a **Show me** button.
4. Compare yours with the goal, A/B.
5. Name the sound and keep it. A new branch grows on your tree in the header.

Under the hood:

- `src/lib/lessons.js` holds the lessons as data: each step has a `check(patch)` and a `showMe(patch)`.
- Controls get `data-guide` attributes so the spotlight can find them.
- Progress is kept in localStorage.
- At the end, all ten sounds are kept, and can go to Logic as a kit (see Export kit below).

Mock-up of lesson 1 (private): https://claude.ai/artifact/JUM4HFFVCD9JSWHLd9dhw4

Still to decide:

- Should steps check themselves, or just have a Next button?
- Should the goal sound auto-play at the start of each lesson?
- Is this the right list of ten sounds?

The two ideas could join up. The Field Guide's "grow a branch" reward could be the Sound Tree itself.

## Weather on the title screen

The idea: clouds drifting across the title screen's sky, with occasional distant lightning behind the trees.

- **Clouds:** soft shapes in a few layers that move at different speeds, tinted by the current look so Autumn, Blossoms and the rest each get their own sky.
- **Lightning:** rare and random, every 8–20 seconds or so. A faint branching bolt plus a brief brightening of the sky and the cloud undersides. It sits behind the far trees, like the in-app lightning.
- **Optional:** a soft, low rumble a moment after a flash, but only once audio has been unlocked, never on page load.
- **Ties in:** reuse `Lightning.jsx` (bolt drawing and fade) and the look colours from `looks.js`. On "Start", the storm could clear as the trees grow, which fits the title sequence in `useTitleSequence.js`.
- **Care:**
  - Respect `prefers-reduced-motion` by turning off flashes and slowing the clouds.
  - Keep flashes dim and infrequent; bright, repeated flashing is an accessibility (photosensitivity) problem.
  - Draw on one canvas and pause when the tab is hidden.

## Logic live link: Logic plays Foliage itself

The idea: Logic drives Foliage like a hardware synth. A Logic track sends notes to Foliage running in Chrome, and Foliage's audio comes back into that track. Nothing is sampled, so it's the exact engine: velocity, LFOs, randomness, glide and Length all behave as on the website. It fits pattern mode, since the Step Sequencer drives it the same way playing would.

```
Logic pattern region ──MIDI──▶ IAC Driver ──▶ Chrome: Foliage
       ▲                                         │
       └──────audio── BlackHole ◀────────────────┘
```

- **The pieces:**
  - **IAC Driver** (built into macOS) carries MIDI. Switch it on once in Audio MIDI Setup → Show MIDI Studio → IAC Driver → Device is online.
  - **BlackHole** (free, existential.audio) carries the audio back.
  - In Logic, the **External Instrument** plugin on a track: MIDI out to IAC Bus 1, audio in from BlackHole.
- **In Foliage, a "Logic link" panel:**
  - MIDI input picker (Web MIDI): note on/off, velocity, pitch bend, sustain.
  - Audio output picker (the AudioContext's `setSinkId`), so only Foliage goes to BlackHole.
  - Follow Logic's **MIDI clock**, so Foliage's BPM (synced LFOs, delay, Length, FX sweeps) tracks Logic's tempo, tempo changes included.
- **Later:** MIDI channel → kept sound, so one tab serves several pattern tracks (bass on 1, kick on 2…), or a kit mode that maps keys to kept sounds for one Drum Machine Designer–style pattern.
- **Care:**
  - Round-trip latency of about 10–30 ms: set a small negative track delay in Logic once.
  - Logic has one audio input device: to record a mic in the same session, combine the interface and BlackHole into an Aggregate Device.
  - Bounces run in real time; the sound isn't saved in the Logic project (keep the patch beside it), and the tab must stay open.
  - Chrome slows timers in hidden tabs: time note endings (Length) on the audio clock, not `setTimeout`.
- **Effort:** about a day for MIDI in, the output picker and clock sync.

Related, for the same goal:

- **Export kit:** kept sounds as one-shot WAVs in a zip, one per Drum Machine Designer pad, for pattern regions that live inside Logic (saved with the project, offline bounce).
- **An Audio Unit plugin:** the engine's DSP as one C++ or Rust core, built as WebAssembly for the website and as an AU (via JUCE) for Logic, with the v5 patch format as the contract between them. Start with a spike: one oscillator, filter and envelope playing a v5 patch in Logic.

## Describe a sound: text in, a Foliage patch out

The idea: type "a buzzy bass that's frying eggs" and get a real, editable Foliage sound. Rules make the candidates, judges score them, and you steer by ear in rounds. No model makes audio; the engine plays everything, so every result can be tweaked, kept and exported to Logic.

- **Words to choices (rules):**
  - Words map onto the randomizer's existing choices: "bass" → Type, "buzzy" → Character.
  - A small sentence-embedding model (MiniLM-sized, in the browser) matches unfamiliar words to the nearest option, so "grimy" lands on gritty.
  - Rules handle structure and negation ("not too bright"), which audio–text models get wrong.
  - Words with no option yet ("frying eggs") are where new sound sources could come in: sizzle and crackle, or the object's materials for "glass" or "wooden".
- **Candidates:** the seeded `rollPatch` rolls within those choices, so every candidate is playable. Still needed: a "small variations of this patch" function, in between `rollPatch` and Chaos.
- **Three judges, each on what it's good at:**
  1. **Acoustic measurements** for the core timbre words. Bright/dark tracks the spectral centroid, rough/smooth tracks roughness, and thick/thin tracks low-end energy. These are fast, exact and free.
  2. **CLAP** for sources and metaphors ("frying", "rain", "metallic"), scored against a few rewordings of the prompt minus a contrasting prompt, so the winner can't just exploit CLAP's quirks.
  3. **Your picks:** a small model learns your taste from every choice. The randomizer's own rolls give free starting labels, since each knows its Character.
- **Rounds:**
  - **CLAP alone first:** roll 20 sounds, keep the best 5, vary them, and repeat with smaller rounds (20, 10, 10…), stopping when the best score stops improving. The best sound so far plays after round 1.
  - **Then you choose:** hear 3 candidates that sound different from each other and pick one. The next round varies your pick, while CLAP keeps the variations on the prompt.
- **Prior work:**
  - [CTAG](https://arxiv.org/abs/2406.00294) (ICML 2024): CLAP plus a search over a 78-parameter synth.
  - [SynthScribe](https://arxiv.org/abs/2312.04690): searches synth patch libraries with CLAP.
  - [Text2FX](https://arxiv.org/abs/2409.18847) (ICASSP 2025): maps text to effect settings with CLAP.

  None combines rules, rounds and your picks.
- **Caveats (checked November 2026):**
  - **Download size.** The base CLAP files for Transformers.js are about 300–500 MB (the [music version](https://huggingface.co/Xenova/larger_clap_music_and_speech) is similar). It would need the quantized version, loading only when asked, or a server.
  - **Speed unmeasured.** There's no published benchmark of CLAP on WebGPU; 5–15 s for the rounds is a guess. Firefox and Safari still need flags for WebGPU.
  - **No timbre benchmark.** Nobody ranks audio–text models on synth timbre. [MAEB](https://arxiv.org/html/2602.16008v1) finds CLAP still best on everyday-sound retrieval. Newer models (e.g. [WavLink](https://arxiv.org/abs/2601.15118)) beat it by a few points, but not on music.
  - **Bag of words.** ["Don't CLAP"](https://arxiv.org/pdf/2609.30540) (2026) confirms music–text models ignore word order and which word describes what, so rules must carry structure.
  - **Brightness is weak in CLAP.** [A DAFx 2026 probe](https://arxiv.org/abs/2607.03806) finds reverb and loudness clearly encoded, but spectral centroid only non-linearly, which is why measurement judges bright/dark.
- **Decided (December 2026): browser only.** Rendering, measuring and judging all run in the page, with no server. It's free to host, private and works offline. CLAP's download size is the open question for step 7.
- **Road to it, in order:**
  1. **Sound check-up: done (December 2026).**
     - **What was rated:** 1,195 of 1,490 Randomize sounds, Good, OK or Bad, with tags and comments. The sounds cover every Type, across Character, Motion and Quality, on seeds 1–5.
     - **What the analysis found:**
       - What made sounds "not good" was mostly brightness and high end (piercing, thin).
       - Industrial grit turned to fizz.
       - LFO gates and squares clicked.
       - Clap hiss came from reverb.
       - A seed glitch gave every column the same variant.
       - Several options barely changed some Types.
     - **What changed:** all of that is fixed (commit `e3b9260`). A rating model trained on the ratings scores the new rolls a little better: 36% → 35% "not good" overall, 54% → 51% for pitched sounds.
     - **Where it lives:** the data, renders and scripts are in `data/checkup/` (see its README). The Keepers and named sounds became the presets.
     - **Still open:**
       - Listen to the fixed sounds. Industrial leads may be too dark now; also check drone Vibrato and Pulse risers.
       - Dreamy and Glassy mostly add reverb; they should change the source.
       - Bright barely touches FX.
       - Layered risers.
       - Short drums (the tick hat) read quiet: calibrate by peak as well as loudness.
       - Watch for smear (reverb + vibrato + detune) on leads.
       - The new bongo is untested.
       - Chaos wasn't part of the check-up.
  2. **`patchToSound` out of App: done.** `src/lib/patchSound.js` turns a patch into what the engine plays, with the section switches applied (`patchToSound`). It also gives how the patch plays beyond one voice: release, mono or legato, glide and OTT (`patchPlayback`). The app plays through it, so patches can render with no UI.
  3. **Batch renderer and benchmark: done.** `src/audio/batch.js` renders patches offline (`renderPatch`, `renderBatch`) playing a phrase (`src/lib/phrases.js`): the check-up's phrase for the Type, or a one-note audition.
     - **Measured (December 2026, Chrome, M-series Mac):**
       - Loudness calibration takes 60–650 ms a sound (pads slowest).
       - The Type's phrase takes 120–940 ms.
       - A one-note audition takes 45–510 ms, about 150 ms on average.
       - Running several at once doesn't help: the browser renders them one after another.
       - Rendering, calibrating and measuring together take about 0.5 s a sound.
     - **What that means for rounds:** 20 auditions without calibration take about 3 s; 20 calibrated phrases take about 10 s. The check-up harness's 4 s a sound included several renders per sound and slower measuring.
  4. **Acoustic measurements: done.**
     - **Measures:** `src/audio/measures.js` gives the check-up's measures, computed the same way: brightness, noisiness, high-end share, band energies, body, attack, ring-out, movement and clicks. It adds **roughness** (Vassilakis' model of beating partials, read from longer frames so close partials stay apart), tested on test signals against the model's own numbers.
     - **Judges** (`src/lib/judges.js`):
       - **Taste:** the check-up's rating model (`tasteModel.json`), which gives the chance a sound is not Good. It catches harsh and hissy sounds, but doesn't know a favourite: the presets score no better than ordinary rolls of their Type. A filter, not a picker.
       - **Words:** each timbre word (bright, dark, thin, thick, noisy, rough, harsh, punchy, long, moving and so on) is read from a measure, for ranking the candidates of one prompt.
  5. **"Nudge this patch": done.** `src/lib/randomizer/nudgePatch.js`, and a Nudge button beside Chaos (amount 0.3).
     - **What moves:** numbers move around where they are, each on its own scale. Above amount 0.5 a wave or distortion type may switch.
     - **What stays:** the Type, the layers, the filter types and every route. Locks hold.
     - **Measured:** the measured change grows with the amount (0.09 at 0.1, 0.18 at 0.3, 0.32 at 0.6, 0.41 at 1). Two different rolls of one Type are 1.07 apart, so even the biggest nudge is under half a re-roll.
  6. **Labelled dataset (next, with 7):** a few thousand seeded Randomize rolls (they know their Type and Character) as v5 JSON plus short renders.
     - **Started:** the check-up's 1,490 rolls, with patches, measurements and 1,195 ratings, are in `data/checkup/`.
     - Still to do: more rolls, and the short renders as audio.
  7. **CLAP in the browser, then the judge test:** load the quantized music CLAP (Transformers.js), time it, then see how often each judge recovers a known Character (LAION CLAP, its music version, MS-CLAP and the acoustic measurements). This shows which to trust for which words.

## Smaller ideas and to-dos

- Confirm the WAV export (30 roots + Zone per File + automap) plays the right notes in Logic.
- ~~A built-in library of starter sounds.~~ Done: File, Presets holds the check-up's Keepers and named sounds (`src/lib/presets.json`).
- More automated tests: `sanitizeModulation`, the WAV export's root keys.
- Split voice handling into `src/audio/voices.js`.
- A hold stage on the envelopes (a format change: needs a version bump). Curves are covered by bends on drawn shapes.
- MIDI keyboard input (comes with the Logic live link's Web MIDI).
- Record what you play to a WAV file.
- An arpeggiator.
- Hosting it publicly: free, maybe ads later.
