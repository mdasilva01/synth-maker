import { shaperDivisions } from "./shapes.js";

// A note-length id as words for rate and time tips: "1/8D" → "dotted 1/8
// note", "1/4" → "1/4 note", "2/1" → "2 bars".
const divisionName = (id) => {
  const label = typeof id === "string" ? shaperDivisions[id]?.label : null;
  if (!label) return null;
  const match = label.match(/^(1\/\d+)(?: (dotted|triplet))?$/);
  return match ? `${match[2] ? `${match[2]} ` : ""}${match[1]} note` : label;
};
// What every control does to the sound, in plain words for someone new to
// synths. Each entry has:
//   title      the control's name
//   short      what it does, in a sentence or two
//   now(v)     optional: what the current setting v means, in words
//   interacts  optional: how it works with other controls
//   choices    for choice groups, one line per option
// The info popover (hover about a second, or tap) shows all of it. Each idea
// is explained in one place only; other entries point to it in a few words.

// A number with up to `decimals` places, without trailing zeros (2.50 → 2.5,
// but 500 stays 500).
const n = (value, decimals = 2) => {
  if (!Number.isFinite(Number(value))) return String(value);
  const text = Number(value).toFixed(decimals);
  return text.includes(".") ? text.replace(/\.?0+$/, "") : text;
};
const hz = (value) => (value >= 1000 ? `${n(value / 1000, 1)} kHz` : `${n(value, 0)} Hz`);
const seconds = (value) => (value < 1 ? `${n(value * 1000, 0)} ms` : `${n(value, 2)} s`);
const percent = (value) => `${n(value * 100, 0)}%`;

