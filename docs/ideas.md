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

The idea: type something random and specific, like "a grumbling forest avalanche", and get three musical Foliage sounds that match it best. They're real, editable patches: the engine plays everything, so every result can be tweaked, kept and exported to Logic. Rules and word vectors read the prompt, judges score the candidates, and you steer by ear.

- **Decided (December 2026): fully offline.** Everything runs in the page, with no server and no internet. No big model goes in the page: the browser is already heavy, so no CLAP and no language model there. The extra download should stay around 20 MB at most.
- **Reading the prompt:**
  - **compromise** (JS, about 200 KB) splits the prompt into words, gives each its base form ("grumbling" → "grumble") and its role (adjective, noun, verb), and tags "not", "never" and "no". Its word roles let "not" attach to the word it changes.
  - **Our own negation rules** on top: "without" ("without reverb"), "less", and "too" ("not too bright" means a bit less bright, not dark).
  - Filler words ("a", "the", "that's", "very") are dropped.
- **Words to sounds: anchors.**
  - **Anchors** are a few hundred words, each with a hand-made **recipe**: the Types, Characters and settings it leans toward, and the measures it should show (for example "rumble": low, rough, slow uneven level).
  - **The anchor list:**
    - the 50 ESC-50 sound classes (rain, crackling fire, wind, church bells, door wood creaks, thunderstorm…), the labels CTAG used;
    - Foliage's own labels: Types, Characters, and words from the check-up tags and comments ("piercing", "fizz", "thin");
    - a few dozen timbre words (bright, dark, rough, hollow, thick, thin…).
  - **Loose playable readings:** a source a synth can't really make (dog, cow, toilet flush) gets a playable reading of it rather than an imitation, or is left out.
- **Any other word: fastText vectors.**
  - fastText word vectors, trimmed to about 30–50k common words and compressed (roughly 5–20 MB). It builds vectors from word parts, so made-up or unusual forms ("grumbly", "avalanchy") still get one.
  - Each prompt word goes to its nearest anchors by cosine similarity (a multi-word anchor such as "crackling fire" uses the average of its words). "Avalanche" might land near thunderstorm, rumble, crash and snow.
  - The prompt's recipe is the blend of its words' anchors, with negation applied.
  - **Catch:** word vectors capture association, not sound ("avalanche" sits near "disaster" too), which is why every anchor must be a sound word. Research on piano words found the same problem: "a bright piano" isn't "a bright student".
- **The search is an optimization problem, not a trained model.** The engine is called for every guess; nothing is trained for Describe (fastText is a fixed lookup, the taste judge a fixed formula).
  - **Variables:** the patch's settings. The Type is fixed for each search; numbers are continuous; a few choices (wave, distortion type) are discrete.
  - **Target, from the prompt:** goals on the axes below, plus constraints. Each anchor's recipe sets goals on only the axes it cares about, each with a target (0–1) and an importance: "grumble" is brightness 0.15 (importance 1), roughness 0.8 (1), movement 0.6 (0.5). Its recipe also says which Types are allowed.
  - **Blending:** for each axis, the prompt's target is the importance-weighted average of its words' targets, and the importances add. Axes no word mentions stay free, which is where variety comes from.
  - **Negation makes a limit, not a target:** "not bright" → brightness at most 0.4; "not too bright" → at most 0.6. A limit costs nothing while it's met.
  - **Objective:** render the patch, measure it, and score *f(x) = −distance to the goals − a penalty if the taste judge flags it harsh*. Distance is the importance-weighted sum of squared gaps on the axes that have goals, plus a penalty for each broken limit. The taste penalty keeps results musical.
  - **Optimizer:** an evolution strategy, as in CTAG. It starts from `rollPatch` rolls within the recipe's Types and Characters (close to begin with, and always playable). Nudge (`nudgePatch`) is the mutation step. Each round keeps the best and nudges them again, with smaller rounds until the score stops improving.
    - **Idea: grow the step when the search is stuck.** If a few rounds in a row find nothing better, raise Nudge's step size (ε, the normal step's SD as a share of each slider; 0.03 by default) so the search can get out of a local spot, then shrink it again once scores improve. This is step-size adaptation in evolution strategies (e.g. the 1/5th success rule).
  - **Three results from different niches** (different Types or readings), not the top three, which would be near-copies. A prompt with several readings ("a forest that grumbles", "something grumbling in a forest", "woody creaks") shows each, and your pick settles which you meant. The next search varies your pick.
  - **Cost:** each guess is one render, 0.15–0.5 s, so 8 rounds of 20 is 160 renders, about 25–80 s. The start matters most, and the best sound so far plays while it searches.
  - **Later, your picks:** a small model learns your taste from every choice and joins the objective. It's the only judge that can know a favourite: the taste judge scores the presets (every Keeper) no better than ordinary rolls.
