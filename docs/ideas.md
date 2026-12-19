# Ideas for Foliage

Ideas for later. Each is a sketch, not a decision.

## Sound Tree: the patch drawn as a tree

Show the sound as a tree. **Branches** are the sources (oscillators, noise, object, sampler). **Leaves** are what affects one source (wave, octave, detune, level, pan, unison, FM, position). **The trunk** is where they mix. **Roots** affect everything (filter, volume envelope, voicing, effects, OTT). Sound flows like sap, leaves to roots to the ground (the speakers), so it's also an honest signal-flow diagram. The engine is already built this way (`osc{n}.*`), it teaches signal flow without saying so, and the header is already a forest.

- **A view beside the panels at first;** tapping a leaf or root opens its control.
- **Alive:** branches sway with their source's level, leaves brighten when moved from default, an off source is a bare branch, adding an oscillator grows a branch.
- **Routes as vines** pulsing at the LFO's rate; locks as a band around a branch.
- **Open:** density (show main leaves, fold the rest), whether to push the engine toward per-source filters and envelopes, phones (stack or zoom), accessibility (real labelled buttons), and where it lives (its own view or the scope's spot).
- **Build order:** static tree that jumps to controls → alive → vines → maybe editing on the tree.

## Field Guide: learn by making 10 sounds

Ten lessons, each building a sound from a clean start: sub bass, pluck, pad, lead, kick, hat or snare, bell, wobble bass, texture, and your signature (from Chaos).

- **Each lesson:** hear the goal; unused groups dimmed and locked; spotlit steps with coach cards and a **Show me** button; A/B against the goal; name it and keep it, and a branch grows on the header's tree (or the Sound Tree).
- **Under the hood:** lessons as data in `src/lib/lessons.js` (`check(patch)`, `showMe(patch)`), `data-guide` attributes for the spotlight, progress in localStorage, the ten sounds exportable as a kit.
- **Mock-up of lesson 1 (private):** https://claude.ai/artifact/JUM4HFFVCD9JSWHLd9dhw4
- **Open:** steps that check themselves or a Next button; auto-play the goal; the right ten sounds.

## Weather on the title screen

Clouds drifting across the title sky in layers, tinted by the current look, and rare distant lightning behind the trees (every 8–20 s), maybe with a soft rumble once audio is unlocked. Reuse `Lightning.jsx` and `looks.js`; the storm could clear as the trees grow (`useTitleSequence.js`). Respect `prefers-reduced-motion`, keep flashes dim and rare (photosensitivity), one canvas, pause when hidden.

## Logic live link: Logic plays Foliage itself

Logic drives Foliage in Chrome like a hardware synth, and the audio comes back into the track. Nothing is sampled, so it's the exact engine.

```
Logic pattern region ──MIDI──▶ IAC Driver ──▶ Chrome: Foliage
       ▲                                         │
       └──────audio── BlackHole ◀────────────────┘
```

- **Pieces:** the IAC Driver (built into macOS, switch it on in Audio MIDI Setup), BlackHole (free) for audio, and Logic's External Instrument plugin.
- **In Foliage, a "Logic link" panel:** a Web MIDI input picker (notes, velocity, bend, sustain), an output picker (`setSinkId`), and following Logic's MIDI clock for tempo.
- **Later:** MIDI channel → kept sound, or a kit mode for Drum Machine Designer.
- **Care:** 10–30 ms latency (set a track delay once); an Aggregate Device to record a mic too; bounces run in real time and need the tab open; time note endings on the audio clock, since Chrome slows hidden tabs' timers.
- **Effort:** about a day.
- **Related:** an **export kit** (kept sounds as one-shot WAVs, one per pad), and an **Audio Unit** (the DSP as one C++ or Rust core, built for WebAssembly and as an AU via JUCE, with the v5 patch format as the contract; spike first).

## Describe a sound: text in, a Foliage patch out

Type something like "a grumbling forest avalanche" and get three musical Foliage sounds that match it: real, editable patches. Rules and word vectors read the prompt, a search finds the sounds, and you steer by ear.

- **Decided (December 2026): fully offline.** Everything runs in the page; no CLAP or language model there; the extra download stays around 20 MB at most.
- **Reading the prompt:** compromise (JS, ~200 KB) for base forms, word roles and "not"; our own rules for "without", "less" and "too" ("not too bright" is a bit less bright, not dark); filler words dropped.
- **Anchors:** a few hundred sound words, each with a **recipe** (allowed Types and Characters, and goals on the axes). The list: the 50 ESC-50 classes, Foliage's own labels (Types, Characters, check-up words like "piercing"), and timbre words. A source a synth can't make (dog, toilet flush) gets a playable reading or is left out.
- **Any other word: fastText vectors,** trimmed to 30–50k words (5–20 MB). Built from word parts, so "grumbly" still gets one. Each word goes to its nearest anchors by cosine similarity; the recipe is their blend. **Catch:** vectors capture association, not sound ("avalanche" sits near "disaster"), so every anchor must be a sound word.
- **The search is an optimization, not a trained model:**
  - **Variables:** the patch's settings, with the Type fixed per search.
  - **Goals:** each anchor sets a target (0–1) and an importance on only the axes it cares about. Words blend by importance-weighted average; unmentioned axes stay free (that's where variety comes from). Negation makes a limit, not a target ("not bright" → brightness ≤ 0.4).
  - **Objective:** render, measure, and score −(weighted squared distance to the goals) − (penalties for broken limits) − (a penalty if the taste judge flags it harsh).
  - **Optimizer:** an evolution strategy, as in CTAG. Start from `rollPatch` rolls within the recipe, mutate with Nudge, keep the best, repeat with smaller rounds. If stuck, grow Nudge's step size ε (default 0.03) and shrink it once scores improve (step-size adaptation, e.g. the 1/5th success rule).
  - **Three results from different niches,** not the top three (near-copies). Your pick settles which reading you meant, and the next search varies it.
  - **Cost:** one render per guess (0.15–0.5 s), so 8 rounds of 20 is about 25–80 s; the best so far plays meanwhile.
  - **Later:** a small model learns your taste from your picks. It's the only judge that can know a favourite (the taste judge scores the presets no better than ordinary rolls).
- **Axes:** each on 0–1 by percentile **within the Type** (a "dark hat" is dark for a hat). Built as the test prompts need them; each new measure tested like roughness was.

  | Axis | Words | Measure | Status |
  |---|---|---|---|
  | Brightness | bright / dark | spectral centroid | measured |
  | Noisiness | noisy, airy / clean | flatness | measured |
  | Roughness | rough, buzzy / smooth | roughness | measured |
  | Weight | heavy, thick / thin | low-band energy | measured |
  | Punch | punchy, sharp / soft | attack and crest | measured |
  | Length | long / short | ring-out | measured |
  | Movement | moving, wobbly / still | flux and pitch wobble | measured |
  | Width | wide / narrow | stereo width | measured |
  | Resonance | ringing, whistly | peakiness | measured |
  | Crackle | crackling, grainy | clicks, transient density | measured |
  | Distance | distant / dry, close | tail against direct sound | tail measured |
  | Pitchedness | tonal / unpitched | the scope detector's score | nearly |
  | Direction | swelling / falling | level or brightness over time | new |
  | Register | deep / high | pitch, or main peak for drums | new |
  | Metallic | metallic, bell, glassy | inharmonicity | new |
  | Hollow | hollow, woody / full | odd against even harmonics | new |
  | Nasal / boxy | nasal, honky / boxy | midrange bumps | new |
  | Pulse rate | pulsing, stuttering | how fast the level wobbles | new |
  | Pitch motion | wailing, diving, siren | pitch glides | new |
  | Decay shape | plucky / sustained | drop after the attack | new |

- **Tabled:** the time budget, what a guess plays (one note or the Type's phrase), how the prompt picks Types, what counts as a different niche.

### A free labelled dataset: each roll's own words, checked with CLAP

Every Randomize roll already knows its words: the four categories (Type, Character, Motion, Quality) and the background picks (drum variant like "conga", FX variants like "shimmer", distortion type, waves). So every roll is a free labelled example, (settings, words), in any quantity, with no rating needed.

- **Prompt words to Foliage's words:** fastText compares the prompt with Foliage's vocabulary ("gloomy" → Dark, "warbly" → Wobble, "clank" → Metallic). For our own words the recipe is simply Randomize with that category, so no hand-written recipe is needed.
- **Seeds:** the search starts from rolls whose words match best.
- **Steering without rendering:** a small model, p(word | settings), trained on millions of free rolls, says how "dark" any settings look. Nudges can lean toward the prompt's words, and only the best candidates get rendered.
- **Catch: a roll's words are what the roller meant, not what came out.** The check-up found Dreamy and Glassy mostly add reverb. So check labels against the sound (a "dark" roll should have a low centroid) and drop or relabel the ones that don't match.
- **CLAP builds the data offline** (Python on the Mac, never shipped): render tens of thousands of rolls (50,000 is about 2 hours), embed each, then:
  - check how true each category word is to its sound;
  - store, for words outside our vocabulary (ESC-50, timbre words), the rolls that match them best. The page ships only those short lists;
  - test Describe's results before you listen.
- **CLAP's limits:** it learned from real recordings, so synth sounds are a bit foreign, and it's weak on fine timbre (12 of 16 timbre words lined up). A second opinion, best for broad words (bell, wind, laser).
- **The model is undecided.**
- **Expected results:** words near Foliage's vocabulary should work well; concrete sources a synth can suggest should often land; metaphors will be hit-and-miss, saved by the three niches and your pick.

### Idea: flow from a Chaos roll to the prompt (diffusion between two distributions)

Instead of noising sounds into Gaussian noise, noise them "until they look like a Chaos roll", and learn the way back, conditioned on text. To make a sound: start from a fresh Chaos roll and denoise it toward the prompt. Diffusing between two arbitrary distributions is a real family: flow matching and rectified flow (Liu et al. 2022, Lipman et al. 2022), stochastic interpolants (Albergo & Vanden-Eijnden), Schrödinger bridges, cold diffusion (Bansal et al. 2022). Check the details before relying on them.

- **Simplest version:** pair a random Chaos roll x₀ with a labelled sound x₁, mix them x_t = (1−t)·x₀ + t·x₁, and train a small network to predict the direction toward x₁ from x_t, t and the label.
- **Why it's good for us:**
  - **Uniqueness comes from the Chaos roll:** in the deterministic version each roll maps to its own result, so different rolls give different sounds that all fit the text.
  - **A built-in "how far" knob:** stop partway (t < 1) for a Chaos roll pulled only partly toward the prompt. That's the guard-not-pull knob.
  - **Minimal change:** optimal-transport pairing (Tong et al. 2023) moves each roll the least it needs, keeping as much of its weirdness as possible.
  - **Free data,** and small: a multilayer perceptron of a few hundred KB.
- **Condition on the measured axes, not the roller's words.** Words would just relearn Randomize ("dark" = what Randomize does for Dark) and inherit the meant-vs-came-out problem. Render and measure each training roll, Chaos rolls included, and label it with its axis percentiles. Then labels are true to the sound, and the pipeline is: prompt → fastText → anchors → axis goals → flow from Chaos rolls → render and score → three sounds.
- **Extrapolation:** a learned flow interpolates well and extrapolates badly. Every single goal is inside 0–1, so the flow never sees "brightness 1.4". What it can see is an unseen *combination* (very metallic + very deep + very noisy), where its answer is unpinned. Chaos rolls in training widen the coverage, and rendering checks every result. The real extrapolation is upstream, from an unanchored word to axis goals (fastText + anchors).
- **Worked example, "eggs sizzling in a frying pan" (predicted, not computed):** sizzling → crackling fire, rain, crackle, noisy (good); frying → crackling fire (good-ish); pan → can opening, metallic (mixed); eggs → hen, rooster (bad: association, not sound). The blend reads very noisy, crackly, bright, sustained, unpitched: a sizzle, which a synth makes well. Fix for "eggs": weight each word by how close it gets to any anchor, so sound verbs carry the prompt and context nouns fade. Measure that with real vectors (fastText wiki-news-300d-1M) before trusting it.
- **Where it fits:** wanted as the main path (December 2026), not only the search's seed generator. Roll Chaos sounds, flow each toward the prompt, play them; render as little as possible. Weirdness knobs: stop early (how far), guidance strength (how hard), per-word strength, and a fresh Chaos roll for a new take. The evolution search becomes an optional polish at most.
- **Labels without rendering:** every roll's own words are free labels, but they're what the roller meant. Correct them with the audit (`data/audit/`): train a small model to predict your blind labels from settings alone, then relabel millions of rolls with it. Fresh Chaos rolls cost nothing, so every training pass draws new starting points for each target, matched to targets by minibatch optimal transport for short, straight paths.
- **Order:** the walk's 0–1 positions (every patch as one fixed-length list), then labels, then this. Labels are open: measured axes (true to the sound, but a 50k-roll render of about 2 hours) or audit-corrected roller words (no rendering beyond the audit).

### First flow test: Chaos to Foliage's words (December 2026)

A rectified flow in walk positions (171 numbers; modulation not covered), from Chaos rolls to Randomize rolls, steered by the roller's own words with guidance 2. 120k of each, 30k steps (20 min on the laptop), no rendering to train. Code and listening page: `data/flow/` (`make.mjs`, `train.py`, `listen.mjs`, `index.html`).

- **A judge reading labels from settings alone** gets Character right 65% of the time on real rolls (chance 9%), Quality 79%, Type 100%, Motion 17% (chance: it lives in the modulation).
- **Flowed leads read as their word:** the judge's P(word) at the end, against real rolls of that word: Warm .58 (.54), Metallic .53 (.70), Hollow .47 (.65), Glassy .40 (.65), Bright .40 (.48), Buzzy .39 (.60), Dark .31 (.49). From near 0 for most words at the Chaos roll. Early stops land in between, as hoped.
- **No collapse:** two flowed Buzzy leads from different Chaos rolls are as far apart as two real Buzzy leads (3.06 vs 3.20; Chaos rolls 5.78).
- **Rendered (6 Chaos rolls × 6 words, at 0, ½, end; none silent or clipped):** the biggest change is "from Chaos to a Randomize lead": darker, smoother, less noisy for every word. The word's own effect is smaller but points the right way: median centroid at the end Warm 640 Hz and Dark 650 Hz, Glassy 1,040, Bright 1,160, Buzzy 1,280, Metallic 1,390 (from about 1,850 for all at the Chaos roll). Bright isn't brighter than Buzzy or Metallic, a sign the roller's words are what's being learned, not the sound.
- **Training:** about 1.1M weights (4 MB). Held-out loss 0.033 vs 0.033 training (no overfitting), against 0.18 for standing still and 0.11 for the average move, so it explains about 80% of each move. Knowing the words lowers the loss only 5% (0.035 with them left free): where a sound is says much more than what it's called. Loss rises toward the end of the path (0.026 → 0.050), where exact details get picked. `learned.py` and `learned.mjs` read it out.
- **What the words push** (500 Chaos rolls, against no word): Buzzy and Gritty switch drive on (47% → 97–100%); Dreamy turns reverb on (53% → 97%) and chorus (34% → 70%); Bright and Glassy open the tone filter (4.9 → 9.1 kHz); Metallic picks foldback (43%) and sync on the oscillators; Warm, Thick and Dark pick soft clip (53–64%). These are Randomize's own recipes, learned back. Almost every word also drops FM from the extra oscillators: guidance pushes toward "a typical roll" as well as toward the word.
- **A path, step by step** (a Chaos roll to a Buzzy lead): numbers glide (filter cutoff 196 → 4,377 Hz, resonance 78 → 22%, sync ratio 14 → 2.4, unison 7 → 1 a voice at a time, the object fading out before it switches off). Choices step through their order: the filter goes comb → bandpass → formant → lowpass, the distortion fuzz → asymmetric. So the order of options matters; a measured order would make those middle stops more sensible.
- **Next:** listen; cover modulation; try audit-corrected labels.

### "They all do the same thing to the sound" (December 2026)

- **Heard on the flat-plain run, and confirmed in positions.** A walk moves about 8.1 from its Chaos roll; 8.08 of that is shared by all ten words, only 0.84 is the word's own. From one Chaos roll, two words land 0.79 apart, while two real leads sit about 5 apart.
- **Why: in Randomize's own rolls, the word is a sliver of the variation.** Two real leads of the same word are as far apart (5.04) as two of different words (5.05). So the flow learns "become a Randomize lead" and adds a small nudge toward the word.
- **Guidance multiplies the word's part** (data/flow/guidance.py, 300 Chaos rolls, 10 words): guidance 1 / 2 / 4 / 6 / 8 / 12 gives word-specific distance 0.52 / 0.89 / 1.55 / 2.27 / 3.09 / 4.61, judge P(word) 0.31 / 0.48 / 0.64 / 0.65 / 0.66 / 0.61, still a lead 0.99–1.00 up to 8, then 0.91. So 4–6 is the useful range; past 8 the judge stops improving and the sound stops being a lead. At 5 some words saturate the judge (Metallic, Wobble, Chaotic about 0.99: likely gaming) while Vibrato and Warm fall.
- **First renders (flowed Buzzy and Chaotic vs real ones, data/flow/measure.*):** the flowed ends of both are rough, loud and unpeaked, keeping part of the Chaos roll's roughness, while real Buzzy and real Chaotic leads differ from each other far more. A shared "flow sound" on top of a small word nudge.
- **Render check (620 renders, flat-plain at guidance 2; data/flow/sample.py, measure.mjs, measure.py; renders in data/checkup/renders/sweep-flowcheck-flat-plain.jsonl).** 20 held-out Chaos rolls walked to 10 words, kept at 90% and the end, against 20 real leads per word, measured like the sweep. As z-scores against all real leads:
  - **The shared "flow sound" is leftover Chaos.** Chaos rolls measure very rough (+3.5), noisy (+4.7) and unpeaked (−1.5). Every flowed end keeps part of that: rougher (+0.4 to +2.4, real about 0), louder (+0.4 to +1.5), less peaked (−0.55 to −1.1). That's what every word has in common.
  - **Tone words move brightness the right way, as far as real rolls do.** Ends: Metallic +0.92, Buzzy +0.35, Bright +0.20, Warm −0.36, Dark −0.46 (real: +0.44, +0.76, +0.15, −0.61, −0.36). Glassy is wrong (+0.31 vs −0.30).
  - **Gaming, confirmed in places.** Metallic scores like real Metallic with the judge (0.70 vs 0.67) but measures as noise (noisiness +3.2, real +0.2). Real Pulse leads pulse in level (+0.88) and spectrum (+0.88); flowed Pulse doesn't (−0.24, +0.39) while the judge gives it 45%.
  - **Randomize's own words barely show in these measures.** An audio-only classifier trained on the real leads gets Character right 18% of the time (chance 17%), Motion 40% (chance 25%). For leads, the words themselves make little measurable difference, so a flow trained on them can't learn much more.
- **Decided: keep walking from Chaos** (it's what makes each sound unique). Instead, **walk past 100%** (data/flow/overshoot.py, paths.py "past", the page's dashed stops). In positions: the word's own share grows 0.86 / 1.0 / 1.5 at 100 / 125 / 200%, the judge holds to 125%, and past 150% results drift from anything Randomize makes (P(lead) 0.81 at 200%).
- **150% sounds cleaner, by ear and by measure** (400 more renders, same 20 Chaos rolls, 180 word × roll pairs heard at every stop; z against real leads, Chaos / 90% / end / 125% / 150%): roughness 3.46 / 1.11 / 1.26 / 1.71 / **0.83**, noisiness 4.67 / 0.79 / 0.53 / 0.42 / **0.41**, hiss above 4 kHz 1.88 / 0.62 / 0.33 / 0.31 / **0.26**, peakiness −1.46 / −1.11 / −0.78 / −0.69 / **−0.54**, loudness 0.53 / 0.66 / 0.62 / 0.40 / **0.28**. Overall distance from an average real lead 8.16 / 3.85 / 3.74 / 3.96 / **3.36** (a real lead: 2.51). So overshooting finishes removing the leftover Chaos the flow stops short of (its steps predict an average direction, so it ends blurred). Notes: 125% is rougher than the end, so the clean-up happens between 125 and 150%; it's lumpy (roughness lower for 56% of pairs, driven by big drops); it's the tone words that clean up (Bright 1.42 → 0.24, Metallic 1.99 → 0.84 with less noise, Glassy 1.35 → 0.64 and now darker like real Glassy), while Wobble and Vibrato get rougher. One render of 400 at 150% was silent. Reflow (retrain on the flow's own paths so they come out straight) might give this at 100%.
- **Where to stop depends on the word** (same renders; distance of each flowed sound's measures to the centre of real leads of that word, 90% / end / 125% / 150%). Tone words are closest at 150%: Buzzy 4.39 / 4.38 / 4.78 / **3.88**, Dark 4.22 / 3.55 / 3.98 / **3.51**, Bright → **3.76**, Metallic → **5.53**, Glassy → **3.30**, Warm → **3.16**, Chaotic → **2.32**. Motion words aren't: Wobble best at the end (**3.50**, 150% 4.54), Vibrato at the end (**3.26**), Pulse at 125% (**4.15**). The judge's peaks disagree (Dark at ½, Glassy at ¾), another sign it's unreliable away from real rolls.
- **Ideas for learning where to stop:** (1) a per-word stop table, from renders like these; (2) a "measure model" (settings → predicted roughness, brightness, movement, trained on the 7,700 renders already measured) to score every step of a walk without rendering, and stop where it best matches the word; (3) **stop each part at its own point**: tone lives in oscillators, filters and effects, motion in modulators and routes, so take the tone tokens from 150% and the modulation from 100%. Positions are already split by part, so this is cheap.
- **Combos** (data/flow/combos.py; page run "flat-plain-combos"): all 66 Character × Motion pairs, joint guidance (all words together minus all free), 4 Chaos rolls, stops ½ to 150%.
- **Bigger fixes to try:** walk from a Randomize roll of another word instead of from Chaos (so the shared part is already done and the whole walk is the word); train with the word's guidance direction weighted up; or condition on the difference between two words.

### Pairing: what the metric pays attention to (December 2026, discussed)

- **Now:** within each batch of 512 + 512, Chaos rolls and Randomize rolls are paired to minimise the total squared distance between their 1,095 positions (Hungarian method), every number weighted the same, labels ignored.
- **Where that distance comes from** (5 paired batches): 34.5% part on/off switches; 34.7% settings of a part that's on in only one of the two; 9.7% settings of parts off in both (inaudible); only 21% from settings audible in both (shape heights 8.6%, choices 5.7%, other settings 6.8%). Per pair, 223 of the 1,095 settings are audible in both. So pairing mostly matches *which parts are switched on*, and barely how the sounding parts compare.
- **Better metrics to try:** count a part's settings only where it sounds in both (switches carry the on/off difference); weight each setting by how much it changes the sound (the step-sensitivity sweep measured exactly this); choices as same/different rather than slice distance; slot-order-free (part matching, in the token run); add a label term so pairs are formed within a word (conditional OT); later, distance on predicted audio.
- **Built: audible pairing** (`data/flow/weights.mjs` → `out/metric.json`, `data/flow/metric.py`, `train.py ... flat audible`). Squared distance in the sweep's units: settings of parts on in both, weighted by the sweep; a part on in only one costs its measured off cost; choices cost the sweep's switch cost; routes compare amount × similarity of target, source and via. Pairing by it cuts the audible distance per pair 27% (3.95 → 2.89) and raises the plain one (92.9 → 105.2).
- **Result (run flat-audible, 30k steps, held-out loss .0194; render check 20 rolls × 10 words, z against real leads):**

  | run | stop | roughness | noise | loudness | distance to real |
  |---|---|---|---|---|---|
  | plain | end | 1.26 | .49 | .59 | 3.72 |
  | plain | 150% | .83 | .41 | .28 | 3.37 |
  | audible | end | 1.12 | .51 | .11 | 3.62 |
  | audible | 125% | 1.08 | .52 | .09 | 3.61 |
  | audible | 150% | 1.18 | .31 | .03 | 3.62 |

  (Chaos 8.08; a real lead is 2.65 from the average real lead.) The end is a little cleaner and no longer too loud; the judge scores barely moved. The lift from walking past the end is gone: 100%, 125% and 150% now measure the same, as heard. But plain's 150% is still the closest to real leads, and roughness stays about 1 sd above them, so leftover Chaos remains. Word separation by audio didn't improve.

### How good is the judge? (December 2026, data/flow/judgecheck.*)

- **On Randomize's own rolls: good and honest.** Held out: Character 61% right (top-2 81%; chance 10%), Motion 82%, Quality 79%, Density 56%. Well calibrated (when it says 70%, it's right about 65–70%). Its mistakes are sensible pairs: Dark↔Warm, Neutral↔Bright, Subtle↔Still, Chaotic↔Vibrato.
- **On the check-up's sounds (older roller, your ratings): weaker, and blind to your ears.** Top pick is the word for only 43% of the Character sounds you rated Good (Dark 23%, Neutral 22%, Glassy 70%, Dreamy 69%). It barely tells Good from Bad (P(word) .40 vs .33), but only 59 sounds were rated Bad, so this says little either way.
- **Against measured audio (6,653 sweep renders, Spearman within Type): it follows brightness, not motion.** P(Bright) vs centroid +0.36, P(Dark) −0.53, P(Warm) −0.42, P(Buzzy) vs roughness +0.43: as close to the audio as the rolled word itself, or closer (the word: +0.61, −0.37, −0.30, −0.10). Motion words don't follow the held-note measures (|ρ| ≤ 0.3, some the wrong way), but neither do the rolled words, so the measures miss motion, not only the judge.
- **So:** a flow score means "looks like what Randomize calls this word", trustworthy for tone, unverified for motion, and not yet a stand-in for your ears. Untested: whether the flow games it (pushes settings the judge rewards without changing the sound); rendering the flowed results and measuring them is the check.

### Flow, next design: parts as tokens, low-rank add-ons (December 2026, discussed)

- **Parts as tokens.** A patch as 39 tokens instead of one 1,095-number list: 1 global (voice, filters, noise, object, effects), 8 oscillators (48 numbers each, shape heights included), 8 LFOs, 6 envelopes, 16 routes. One shared encoder and decoder per kind, a few attention layers between, a small slot-number tag on each token. About 1M weights instead of 6M, and what makes a good oscillator is learned once from all 8 slots (osc 8 is on in only about 10% of leads).
- **Routes as links.** A route points at the tokens it joins (LFO 3 → osc 5's pitch), which attention handles naturally. Motion lives here.
- **Matching parts inside each pair** (optimal transport one level down): the Chaos roll's saw goes to the target's saw, whatever their slots, with routes and modulator ids rewritten to match. Shorter, straighter paths; the flow keeps what the Chaos roll already has instead of morphing a sine into a saw. A separate switch, so its effect can be measured on its own. **Decided: match parts.** How: after pairing patches, match each kind's slots between the two (oscillators 8×8, LFOs 8×8, envelopes 6×6, routes 16×16) by the Hungarian method on their numbers, and reorder the Chaos roll's slots to fit; then rewrite every choice that names a slot (route sources, targets and vias) through the same reordering. Reordering slots doesn't change the sound, so the start is still the same Chaos roll. Pairing whole patches could use slot-order-free summaries, so it isn't fooled by slot order either.
- **Factoring (W ≈ A·B) matters less once weights are shared.** PCA of the positions: Randomize rolls need 102 / 268 / 456 directions for 90 / 99 / 99.9% of their variance, Chaos rolls 311 / 602 / 901 (of 1,095). So the side that predicts moves toward Randomize is low-rank; the side that reads Chaos rolls isn't.
- **LoRA add-ons for your ears.** Freeze the flow trained on the roller's words; train rank-8 add-ons on the audit's labels (about 1–2% of the weights). Fixes "Bright isn't brighter" without disturbing the base, can be switched on and off, and more than one can exist (audit, your picks).
- **New words as new vectors** (textual inversion): each word is already a 64-number vector the flow reads. A new word ("bee") learns only its own vector from a handful of picked sounds, starting from where fastText or MiniLM puts it.
- **Test plan:** train the token model next to the flat one on the same data; compare held-out loss, the judge along paths, variety, and the same Chaos rolls by ear. Then part matching on and off.

### Test: prompt words to Foliage's words (December 2026)

How would a prompt word land if written as a weighted mix of Foliage's own 53 words (Types, Characters, Motions, Qualities, Densities, FX variants, distortion types, waves)? Ten prompts, two embedding models, two ways to weigh: **sharpened** (softmax of cosine similarity, temperature 0.05) and **blend** (the non-negative mix of Foliage word vectors that best rebuilds the prompt). Script and full output: `data/words/`.

- **fastText:** wiki-news-300d-1M (682 MB zipped, no subword data, so made-up words only work if they're in its 1M-word list). Two-word names ("noise wash", "dark rumble") became hubs that showed up near the top for everything. Removing the direction all common words share (the mean and the top 3 principal components) fixed most of it.
- **MiniLM** (all-MiniLM-L6-v2, a small sentence model that was already on the machine): it embeds phrases whole and splits unknown words into pieces.

| Prompt | MiniLM (sharpened) | fastText (sharpened) | Better |
|---|---|---|---|
| bee | Buzzy .70, Fuzz .09, Drone .05 | Swarm .75, Drone .15 | MiniLM: fastText's answer is insect association (a drone is a male bee) |
| angry bee | Buzzy .40, Fuzz .12, Drone .09, Wobble .04 | Swarm .78, Drone .08 | MiniLM: "angry" adds movement; in fastText it barely registers |
| buzzing | Buzzy .98 | Buzzy .79, Swarm .07 | Both |
| thunder | dark rumble .35, wind .15, Chaotic .10 | dark rumble .64, wind .07 | Both |
| rain | wind .60, Dark .19 | wind .86 | Both |
| whine | Wobble .33, Fuzz .25 | noise wash .26, Fuzz .13 | MiniLM: fastText reads whine as complaining (moan, whinge) |
| church bell | Buzzy .15, Piercing .12, Sine .09, Hollow .07 | Square .28, Hollow .14 | Neither: fastText's Square is the church square |
| grumbly | Gritty .21, Pluck .11 | Buzzy .60, Foldback .16 | Both partly; fastText gets there through grumpy, grouchy |
| siren | Buzzy .21, dark rumble .16 | noise wash .15, wind .10, Piercing .08 | fastText, a little (its blend has Piercing + Vibrato) |
| mosquito | wind .27, Drone .14, Bass .07 | Swarm .41, Metallic .09, Bass .06 | Neither: a mosquito is a thin, high whine, not bass |

- **MiniLM came out ahead,** about 4 good, 4 partial, 2 wrong against fastText's 3, 3, 4. Small test, one judge (me); the tally is a lean, not a verdict.
- **Neither knows what things sound like.** Both work when the word's meaning is a sound (buzzing, thunder, rain) and fail when it names a thing (mosquito, church bell) or has another meaning (whine). The vectors know what words are *about*.
- **So the flow shouldn't get the vectors straight.** Between the prompt and the flow's condition goes a layer of **sound words with recipes**: Foliage's own names each described by a few sound words (Buzzy = buzz, hum, drone; Wind = whoosh, breath), plus common sources ("mosquito" = thin, high, buzzy, wobbly). The embedding then only finds the nearest sound word, which is the part it's good at. Same lesson as the "eggs" example above.
- **The blend beats the sharpened weights as the flow's input:** a few words with real shares ("angry bee" = Buzzy .25, Swarm .14, Drone .13, Wobble .12) instead of one winner, so each word can pull on its own (composable guidance).
- **Size:** MiniLM run in the page (transformers.js, 8-bit) is about 23 MB, just over the 20 MB budget, but it handles any word or phrase. A cheaper option is a lookup table: MiniLM vectors for 50k words, 8-bit, about 19 MB, the same kind of download as fastText. It would lose whole-phrase reading and made-up words.
- **Next:** write the sound-word layer for the test prompts, then rerun this with the prompt landing on sound words instead of Foliage's names.

### Prior work

- [CTAG](https://arxiv.org/abs/2406.00294) (ICML 2024), the closest: a 78-setting synth searched by an evolution strategy with CLAP scoring, on concrete-source prompts (ESC-50, AudioSet). Listeners named its sounds about as well as direct audio generation (56% vs 59.5%) and found them more artistic. Its sounds are abstract and every prompt is a fresh search.
- [SynthScribe](https://arxiv.org/abs/2312.04690) searches patch libraries with CLAP; [Text2FX](https://arxiv.org/abs/2409.18847) maps text to effect settings.
- [Deng, Pardo & Pappas 2025](https://arxiv.org/abs/2510.14249): LAION-CLAP matches human timbre words best, 12 of 16 the right way.
- [Peter et al. 2023](https://arxiv.org/abs/2401.02979): word vectors on piano words; everyday meanings leak in.
- None combines rules, word vectors, rounds, your picks and the roller's own words, or tries metaphorical prompts.
- **A research question along the way:** do sound words close in fastText also sound close in the measures (representational similarity analysis)? If so, a mapping could partly write the recipes.

### Done so far, and the road

1. **Sound check-up:** 1,195 Randomize sounds rated; its fixes lowered the rating model's "not good" from 36% to 35% (54% to 51% for pitched sounds). Keepers and named sounds became the presets. See `data/checkup/`.
2. **`patchToSound`** (`src/lib/patchSound.js`): a patch becomes what the engine plays, with no UI.
3. **Batch renderer** (`src/audio/batch.js`): ~150 ms per one-note audition, ~0.5 s for a phrase with measures.
4. **Measures and judges** (`src/audio/measures.js`, `src/lib/judges.js`): the check-up's measures plus roughness, timbre-word scores, and the taste judge (a filter for harsh sounds, not a picker).
5. **Nudge** (`nudgePatch`): small changes that keep the Type, layers and routes, and respect locks. At the app's amount (0.6) about 30 presses add up to one re-roll. Being redesigned as a walk (below).

Next, in order:

6. **Test prompts:** 30–50 real ones ("angry bee", "underwater church bell"), the test set for everything after.
7. **Anchors and recipes,** plus the new axes' measures the prompts need.
8. **Reading the prompt:** compromise, negation rules and fastText; check size and how the test prompts land.
9. **The search:** rolls to three results in different niches.
10. **The Describe UI:** a prompt box, the best sound so far plays after round 1, pick one of three.
11. **Learning from your picks.**

## Nudge as a walk

A redesign of Nudge that replaces its rules with one operation. Design: `docs/nudge/nudge-walk.tex`. Current method's math: `docs/nudge/nudge-math.tex`. Drift test: `data/nudge/`.

**Why:** the drift test (10 sounds, 500 presses, three amounts) found settings drift toward the middle of their sliders (so effects grow heavier the longer you nudge), pile up at the range ends (clamping), and octave settings at 0 never leave it (noise level stuck in 13 of 50 chains at 0.9). About 40 settings have hand-set reaches, choices have their own rule, and nothing can switch on or off.

**The idea:** a sound is a point in a box. Each press moves every free coordinate a small normal step, bounces off the walls, and reads the sound back out.

- **Every setting has a hidden position in [0, 1]** through one map `g` (linear, log, or log with a floor at 0). Whole numbers are rounded on read-out; categories are read through an ordering of their options.
- **A press:** each unlocked coordinate in a section that's on moves with a 50% chance, by ε·Z, Z a standard normal, bouncing off the walls.
- **On and off are part of the same walk.** Every part has a presence coordinate on [−d, 1] (its mix, level, amount or depth, with 0 meaning no effect). It's on exactly when that's above 0, so it comes in and goes out silently. The off stretch walks slower (c·ε), and off parts keep walking in the background. Big section switches never change.
- **Randomize, Chaos and loading a sound restart the walk;** off parts start at −d. Hidden positions live in the undo history.
- **ε is a dial,** log scale 0.01–0.09, default 0.03.
- **Each part's d** comes from how often Randomize uses it for the Type (ρ): presses to appear T = T₀(1 − ρ)/ρ, and d = c·ε₀·√(T/2). Parts Randomize never uses never appear.
- **Built (December 2026): the positions, every setting.** `src/lib/walk/positions.js` turns a patch into 3,097 numbers and back, every setting the same way: one number walking in a box. Numbers use a linear or log map (61 log); 189 choices are cut into equal slices, one per option in a fixed order; parts are on exactly when their presence is above 0. Lists become slots: 8 LFOs, 6 envelopes, 16 routes (a route's amount is a depth, its share of the target's range and its presence, plus a sign; a new target keeps the share). Each of the 22 drawn shapes (8 Draw waves, 8 LFO waves, 6 curve envelopes) is its line type, its end heights, and 30 point slots with a switch, x, y and bend: 2,728 of the 3,097 numbers. Left alone: the labels, the name, the section switches. Each part's use per Type is in `partUse.json` (`data/walk/partUse.mjs`). Tests: every roll reads back as itself (modulation and shapes included), any point in the box saves and loads as it is. Filters are plain switches until each type has an "open" direction. The press itself (step, bounce) isn't built.

**Open questions:**

- **Each part's "no effect" value:** unclear for band-pass, formant and comb filters, and for LFOs and envelopes. Alternative: a hidden dry/wet mix on every part (an engine change; can cancel frequencies).
- **Category orderings,** or a graph of which options sound close, measured with the renderer, including where a new LFO or envelope routes.
- **Equal steps should sound equal.** 3% of cutoff is easy to hear, 3% of chorus depth isn't. Plan in `docs/nudge/nudge-metric.tex`: choose a sound distance with an odd-one-out listening test, measure each slider's audible length, and remap sliders. Still to decide: every slider equally explorable or every step equally audible; one set of maps or separate ones for drums and pitched sounds.
- **Ear safety:** each press needs the same resonance-at-high-cutoff guard as Randomize and Chaos.
- **Smaller:** a sound with more parts on moves more per press unless ε scales with how many move; identical-looking sounds can behave differently because of hidden positions.
- **Tuning:** c (0.5), T₀ (30 presses), the dial's range.

**Build order:** settle the "no effect" values and orderings → build the walk in Node beside `nudgePatch` and run the drift test (movement per press, how soon parts appear and whether silently, the taste judge over long walks) → put it in the app (dial, undo history, restarts).

**Maybe later: a learned model as a guard, not a pull.** A small diffusion model on the settings (not audio) would add a pull toward plausible sounds (Langevin dynamics: u′ = u + ½ε²·∇log p(u) + ε·Z). But a pull toward what it learned is a pull toward the typical, and the data can't fix that: rolls are unlimited but just teach Randomize, rated sounds are only ~2,350, Chaos has no labels, and the taste judge is weak (within-Type AUC 0.67). So use learning only to push away from clearly bad places (harsh, silent, unsafe, rated Bad), which needs far less data; uniqueness comes from the walk. A no-training alternative for Describe's search: **propose and pick** (render a few candidate nudges, drop flagged ones, keep the one most different from recent ones). The walk and the hearing-based coordinates are the core.

**Prior work to read:**

- Esling et al., [Universal Audio Synthesizer Control with Normalizing Flows](https://arxiv.org/abs/1907.00971) (DAFx 2019), the Flow Synthesizer: a sound space mapped to a synth's parameters. Closest overall.
- Le Vaillant & Dutoit, [Latent Space Interpolation of Synthesizer Parameters Using Timbre-Regularized Auto-Encoders](https://orbi.umons.ac.be/bitstream/20.500.12907/49507/1/taslp24_accepted.pdf) (TASLP 2024): even-sounding moves between presets, with mixed discrete and continuous settings.
- Esling, Chemla-Romeu-Santos & Bitton, [Generative timbre spaces](https://arxiv.org/abs/1805.08501) (DAFx 2018): distances shaped by human dissimilarity ratings, the precedent for the listening test.
- Dahlstedt, [Interactive Evolution as a Tool for Sound Generation](https://research.chalmers.se/en/publication/59128) (ICMC 2001), MutaSynth: exploring big parameter spaces by mutation, the precedent for Nudge.
- Huang, Duvenaud et al., [Active Learning of Intuitive Control Knobs for Synthesizers](https://kgajos.seas.harvard.edu/papers/huang14knobs.pdf) (IUI 2014): learning from a listener with little data.
- [DDSynth-RL](https://arxiv.org/pdf/2608.03032) (2026): discrete diffusion on synth parameters, for recovering a sound's settings.
- None seemed to do a random walk on audibility-rescaled settings with on/off inside the walk.

## Sound fixes to listen for

Left open by the check-up:

- Industrial leads may be too dark; check drone Vibrato and Pulse risers.
- Dreamy and Glassy mostly add reverb; they should change the source.
- Bright barely touches FX.
- Layered risers.
- Short drums (the tick hat) read quiet: calibrate by peak as well as loudness.
- Watch for smear (reverb + vibrato + detune) on leads.
- The new bongo is untested.
- Chaos wasn't part of the check-up.

## Smaller ideas and to-dos

- Confirm the WAV export (30 roots + Zone per File + automap) plays the right notes in Logic.
- More automated tests: `sanitizeModulation`, the WAV export's root keys.
- The scope reads bright waves above ~3.5 kHz an octave low (period under ~13 samples).
- Split voice handling into `src/audio/voices.js`.
- A hold stage on the envelopes (a format change: version bump).
- MIDI keyboard input (comes with the Logic live link).
- Record what you play to a WAV file.
- An arpeggiator.
- Hosting it publicly: free, maybe ads later.
