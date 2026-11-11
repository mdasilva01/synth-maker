# Ideas for Foliage

A running list of ideas for later. Each one is a sketch, not a decision.

## Sound Tree: the patch drawn as a tree

The idea: show the whole sound as a tree.

- **Branches** are the sound sources: each oscillator, noise, the sampler, the object (modal).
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
- At the end, all ten sounds export as one Logic SoundFont pack.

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

## Smaller ideas and to-dos

- Test the SoundFont export in Logic properly.
- A built-in library of starter sounds.
- Automated tests: the patch file, the SoundFont writer, `sanitizeModulation`.
- Move Randomize and Chaos out of `App.jsx` into `src/lib/randomize.js`.
- Split voice handling into `src/audio/voices.js`.
- Envelope curve shapes and a hold stage.
- MIDI keyboard input.
- Record what you play to a WAV file.
- An arpeggiator.
- Hosting it publicly: free, maybe ads later.