- **Axes:** every axis is on a 0–1 scale by percentile against the check-up's rolls (0.2 = darker than 80% of sounds), so goals read the same whatever the units. All 20 are in the plan; each gets built when the test prompts need it, and each new measure is tested like roughness was.

  | Axis | Words | Measure | Status |
  |---|---|---|---|
  | Brightness | bright / dark | spectral centroid | measured |
  | Noisiness | noisy, airy / clean | flatness | measured |
  | Roughness | rough, buzzy, grumbly / smooth | roughness | measured |
  | Weight | heavy, thick / thin | low-band energy | measured |
  | Punch | punchy, sharp / soft | attack and crest | measured |
  | Length | long / short | ring-out | measured |
  | Movement | moving, wobbly / still | flux and pitch wobble | measured |
  | Width | wide / narrow | stereo width | measured |
  | Resonance | ringing, whistly, resonant | peakiness | measured |
  | Crackle | crackling, sputtering, grainy | clicks and transient density | measured |
  | Distance | distant, cavernous / dry, close | reverb tail against the direct sound | tail measured; the ratio is new |
  | Pitchedness | tonal, pitched / unpitched | how strongly it repeats (the scope detector's score) | nearly: the score exists |
  | Direction | building, swelling / falling, crashing | does level or brightness rise or fall over time | new |
  | Register | deep, low / high, squeaky | detected pitch, or the main spectral peak for drums | new |
  | Metallic | metallic, bell, glassy, clangy | inharmonicity: how far partials stray from a harmonic series | new |
  | Hollow | hollow, woody / full | odd against even harmonics | new |
  | Nasal / boxy | nasal, honky / boxy | midrange bumps (about 1–2 kHz / 300–600 Hz) | new |
  | Pulse rate | pulsing, throbbing, stuttering | how fast the level wobbles (movement is how much) | new |
  | Pitch motion | wailing, diving, siren | direction and size of pitch glides | new |
  | Decay shape | plucky / sustained | how fast it drops after the attack | new |

  - **Decided: percentiles per Type.** "Dark hat" means dark for a hat, so any Type can meet any word; words like "deep" and "high" also steer which Type is picked.
  - **Tabled for now:** the time budget, what a guess plays when measured (one note or the Type's phrase), how the prompt picks Types, and what counts as a different niche for the three results.
- **CLAP, offline only (optional):** it can still help during development, run in Python on the Mac, never shipped. It could check the anchors' recipes by ear and score, and suggest recipes for new anchors. What it learns arrives in the page as recipes.
- **Prior work:**
  - [CTAG](https://arxiv.org/abs/2406.00294) (ICML 2024), the closest:
    - **How:** a 78-setting synth searched by an evolution strategy (LES, a learned one, from Evosax), with CLAP scoring each try. Populations of 25–100 for up to 300 rounds, 5–97 s a prompt on a server GPU.
    - **Prompts:** ESC-50 and 50 AudioSet labels, all concrete sources (chainsaw, train horn, bees buzzing), none musical or metaphorical.
    - **Results:** listeners named its sounds about as well as a model that makes audio directly (56% vs 59.5%), and rated them more artistic (3.5 vs 2.9 out of 5).
    - **Limits it admits:** the sounds are abstract, it suits short single sources, and every prompt is a fresh search.
  - [SynthScribe](https://arxiv.org/abs/2312.04690): searches synth patch libraries with CLAP.
  - [Text2FX](https://arxiv.org/abs/2409.18847) (ICASSP 2025): maps text to effect settings with CLAP.
  - [Deng, Pardo & Pappas 2025](https://arxiv.org/abs/2510.14249): LAION-CLAP lines up best with human timbre words, 12 of 16 the right way for instruments.
  - [Peter et al. 2023](https://arxiv.org/abs/2401.02979): general word vectors on piano-playing words; a word's everyday meanings leak in.
  - None combines rules, word vectors, rounds and your picks, or tries metaphorical prompts.
- **A research question along the way:** do words and sounds describe each other? If sound words that sit close in fastText also have sounds that sit close in the measures (representational similarity analysis), a simple mapping could partly write the anchors' recipes. Nobody seems to have tested plain word vectors against measured timbre.
- **Done so far (December 2026):**
  1. **Sound check-up:** 1,195 Randomize sounds rated. Its fixes lowered the rating model's "not good" from 36% to 35% overall (54% to 51% for pitched sounds). The Keepers and named sounds became the presets. Data, renders and scripts are in `data/checkup/` (see its README).
  2. **`patchToSound`** (`src/lib/patchSound.js`): a patch becomes what the engine plays, with no UI.
  3. **Batch renderer** (`src/audio/batch.js`): about 150 ms for a one-note audition, about 0.5 s for a calibrated phrase with its measures. Rendering several at once doesn't help. So 20 auditions take about 3 s.
  4. **Measures and judges** (`src/audio/measures.js`, `src/lib/judges.js`): the check-up's measures plus roughness; a timbre-word score for each core word; and the taste judge, a filter for harsh and hissy sounds, not a picker.
  5. **Nudge** (`nudgePatch`, a button beside Chaos): small changes that keep the Type, layers and routes and respect locks. Even the biggest is under half a re-roll.
- **Road from here, in order:**
  6. **Test prompts:** 30–50 real prompts written the way people talk ("grumbling forest avalanche", "angry bee", "underwater church bell"), the test set for everything after.
  7. **Anchors and recipes:** the anchor list (ESC-50, Foliage's labels, timbre words) with a recipe each (allowed Types, and goals on the axes), including the loose playable readings. Build the new axes' measures the prompts need.
  8. **Reading the prompt:** compromise, the negation rules, and trimmed fastText mapping each word to its nearest anchors. Check its size and how well the test prompts land.
  9. **The search:** the evolution strategy above, from rolls to three results in different niches.
  10. **The Describe UI:** a prompt box; the best sound so far plays after round 1; then pick one of three.
  11. **Learning from your picks:** the third judge.

## Nudge as a walk

A redesign of Nudge (`nudgePatch`) that replaces its rules with one operation. The design is written out in `docs/nudge/nudge-walk.tex` (PDF beside it). The current method's math and the drift test that led here are in `docs/nudge/nudge-math.tex` and `data/nudge/`.

### Why

The drift test (10 sounds, 500 presses each, at three amounts) found what the current rules do over time:

- Every setting's step averages zero, but settings still drift toward the middle of their sliders. A walk forgets where it started, and the range ends push inward. Randomize rolls effects low, so effects grow heavier the longer you nudge.
- Settings pile up at the range ends, because steps past an end are clamped.
- A setting at 0 that moves in octaves can never leave it (the zero trap). Noise level got stuck at 0 in 13 of 50 chains at amount 0.9.
- About 40 settings each have a hand-set reach, and choice switches have their own rule. Nothing can switch on or off.

### The idea

A sound is a point in a box. Each press moves every free coordinate a small normal step, bounces off the walls, and reads the sound back out.

- **Every setting has a hidden position in [0, 1]**, through one map `g` (linear, log, or log with a floor at 0). Whole numbers are rounded when read out. Categories will be read through an ordering of their options.
- **A press:** each unlocked coordinate whose section is on moves with a 50% chance, by ε·Z (Z a standard normal draw), and bounces off the walls by the leftover distance.
- **Switching on and off is part of the same walk.** Every part (oscillators, noise, object, filters, effects, LFOs, envelopes) has a presence coordinate on [−d, 1]. Presence is its mix, level, amount or depth, oriented so that 0 is where the part has no effect. The part is on exactly when that coordinate is above 0, so it always comes in and goes out silently. The off stretch walks more slowly (c·ε). Parts that are off keep walking in the background. The big section switches never change.
- **Randomize, Chaos and loading a sound restart the walk:** on parts start at their current values, and off parts start at −d. The hidden positions live in the undo history, not in the sound file.
- **ε is a dial,** on a log scale from 0.01 to 0.09, with 0.03 by default.
- **Each part has its own d,** set from how often Randomize uses it for the Type (ρ). Its average number of presses to appear is T = T₀(1 − ρ)/ρ, and d = c·ε₀·√(T/2). Doubling the dial makes parts appear about 4× as often. Parts Randomize never uses never appear.

### Open questions

- **Each part's "no effect" value.** It's clear for mixes and levels. It's unclear for band-pass, formant and comb filters, and for LFOs and envelopes, which act through their routes. Alternative: a hidden dry/wet mix on every part. That needs an engine change, and blending a filtered copy with the dry signal can cancel some frequencies.
- **Category orderings,** or a graph of which options sound close, measured with the renderer. These include which targets a newly switched-on LFO or envelope routes to.
- **Tuning by ear and by test:** c (0.5 to start), T₀ (30 presses to start), and the dial's range.

### Possible build order

1. Settle each part's "no effect" value, and draft the category orderings.
2. Build the walk in Node beside `nudgePatch`, and run it through the drift test (`data/nudge/`). Check how far a sound moves per press, how soon parts appear, whether they come in silently, and the taste judge over long walks. Tune c, T₀ and the dial.
3. Put it in the app: the dial, the hidden positions in the undo history, and the restarts on Randomize, Chaos and loading a sound.

## Sound fixes to listen for

Left open by the sound check-up, and things to try by ear:

- Industrial leads may be too dark now; also check drone Vibrato and Pulse risers.
- Dreamy and Glassy mostly add reverb; they should change the source.
- Bright barely touches FX.
- Layered risers.
- Short drums (the tick hat) read quiet: calibrate by peak as well as loudness.
- Watch for smear (reverb + vibrato + detune) on leads.
- The new bongo is untested.
- Chaos wasn't part of the check-up.
- ~~Is Nudge's amount (0.3) the right size?~~ The drift test (`data/nudge/`) found 0.3 barely audible per press; the app now uses 0.6, and Nudge is being redesigned as a walk (see "Nudge as a walk" above).

## Smaller ideas and to-dos

- Confirm the WAV export (30 roots + Zone per File + automap) plays the right notes in Logic.
- ~~A built-in library of starter sounds.~~ Done: File, Presets holds the check-up's Keepers and named sounds (`src/lib/presets.json`).
- More automated tests: `sanitizeModulation`, the WAV export's root keys.
- The scope reads bright waves above about 3.5 kHz an octave low (their period is under about 13 samples), so it shows twice the cycles up there.
- Split voice handling into `src/audio/voices.js`.
- A hold stage on the envelopes (a format change: needs a version bump). Curves are covered by bends on drawn shapes.
- MIDI keyboard input (comes with the Logic live link's Web MIDI).
- Record what you play to a WAV file.
- An arpeggiator.
- Hosting it publicly: free, maybe ads later.