export const explanations = {
  // --- Groups ----------------------------------------------------------------
  sources: {
    title: "Sources",
    short: "Everything that makes sound: Oscillators, Noise, Object and Sample. They are mixed together, then shaped and processed by the groups below.",
    interacts:
      "Every group and section has an On/Off switch (its small light glows when on) and a padlock. Off silences or skips it but keeps its settings for later; locked, Randomize and Chaos leave it alone.",
  },
  shaping: {
    title: "Shaping",
    short: "Voice, Filter and Modulation: how each note fades in and out, which parts of its tone you hear, and what moves while it plays.",
    interacts: "Switched off, notes start and stop instantly, play unfiltered and stop moving.",
  },
  effects: {
    title: "Effects",
    short: "Processing after the basic sound. Drive, Crush and Ring mod change each note's tone; Chorus, Delay and Reverb are shared by all notes, in that order; Dynamics works on the final mix.",
    interacts: "Switched off, every effect is skipped and their settings are kept for later.",
  },

  // --- Sections --------------------------------------------------------------
  oscillators: {
    title: "Oscillators",
    short: "The main tone generators: up to 8, added together. Each plays the note you press with its own wave, tuning and level. Add one with + Oscillator.",
    interacts: "Everything in Shaping and Effects works on the mix of all the sources (Oscillators, Noise, Object and Sample), not on each one separately.",
  },
  osc: {
    title: "Oscillator",
    short: "One tone generator. It plays the note you press, moved by its own Octave and Detune.",
    interacts: "Each has its own On/Off and padlock; the × removes it, and the ones below are renumbered.",
  },
  noise: {
    title: "Noise",
    short: "A hiss, like radio static, mixed in with the other sources. Filtered, it becomes breath, air, grit, or the rattle of a snare drum.",
    interacts: "It has its own On/Off; Snap still plays with it off.",
  },
  object: {
    title: "Object",
    short: "A simulated physical object (a wooden bar, metal plate, drum skin, bell or string), struck like a mallet hitting it.",
    interacts: "Click the object in the 3D view to strike it and hear it on its own.",
  },
  sample: {
    title: "Sample",
    short: "Turns a recording into a wavetable you can play on the keys: a file you load, or the synth itself recorded (Resample plays your Key at its Oct for a moment). The Region you pick is cut into a stack of wave shapes, and Position moves through them.",
    interacts:
      "Routes to Table position move through the recording while a note plays. The recording isn't stored in the patch itself: saving the patch writes it alongside, in a zip. Reset keeps it loaded but switched off.",
  },
  voice: {
    title: "Voice",
    short: "How each note fades in, holds and fades out, and whether notes can overlap or slide into each other.",
    interacts: "Switched off, notes start and stop instantly and always play as Poly.",
  },
  filter: {
    title: "Filter",
    short: "Removes or boosts parts of the sound, from the deep lows to the bright highs. It is the main way to make a sound darker, brighter, thinner or more voice-like.",
    interacts:
      "Both filters follow the keys: higher notes open them a little more, so they don't sound dull. Filter envelope adds an envelope in Modulation that sweeps Filter 1's cutoff with each note.",
  },
  filter1: {
    title: "Filter 1",
    short: "The main filter, with its own On/Off. Off, the sound passes through it untouched.",
    interacts: "Filter 2 still works with Filter 1 off.",
  },
  filter2: {
    title: "Filter 2",
    short: "A second filter, with its own On/Off. It can run after Filter 1 or beside it (see Routing).",
    interacts: "A common use is a Highpass that removes muddy lows without changing Filter 1's character.",
  },
  modulation: {
    title: "Modulation",
    short: "Things that move other settings automatically while you play: repeating wobbles (LFOs) and one-shot sweeps (envelopes), connected to settings by routes.",
    interacts: "A wobble or sweep does nothing until a route connects it to a setting. Switched off, all routes stop but are kept.",
  },
  lfo: {
    title: "LFO",
    short: "A slow, repeating wobble. Routed to a setting, it makes that setting rise and fall over and over: vibrato, wah-wah, tremolo or slow sweeps. Up to 8.",
    interacts: "It runs in time with the BPM, and every note's wobble moves together rather than restarting.",
  },
  env: {
    title: "Envelope",
    short: "A one-time movement that starts with each note, like a quick rise and fall. Routed to a setting, it sweeps that setting every time you play. Up to 6.",
    interacts: "Routed to Filter 1 it makes the classic 'opening' synth pluck; routed to Pitch it makes the falling pitch of a kick drum.",
  },
  routes: {
    title: "Routes",
    short: "Connections, up to 16. Each one links a source that moves (an LFO, an envelope, how hard you play, which note, or chance) to a setting it moves, by an amount you choose.",
    interacts: "Several routes on the same setting add together.",
  },
  ott: {
    title: "Dynamics (OTT)",
    short: "Makes quiet details louder and loud peaks quieter, separately for the lows, mids and highs. The result is a loud, dense, bright sound.",
    interacts: "It works on the final mix, so it also brings up hiss, echoes and reverb tails.",
  },
  drive: {
    title: "Drive",
    short: "Distortion. It overloads the sound on purpose, flattening its peaks, which adds grit, warmth or fuzz.",
    interacts: "It comes after the filter, so a strong filter peak (high Res) screams. Tone softens harsh results.",
  },
  crush: {
    title: "Crush",
    short: "Makes the sound lower quality on purpose, like old video game consoles and samplers: crunchy, gritty and digital.",
    interacts: "Bit depth and Rate drop work separately; either one alone is enough for a lo-fi edge.",
  },
  ring: {
    title: "Ring mod",
    short: "Combines the sound with a hidden tone that follows the note, creating metallic, bell-like and robotic overtones.",
    interacts: "It works on each note separately, so the notes of a chord don't clash with each other's hidden tones.",
  },
  chorus: {
    title: "Chorus",
    short: "Mixes in a copy of the sound that wavers slightly in pitch, like several instruments playing together. It thickens and widens the sound.",
    interacts: "Chords shimmer together as one.",
  },
  delay: {
    title: "Delay",
    short: "Echoes: the sound repeats after a short gap, each repeat a bit quieter.",
    interacts: "It comes after Chorus and before Reverb, so the echoes get the room sound too.",
  },
  reverb: {
    title: "Reverb",
    short: "The sound of a space, like a room or a hall: thousands of tiny echoes that blend into a smooth tail.",
    interacts: "It is the last effect, so it also catches the chorus and the echoes.",
  },

  // --- Oscillator controls -------------------------------------------------
  oscWave: {
    title: "Wave",
    short: "The basic shape of the tone. Smooth shapes sound soft and pure; sharp-edged shapes sound bright and buzzy.",
    interacts: "Bright waves (Saw, Square) give the filter more to work with. A Sine is so pure the filter has little to remove.",
    choices: {
      sine: "Sine: the purest tone, soft and round. Great for deep sub-bass.",
      saw: "Saw: the brightest and buzziest. The classic synth sound for leads, basses and strings.",
      square: "Square: hollow and woody, a bit like a clarinet.",
      triangle: "Triangle: soft and gentle, close to a sine, a bit like a flute.",
      draw: "Draw: a shape you draw yourself.",
      table: "Table: a set of shapes that Position moves through, so the tone can change as it plays.",
    },
  },
  tableKind: {
    title: "Table",
    short: "Which set of wave shapes this oscillator moves through.",
    choices: {
      harmonics: "Sine → Saw: from a soft, pure tone to a full, bright buzz.",
      pulse: "Pulse width: a hollow square narrowing to a thin, nasal buzz.",
      vowel: "Vowels: sings 'ah', 'eh', 'ee', 'oh', 'oo' as Position moves.",
      fm: "FM depth: from clean to clangy and metallic.",
      sync: "Sync sweep: a tearing, vocal lead sound that gets sharper.",
      fold: "Wavefold: a smooth tone folded over on itself, getting brighter and more complex.",
      oddEven: "Odd → Even: from hollow to fuller, as different overtones take turns.",
      pair: "Morph pair: the two waves this oscillator used to blend between.",
    },
  },
  tablePosition: {
    title: "Position",
    short: "Where in the table of wave shapes you are, from the first shape (0) to the last (1). In between, neighbouring shapes blend smoothly. You can also drag the bright line in the 3D view.",
    now: (v) => `Now: ${percent(v)} of the way through the table.`,
    interacts: "Routes to Table position add to this, to move through the table while a note plays. High notes stay clean at every position.",
  },
  octave: {
    title: "Octave",
    short: "Moves this source up or down by whole octaves (the same note, higher or lower). −1 adds weight underneath; +1 adds shine on top.",
    now: (v) => (Number(v) === 0 ? "Now: at the note you play." : `Now: ${Math.abs(v)} octave${Math.abs(v) === 1 ? "" : "s"} ${v > 0 ? "above" : "below"} the note you play.`),
    interacts: "Keep higher layers quieter than the main one, or the whole sound seems to jump up an octave.",
  },
  noteLength: {
    title: "Length",
    short: "The shortest a note plays. Key: exactly as long as you hold the key, the usual. A note length (1/16 to 8 bars, at the BPM): at least that long, so a quick tap still plays a whole 4-bar riser; hold the key longer and the note keeps going until you let go. Then the Release.",
    now: (v) => (v === "key" ? "Now: as long as the key is held." : `Now: at least ${v} at the BPM, longer while the key is held.`),
    interacts: "Envelopes and LFOs set to the same length sweep over the whole tap. In mono and legato, a note with a Length plays like poly: each note its own voice.",
  },
  semi: {
    title: "Semi",
    short: "Tunes this source up or down by whole semitones (piano keys), up to two octaves either way. +7 puts it a fifth above the note, +12 an octave, +19 an octave and a fifth; layered under the main oscillator, that turns one key into a chord or an organ-like stack.",
    now: (v) => (Number(v) === 0 ? "Now: on the note (plus its octave)." : `Now: ${Math.abs(v)} semitone${Math.abs(v) === 1 ? "" : "s"} ${v > 0 ? "above" : "below"}.`),
    interacts: "Adds to Octave and Detune. Fifths (+7) and octaves (+12) blend into one sound; thirds (+3, +4) make it a chord.",
  },
  detune: {
    title: "Detune",
    short: "Nudges the pitch slightly sharp or flat, in cents (100 cents is one piano key). A few cents away from another oscillator, the two drift in and out of step, which makes the sound shimmer and widen.",
    now: (v) => (Number(v) === 0 ? "Now: exactly in tune." : `Now: ${n(Math.abs(v), 0)} cents ${v > 0 ? "sharp" : "flat"}.`),
    interacts: "The shimmer speeds up on higher notes.",
  },
  gain: {
    title: "Gain",
    short: "How loud this oscillator is compared with the others.",
    interacts: "The overall volume is balanced automatically, so this sets the mix between layers rather than the loudness.",
  },
  pan: {
    title: "Pan",
    short: "Where this oscillator sits between your left and right speakers.",
    now: (v) => (Math.abs(v) < 0.02 ? "Now: in the center." : `Now: ${percent(Math.abs(v))} to the ${v < 0 ? "left" : "right"}.`),
    interacts: "Unison copies spread out around this position.",
  },
  skew: {
    title: "Shape",
    short: "Bends the wave by moving its middle point earlier or later. A square becomes a thinner, more nasal buzz; a triangle leans toward a saw; a sine gains a little edge. 0 is the plain wave.",
    interacts: "Works on every wave, tables included, and with FM and Hard sync.",
  },
  unison: {
    title: "Voices",
    short: "Stacks several copies of this oscillator, each slightly out of tune and spread left to right, for a huge, thick sound.",
    now: (v) => (v <= 1 ? "Now: a single copy." : `Now: ${n(v, 0)} copies stacked.`),
    interacts: "The volume stays even as you add copies. Many copies on many notes use more of your computer's power.",
  },
  unisonSpread: {
    title: "Spread",
    short: "How far out of tune the unison copies are from each other, in cents. More spread sounds wider and more lush; too much sounds sour.",
    interacts: "Only does anything with 2 or more Voices.",
  },
  oscMod: {
    title: "Modulation",
    short: "Extra tricks that let one oscillator make complex tones on its own, using a hidden second tone.",
    interacts: "Both add bright, metallic or vocal overtones that the filter can then shape.",
    choices: {
      none: "None: the plain wave.",
      fm: "FM: a hidden tone wobbles the pitch very fast, making bells, electric pianos and metallic sounds.",
      sync: "Hard sync: a hidden copy restarts the wave over and over, for tearing, vocal lead sounds.",
    },
  },
  fmIndex: {
    title: "FM index",
    short: "How strongly the hidden tone wobbles the pitch. Low adds a touch of color; high gets clangy and noisy.",
    interacts: "Works with Ratio: Ratio picks the flavor of the extra tones, the index how many there are.",
  },
  fmRatio: {
    title: "Ratio",
    short: "How high the hidden tone is compared with the note. Whole numbers (1, 2, 3) sound musical; in-between values (0.5, 1.5) sound more like bells or metal.",
  },
  syncRatio: {
    title: "Sync ratio",
    short: "How fast the hidden copy runs compared with the note. Higher values sound brighter and more tearing; the pitch stays the same.",
    interacts: "It isn't a route target. For a sync sweep that moves on its own, use a Table oscillator with the Sync sweep table and route an envelope to Table position.",
  },

  // --- Noise -----------------------------------------------------------------
  noiseLevel: {
    title: "Level",
    short: "How much noise is mixed in.",
    interacts: "A little adds air to leads and pads; drums need a lot more.",
  },
  noiseFilter: {
    title: "Noise color",
    short: "Which part of the noise you hear: the deep part, a middle slice, or the hissy top.",
    choices: {
      lowpass: "Low: keeps the deep part. Rumble, wind, the thump of a kick or tom.",
      bandpass: "Band: keeps a slice around Color. Breath, snares, claps.",
      highpass: "High: keeps the hissy top. Hi-hats, cymbals, air.",
    },
  },
  noiseColor: {
    title: "Color",
    short: "How dark or bright the noise is. Low values sound like rumble; high values sound like hiss.",
    now: (v) => `Now: centered around ${hz(v)}.`,
    interacts: "It stays the same whatever note you play.",
  },
  noiseRes: {
    title: "Res",
    short: "How narrow and peaky the noise filter is, 0–100 %. High values turn the noise into a whistling, pitched whoosh.",
    interacts: "Most noticeable with the Band color.",
  },
  noiseDecay: {
    title: "Decay",
    short: "How long the noise lasts on its own before fading away. 0 keeps it going as long as the note. Short values give a click or a snare rattle.",
    now: (v) => (Number(v) === 0 ? "Now: lasts as long as the note." : `Now: fades away over about ${seconds(v)}.`),
  },
  noiseSnap: {
    title: "Snap",
    short: "A short burst at the start of every note, for the crack of a drum hit.",
    interacts: "Plays even with Noise switched off (but not with the Sources group off).",
    choices: {
      off: "Off: no burst.",
      snare: "Snare: one sharp crack.",
      clap: "Clap: three quick bursts, like several hands clapping.",
    },
  },

  // --- Object ------------------------------------------------------------------
  objShape: {
    title: "Shape",
    short: "Which object is struck. Each shape rings with its own mix of overtones, which is why a bell and a xylophone sound different playing the same note.",
    choices: {
      bar: "Bar: like a xylophone or marimba key. Bright and clear.",
      plate: "Plate: a metal sheet. Dense, shimmering, gong-like.",
      membrane: "Drum: a round drum skin. Tom and tabla tones.",
      bell: "Bell: a church or hand bell, with a low hum underneath.",
      string: "String: a plucked or struck string. Clear and musical.",
    },
  },
  objMaterial: {
    title: "Material",
    short: "What the object is made of: how long it rings and how quickly its brightness fades.",
    interacts: "The bright part of the sound always fades first; the material sets how much sooner.",
    choices: {
      wood: "Wood: short and warm; the brightness disappears quickly.",
      metal: "Metal: a bright hit with a long ring.",
      glass: "Glass: clear, long and shimmering.",
      ceramic: "Ceramic: a dry clink, between wood and glass.",
      skin: "Skin: a soft, muffled thud.",
    },
  },
  hardness: {
    title: "Hardness",
    short: "How hard the mallet is. Soft is like felt: warm and round. Hard is like metal: bright and clicky.",
    interacts: "Playing harder also makes the mallet hit harder.",
  },
  objDecay: {
    title: "Decay",
    short: "How long the object keeps ringing after it is struck, as a multiple of the material's natural ring: 1× is natural, 2× twice as long.",
    now: (v) => `Now: ${n(v, 2)}× the material's natural ring.`,
    interacts: "Letting go of the key still fades it out, according to the Voice release.",
  },
  stretch: {
    title: "Stretch",
    short: "Pushes the object's overtones further apart (+) or closer together (−), changing its character. Small amounts are enough; large ones sound strange and alien.",
  },
  objLevel: {
    title: "Level",
    short: "How loud the object is compared with the other sources.",
  },
  strikeX: {
    title: "Strike position",
    short: "Where the mallet hits. Hitting different spots brings out different overtones; hitting a still (dark) line silences the ones that move there.",
    interacts: "You can also drag the ball in the 3D view.",
  },
  strikeY: {
    title: "Strike position (2nd direction)",
    short: "The other direction of where the mallet hits, for plates, drums and bells.",
    interacts: "On a drum, hitting the center sounds deeper; hitting near the edge sounds more ringing.",
  },
  objMotion: {
    title: "Motion (view only)",
    short: "How much the 3D object visibly moves. It doesn't change the sound.",
    interacts: "The movement is slowed right down: the real vibration is far too fast to see.",
  },

  // --- Sample ------------------------------------------------------------------
  sampleRegion: {
    title: "Region",
    short: "The part of the recording that becomes the wavetable, up to 20 seconds. Drag its edges to resize it, drag the middle to move it, or drag anywhere else to draw a new one. Each small tick is a spot where one frame is cut.",
    interacts: "Trim fits it to where the recording is audible.",
  },
  sampleFrames: {
    title: "Frames",
    short: "How many wave shapes the region is cut into, spread evenly across it. More frames follow the recording more closely as Position moves; fewer give bigger, steppier changes.",
    now: (v) => `Now: ${n(v, 0)} frames.`,
    interacts: "Large counts take a moment to build and use more memory.",
  },
  samplePosition: {
    title: "Position",
    short: "Where in the region you are: 0 is the first frame, 1 the last. In between, neighbouring frames blend smoothly.",
    now: (v) => `Now: ${percent(v)} of the way through.`,
    interacts: "You can also drag the bright line in the 3D view.",
  },
  sampleLevel: {
    title: "Level",
    short: "How loud the sample is compared with the other sources.",
    now: (v) => `Now: ${percent(v)}.`,
  },
  sampleCut: {
    title: "Cut",
    short: "How each spot in the recording is turned into one wave shape.",
    interacts: "A wavetable keeps a recording's tone, not its timing: speech becomes vowel-like, drums become buzzy tones.",
    choices: {
      pitch: "Pitch: finds the recording's pitch and takes exactly one cycle. Clean and tonal; best for voices, instruments and resampled synths. With no clear pitch it cuts like Chunk.",
      chunk: "Chunk: takes the same short slice every time. Gritty and buzzy; works on anything, even drums and noise.",
      spectral: "Spectral: keeps only that moment's tone colour. Smooth and vowel-like; good for pads.",
    },
  },
  sampleChannels: {
    title: "Channels",
    short: "Which side of a stereo recording becomes the wavetable. Only shown for stereo files.",
    interacts: "Stereo uses twice the computer's effort for this sound.",
    choices: {
      mono: "Mono: both sides mixed together.",
      left: "Left: the left side only.",
      right: "Right: the right side only.",
      stereo: "Stereo: both sides, each its own table, panned left and right. Wider.",
    },
  },
  sampleReverse: {
    title: "Reverse",
    short: "Puts the frames in the opposite order, so Position moves through the recording from its end to its start.",
  },
  sampleNormalize: {
    title: "Even out",
    short: "Makes every frame equally loud, so quiet moments in the recording are as strong as loud ones. Off keeps the recording's own ups and downs.",
  },

  // --- Voice -----------------------------------------------------------------------
  attack: {
    title: "Attack",
    short: "How long a note takes to fade in. Short is punchy; long swells up slowly, like strings or pads.",
    now: (v) => `Now: ${seconds(Math.max(v, 0.006))} to reach full volume.`,
    interacts: "Very short attacks can click; a darker filter helps smooth them.",
  },
  decay: {
    title: "Decay",
    short: "After the note reaches full volume, how long it takes to drop to the Sustain level.",
    now: (v) => `Now: ${seconds(v)}.`,
    interacts: "With Sustain at 0, this is the whole length of a plucked note.",
  },
  sustain: {
    title: "Sustain",
    short: "How loud the note stays while you hold the key, from silent (0) to full (1).",
    now: (v) => `Now: holds at ${percent(v)} volume.`,
    interacts: "Low sustain with a short decay makes plucks and drums; high sustain makes organs and pads.",
  },
  release: {
    title: "Release",
    short: "How long the sound takes to fade out after you let go of the key.",
    now: (v) => `Now: fades out over about ${seconds(v)}.`,
    interacts: "Long releases overlap the next notes. Reverb adds even more tail on top.",
  },
  voiceMode: {
    title: "Voice mode",
    short: "Whether notes can overlap, and how one note leads to the next.",
    choices: {
      poly: "Poly: every note plays on its own, so chords work.",
      mono: "Mono: one note at a time; each new note starts fresh and can slide from the last.",
      legato: "Legato: one note at a time; overlapping notes slide smoothly without restarting.",
    },
  },
  glide: {
    title: "Glide",
    short: "How long the pitch takes to slide from one note to the next. Only in Mono and Legato.",
    now: (v) => (Number(v) === 0 ? "Now: no slide, notes jump straight to pitch." : `Now: slides over ${seconds(v)}.`),
  },

  // --- Filter ----------------------------------------------------------------------
  filterType: {
    title: "Filter type",
    short: "What the filter keeps and what it removes.",
    interacts: "Formant and Comb shape the sound's character rather than just cutting highs or lows, so they swap some controls: Formant uses Vowel instead of Cutoff; Comb calls them Tune and Feedback.",
    choices: {
      lowpass: "Lowpass: keeps the lows and removes the highs. Darker as it closes. The classic synth filter.",
      highpass: "Highpass: keeps the highs and removes the lows. Thin and airy.",
      bandpass: "Bandpass: keeps only a middle slice. Nasal, like a telephone.",
      formant: "Formant: makes the sound 'talk', shaping it like a voice saying a vowel.",
      comb: "Comb: adds a metallic ring, like a plucked string or a jet-plane sweep.",
    },
  },
  cutoff: {
    title: "Cutoff",
    short: "Where the filter starts working. Low settings sound dark and muffled; high settings sound bright and open. With Comb it is called Tune and sets the pitch of the ring.",
    now: (v) => `Now: ${hz(v)} (for middle C).`,
    interacts: "Res adds a boost right here. Envelopes and LFOs routed to Filter 1 sweep it up and down.",
  },
  resonance: {
    title: "Res",
    short: "Resonance, 0–100 %: a boost right at the cutoff. Low is smooth; high adds a whistling, squelchy peak. The same % rings about as much on every filter type. With Comb it is called Feedback and sets how long the ring lasts.",
    now: (v) => `Now: ${Math.round(v)} %.`,
  },
  keytrack: {
    title: "Key track",
    short: "How far the cutoff follows the note you play. 0 %: the same cutoff on every key, so high notes sound darker. 100 %: it moves as far as the note, so every key sounds equally bright. 50 % is in between.",
    now: (v) => `Now: ${Math.round(v)} %, ${Math.round(v) === 0 ? "a fixed cutoff" : `the cutoff moves ${(Number(v) / 100).toFixed(2)} octaves per octave played`}.`,
    interacts: "Formant follows a fixed 15 % (the vowel stays put) and Comb fully (it stays in tune), so this shows for the other types.",
  },
  keytrack2: {
    title: "Key track",
    short: "How far Filter 2's cutoff follows the note you play, like Filter 1's.",
    now: (v) => `Now: ${Math.round(v)} %.`,
  },
  vowel: {
    title: "Vowel",
    short: "Which vowel the Formant filter 'says', sliding smoothly from 'ah' through 'eh', 'ee', 'oh' to 'oo'.",
    interacts: "Route an LFO to Filter 1 to make it talk on its own.",
  },
  filter2Type: {
    title: "Filter 2 type",
    short: "What the second filter keeps and removes.",
    choices: {
      lowpass: "Lowpass: darkens the sound further.",
      highpass: "Highpass: removes the lows; great for cleaning up mud.",
      bandpass: "Bandpass: keeps only a middle slice.",
      notch: "Notch: cuts out a narrow slice, leaving a hollow sound.",
    },
  },
  filter2Routing: {
    title: "Routing",
    short: "Whether Filter 2 comes after Filter 1 or works beside it.",
    interacts: "Two Bandpass filters side by side can sound like a voice.",
    choices: {
      serial: "Series: the sound goes through Filter 1, then Filter 2.",
      parallel: "Parallel: both filters work on the original sound, then they are mixed.",
    },
  },
  cutoff2: {
    title: "Cutoff",
    short: "Where Filter 2 starts working.",
    now: (v) => `Now: ${hz(v)} (for middle C).`,
    interacts: "Routes to Filter 2 sweep it.",
  },
  resonance2: {
    title: "Res",
    short: "Resonance, 0–100 %: Filter 2's boost at its cutoff, like Filter 1's Res.",
  },

  // --- Modulation controls --------------------------------------------------------
  lfoWave: {
    title: "LFO shape",
    short: "The shape of each wobble: smooth, straight, a slow climb, a slow fall, or a jump between two values.",
    choices: {
      sine: "Sine: smooth back and forth. Vibrato and gentle wobble.",
      triangle: "Tri: straight up and down.",
      rampDown: "Saw ↓: jumps up, then falls slowly. Falling sweeps.",
      rampUp: "Saw ↑: rises slowly, then drops. Rising sweeps.",
      square: "Square: jumps between two values. Trills and choppy on/off effects.",
      custom: "Draw: a shape you draw yourself.",
    },
  },
  lfoRate: {
    title: "Rate",
    short: "How long one wobble takes, as a note length from 8 bars down to 1/128.",
    now: (v) => (divisionName(v) ? `Now: once every ${divisionName(v)}.` : null),
    interacts: "Very fast wobbles stop sounding like movement and start changing the tone instead.",
  },
  lfoTiming: {
    title: "Timing",
    short: "Whether the wobble keeps time with the BPM, or runs at its own speed whatever the tempo.",
    choices: {
      synced: "Synced: a note length at the BPM, so it locks to the beat. For filter pumps, gates and rhythmic movement.",
      free: "Free: a speed in wobbles per second (Hz) that ignores the tempo. For vibrato and slow drifts.",
    },
  },
  lfoHz: {
    title: "Rate",
    short: "Wobbles per second, from one every 20 seconds (0.05 Hz) to 20 a second.",
    now: (v) => (Number.isFinite(v) ? `Now: ${v.toFixed(2)} wobbles a second.` : null),
    interacts: "A singer's vibrato is about 5 to 6 Hz. Very fast wobbles start changing the tone instead of sounding like movement.",
  },
  lfoRestart: {
    title: "Restart",
    short: "Whether each note starts the wobble from the beginning of its wave.",
    choices: {
      note: "Each note: every note begins its wobble the same way, from the start of the wave.",
      clock: "Off: the wobble runs on the song clock, and each note joins it wherever it is (every note moves together).",
    },
  },
  lfoFade: {
    title: "Fade in",
    short: "How long the wobble takes to swell in after a note starts, from nothing to full.",
    interacts: "Pair it with Restart on each note for a vibrato that blooms on held notes, the way a player's does.",
  },
  polarity: {
    title: "Polarity",
    short: "Whether the movement swings both above and below the setting, or only pushes it one way.",
    interacts: "Vibrato usually swings both ways; a filter sweep usually only goes up. A negative route Amount flips the direction.",
    choices: {
      bipolar: "± Both ways: swings above and below.",
      unipolar: "+ One way: rises up from the setting.",
    },
  },
  envStyle: {
    title: "Envelope style",
    short: "The standard four-step shape (rise, fall, hold, fade), or a shape you draw.",
    choices: {
      adsr: "ADSR: Attack (rise), Decay (fall), Sustain (hold), Release (fade), in seconds. Works like the Voice settings, but moves whatever it is routed to.",
      curve: "Draw: any one-time shape, over a Length you set.",
    },
  },
  envAttack: {
    title: "Attack",
    short: "How long this envelope takes to rise to its peak.",
    now: (v) => `Now: ${seconds(Math.max(v, 0.002))}.`,
  },
  envDecay: {
    title: "Decay",
    short: "How long it takes to fall from the peak to the Sustain level.",
    now: (v) => `Now: ${seconds(v)}.`,
    interacts: "Routed to Pitch, this is the length of a drum's falling pitch.",
  },
  envSustain: {
    title: "Sustain",
    short: "The level this envelope holds while you hold the key.",
    now: (v) => `Now: ${percent(v)}.`,
    interacts: "At 0 it becomes a single sweep that doesn't hold.",
  },
  envRelease: {
    title: "Release",
    short: "How long this envelope takes to return to rest after you let go.",
    now: (v) => `Now: ${seconds(v)}.`,
    interacts: "Usually set close to the Voice release, so the sweep and the fade end together.",
  },
  envLength: {
    title: "Length",
    short: "How long the drawn envelope takes to play through once, as a note length from 8 bars down to 1/128.",
    now: (v) => (divisionName(v) ? `Now: ${divisionName(v)}.` : null),
    interacts: "When it reaches the end, it stays at its last value until the note ends.",
  },
  routeSource: {
    title: "Source",
    short: "What does the moving: an LFO, an envelope, how hard you play (velocity), which note you play (key track), or a random value for each note.",
    interacts:
      "Velocity, key track and random are set once per note; LFOs and envelopes keep moving during the note. On-screen keys play louder the lower you press them; number keys always play at full strength.",
  },
  routeTarget: {
    title: "Target",
    short: "Which setting gets moved: the whole voice (pitch, volume, pan, table position), either filter (cutoff, in octaves or Hz, and resonance), a source's level (noise, the Object, the sample), an effect (drive, tone, bitcrush and ring mod mixes), one oscillator on its own (its level, pitch, pan, FM amount or table position), or another LFO or envelope (its speed or depth).",
    interacts: "Levels and mixes work like Volume: the full amount turns them all the way down at the source's low end. A modulator can't be routed back into itself, even through others.",
  },
  routeVia: {
    title: "Via",
    short: "Another source that scales this route: where it's low the route does nothing, where it's high the route moves by its full amount.",
    interacts: "Velocity as the via makes a route deeper the harder you play (vibrato that only comes in on hard notes); an envelope as the via fades a route in or out over each note.",
  },
  routeAmount: {
    title: "Amount",
    short: "How far the source moves the setting, in that setting's own units: semitones for pitch, octaves or Hz for a filter, % for volume, pan and position, dB for drive.",
    interacts: "Negative amounts move the setting the other way.",
  },

  // --- Effects controls --------------------------------------------------------------
  ottDepth: {
    title: "Depth",
    short: "How strong the effect is.",
    now: (v) => `Now: ${percent(v)}.`,
    interacts: "High depth makes quiet tails as loud as the start of each note.",
  },
  distortion: {
    title: "Distortion type",
    short: "The flavor of distortion: how the sound is bent when it is pushed too hard.",
    choices: {
      softClip: "Soft clip: rounded and warm, like tape.",
      hardClip: "Hard clip: harsh and digital.",
      foldback: "Foldback: very bright and metallic.",
      asymmetric: "Asym: warm and thick, like a tube amp.",
      fuzz: "Fuzz: extreme, buzzing and square-ish, like a fuzz pedal.",
    },
  },
  driveAmount: {
    title: "Drive",
    short: "How hard the sound is pushed into the distortion. More drive means more grit.",
    interacts: "The volume is balanced automatically, so more drive changes the tone more than the loudness.",
  },
  preFilter: {
    title: "Pre-filter",
    short: "Gentle distortion before the filter, so the filter can smooth the grit. Drive itself distorts after the filter.",
  },
  tone: {
    title: "Tone",
    short: "Softens the harsh, fizzy top of the distorted sound. Lower is darker.",
    now: (v) => (v >= 20000 ? "Now: off (fully open)." : `Now: removes most of the sound above ${hz(v)}.`),
  },
  toneRes: {
    title: "Tone res",
    short: "A boost at the Tone setting, 0–100 % (as on the filters).",
    interacts: "High values with a high Tone setting can get piercing.",
  },
  bits: {
    title: "Bit depth",
    short: "How detailed the sound's volume steps are. 16 is clean; 4 is crunchy; 2 is almost a buzz.",
    now: (v) => `Now: ${n(v, 0)} bits.`,
    interacts: "Quiet sounds get crunchier than loud ones.",
  },
  rateDrop: {
    title: "Rate drop",
    short: "Makes the sound grainier and more lo-fi, adding new ringing tones. 0 is clean; 1 is very lo-fi.",
    interacts: "The added tones stay in tune with the note you play.",
  },
  ringRatio: {
    title: "Ratio",
    short: "How high the hidden tone is compared with the note.",
    interacts: "Whole numbers sound more musical; in-between values sound more metallic.",
  },
  ringMix: {
    title: "Mix",
    short: "How much of the ring-mod sound is mixed in.",
    now: (v) => `Now: ${percent(v)}.`,
    interacts: "A little adds shimmer; all the way is pure metal.",
  },
  chorusMix: {
    title: "Mix",
    short: "How much of the wavering copy is mixed in.",
    now: (v) => `Now: ${percent(v)}.`,
    interacts: "Around the middle the doubling effect is strongest.",
  },
  chorusRate: {
    title: "Rate",
    short: "How long one waver takes, as a note length from 8 bars down to 1/128.",
    now: (v) => (divisionName(v) ? `Now: once every ${divisionName(v)}.` : null),
    interacts: "Slow is lush; fast is warbly.",
  },
  chorusDepth: {
    title: "Depth",
    short: "How much the chorus wavers, in milliseconds of wobble.",
    interacts: "Deep and fast together sound noticeably out of tune.",
  },
  delayTime: {
    title: "Time",
    short: "The gap between echoes, as a note length from 1/32 up to a half note, so the echoes land on the beat.",
    now: (v) => (divisionName(v) ? `Now: a ${divisionName(v)} between echoes.` : null),
    interacts: "Very short gaps sound like a doubled sound rather than separate echoes.",
  },
  delayFeedback: {
    title: "Feedback",
    short: "How many times the echo repeats. Low gives one echo; high gives a long trail.",
    now: (v) => `Now: each echo is ${percent(v)} as loud as the one before.`,
  },
  delayMix: {
    title: "Mix",
    short: "How loud the echoes are compared with the original sound.",
    now: (v) => `Now: ${percent(v)}.`,
  },
  reverbDecay: {
    title: "Decay",
    short: "How long the room sound lasts, from a small room to a cathedral.",
    now: (v) => `Now: fades away over about ${seconds(v)}.`,
    interacts: "Long decays blur fast notes together; shorten it or lower the mix.",
  },
  reverbMix: {
    title: "Mix",
    short: "How much room sound you hear.",
    now: (v) => `Now: ${percent(v)}.`,
    interacts: "Drums usually want less than pads.",
  },

  // --- Keyboard and top bar ---------------------------------------------------------
  key: {
    title: "Key",
    short: "The home note of the 8 keys, any of the 12 notes. Melodies feel 'settled' when they land on it.",
    interacts: "Together with Scale, it decides the 8 notes on the keys. Math mode's time-lapse and the Sample's Resample play this note, at the keyboard's Oct.",
  },
  kbOctave: {
    title: "Octave",
    short: "How high or low the keys play. Each step up is the same notes, higher. 4 is the middle of a piano.",
    interacts: "Each source's own Octave setting adds on top of this.",
  },
  scale: {
    title: "Scale",
    short: "Which set of notes the 8 keys play, starting from the Key. Major sounds bright and happy; minor sounds darker and sadder. Play them with the mouse or number keys 1–8.",
    now: (chords) => (chords ? `Chords in this key: ${chords}` : null),
    interacts: "With a pentatonic scale, no two notes clash, so you can't play a wrong note.",
  },
  bpm: {
    title: "BPM",
    short: "Tempo, in beats per minute. Every rate and time in the synth (LFO rate, drawn envelope length, chorus rate, delay time) is a note length, so it follows this.",
    now: (v) => `Now: one beat every ${seconds(60 / v)}.`,
    interacts: "Changing it re-times all of those at once. ADSR times and glide are in seconds and don't change.",
  },
  randomize: {
    title: "Randomize",
    short: "Rolls a new sound steered by four categories (Type, Character, Motion, Quality), so it usually makes sense musically. Locked sections and locked categories are kept.",
    interacts: "Pick a category to roll a sound for it right away; lock it to keep it on the next Randomize.",
  },
  nudge: {
    title: "Nudge",
    short: "Moves the sound a little: its settings shift around where they are, so it's the same sound, slightly different. Press again to keep going; Undo steps back.",
    interacts: "Keeps the Type, the layers, the filter types and every route; now and then an oscillator's wave or the distortion type switches. Locked groups and settings stay as they are.",
  },
  chaos: {
    title: "Chaos",
    short: "Rolls every unlocked setting anywhere in its full range. Expect surprises.",
    interacts: "Always keeps at least one sound source on, and keeps the filter from getting painfully loud.",
  },
  math: {
    title: "Math mode",
    short: "Opens a panel showing how this sound is built, step by step, with graphs of its shape and its tone. Time-lapse plays the Key note and shows how it changes.",
  },
};

// The explanation for one option of a choice group.
export function getChoiceText(id, choice) {
  return explanations[id]?.choices?.[choice];
}
