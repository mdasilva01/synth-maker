# Sampler: design options

Foliage's sampler would turn a recording you load or record into a sound you can play on the keys and shape with everything the synth already has. This note lays out the choices to make, with how other synths and DAWs handle each one. Nothing here is built yet.

## Status

Version 1 is built: the Sample section, file loading and resampling, region and frames, the three cut methods, Mono/Left/Right/Stereo, Reverse, Even out (normalize), Trim, Level, Position and Octave, plus Randomize/Chaos, the lock, Math mode, and saving as a zip. Fades and loop points were left out because a wavetable has no playback timeline for them to act on. Granular is not built.

## Decisions so far

- **Where:** a new source next to Noise and Object, with an On/Off switch (option A).
- **Input:** drop or pick a file, and resample the synth itself. Stereo to be worked out (see the discussion below). There will be a maximum length.
- **Main mode:** the audio becomes a **wavetable**. You pick which part of the recording, and how many frames, become the table. Granular is still open for discussion. Classic, One-shot and Slice are not planned.
- **Pitch:** repitch.
- **Editing:** start/end, fades, loop, reverse, normalize, gain, auto-trim.
- **Randomize and Chaos:** they never replace or remove your audio. Switching the source off is allowed.
- **Cutting audio into frames:** offer all three methods.
  - **Pitch-cut:** one exact cycle at the detected pitch. Clean and tonal.
  - **Fixed chunk:** the same number of samples each time. Gritty; works on anything.
  - **Spectral:** keeps only each moment's tone colour. Smooth and vowel-like.
- **Modulation:** wavetable mode uses the existing Table position target to move through the recording, so it needs no new targets.
- **Proposed, not yet confirmed:**
  - **Stereo:** a choice on load: Mono mix, Left, Right, or Stereo (two tables, 2× cost).
  - **Limits:** files up to about 60 s, a selected region up to about 20 s, 64 frames by default and 128 at most.
- **Randomize and Chaos with the sampler:** they may move the selected region and frame count only when the Sample source is unlocked. Locked, they leave it exactly as it is.
- **Still open:** granular as a later second mode.

## How others do it (short tour)

| Product | Approach | What's worth borrowing |
|---|---|---|
| **Ableton Simpler** | One sample, three modes: **Classic** (pitched, loops while held), **One-Shot** (plays to the end, ignores release), **Slice** (chops at transients, one slice per key). Warp keeps timing when pitch changes. | The three-mode split is the clearest mental model there is. |
| **Ableton Sampler** | Multisample instrument: zones by key and velocity, crossfades. | Overkill for us; the velocity-zone idea is worth a later look. |
| **Logic Quick Sampler** | Classic / One Shot / Slice / **Recorder** mode (record straight into it). Auto-detects root note, auto-trims silence, "Optimize" finds loop points. | Auto root detection and auto-trim make it feel instant. |
| **Serum / Vital** | Load audio and **convert it into a wavetable** (cut into single-cycle frames). Vital can also play it as a raw sample oscillator. | We already have a wavetable engine, so this is a cheap, very "us" feature. |
| **Bitwig Sampler** | Playback modes Repitch / Stretch / Cycles; a granular-ish freeze. | Repitch vs. Stretch as a simple toggle. |
| **Granulator / Portal-style** | Plays tiny overlapping grains from a position you scan through: turns any sound into pads and textures. | Great with the Randomize/Chaos idea; heavier to build. |
| **FL Slicer / Edison** | Slice a loop and play slices from keys or a pattern. | Our 8 keys + Auto-play map neatly onto 8 slices. |

## Decisions to make

### 1. Where it lives
- **A. A new source in the Oscillators area**, next to Noise and Object ("Sample"). Mixes with oscillators; everything after it (envelope, filter, drive, effects, modulation, Math mode, Export) just works. *Recommended.*
- **B. A separate mode/tab** that replaces the oscillators. Cleaner screen, but duplicates controls and splits the app in two.

### 2. Getting sound in
- **Drop or pick a file** (wav, mp3, m4a, ogg: whatever the browser decodes).
- **Record from the mic** with a big record button and a level meter (Logic's Recorder mode).
- **Resample the synth itself**: record what Foliage just played and use it as a source. Classic sound-design trick, nearly free for us since we already render notes offline.
- **A few built-in samples** (a vocal "ah", a pluck, a field recording) so the feature works before anyone uploads anything.
- Limits to decide: maximum length (suggest 20–30 s), mono vs. stereo (suggest mono to start).

### 3. Playback modes (pick a starting set)
- **Classic**: pitched by the key you play; sustains (optionally loops) while held. The default.
- **One-shot**: plays through once whatever you do; for drums and hits.
- **Slice**: chops the sample at hits (transients) or in equal parts; slices land on keys 1–8 and Auto-play plays them as a beat.
- **To wavetable**: cut the sample into frames and play it as a Table oscillator; Position scans through it. Reuses our wavetable engine and band-limiting.
- **Granular / texture** (later): grains from a moving position; pads from anything.

### 4. Pitch and time
- **Root note**: auto-detect (we can analyse pitch in the browser), with a manual override. Every key is then pitched relative to it.
- **Repitch vs. stretch**: repitch (speed changes with pitch, like a tape: simple, cheap, sounds "real") vs. stretch (keeps length; costlier, can sound smeary). *Suggest repitch first.*
- **Fine tune** in cents, like the oscillators.

### 5. Editing
- Start and end handles on a waveform view, with fade in/out.
- Loop region with a crossfade (so loops don't click), forward or back-and-forth.
- Reverse, normalize, gain.
- Auto-trim silence on load.

### 6. Modulation targets
- **Sample start** (velocity → start makes harder hits snappier), **loop position**, and **slice/grain position**, alongside the existing Pitch, Filter and Volume targets.

### 7. Randomize and Chaos
- Never swap the user's audio; instead randomize start, loop, slice order, reverse, or the processing around it.
- A lock on the sample itself, like the section locks.

### 8. Saving and sharing
- **Patch JSON** can't carry audio well. Options: (a) embed the audio inside the JSON (simple, files get big); (b) save as a **zip with the wav + JSON**. Import already understands zips, so (b) fits best.
- **Export** to Logic already renders notes, so sampled sounds export automatically.
- Reminder that uploaded audio stays in the browser; nothing is sent anywhere.

### 9. Math mode
- Show the sample as a source line ("sample at 1.5× speed for D4, from 0.12 s, looping 0.4–0.9 s"), with the same graphs as everything else.

## A suggested first version
1. A **Sample** source in the Oscillators area: drop/pick a file or record from the mic.
2. **Classic** and **One-shot** modes, auto root note, repitch, start/end/loop with crossfade, reverse.
3. Sample start as a modulation target.
4. Saving as a zip.

Then **To wavetable** and **Slice** as the next two steps, and granular last.

## Questions for you
- Recording from the mic in version 1, or files only?
- Is "To wavetable" exciting enough to move earlier?
- One sample per sound, or a few (e.g. one per oscillator slot)?
- Should Auto-play use slices as a drum machine when in Slice mode?
