// What every control does to the sound. Each entry has:
//   short      one line, shown under the control when Explain is on
//   math(v)    the formula behind it as TeX, with the current value v
//   interacts  which other controls it depends on or changes
//   choices    for choice groups, one line per option
// The info popover (hover about a second, or tap) shows all of it.

const n = (value, decimals = 2) => (Number.isFinite(Number(value)) ? Number(value).toFixed(decimals).replace(/\.?0+$/, "") || "0" : String(value));

export const explanations = {
  // --- Categories ----------------------------------------------------------
  oscillators: {
    title: "Oscillators",
    short: "The raw tone: up to 8 waves plus noise, added together before anything shapes them.",
    math: () => String.raw`x(t) = \sum_k g_k \, w_k\!\left(2\pi f_k t\right) + \text{noise}`,
    interacts: "Everything after (envelope, filter, drive, effects) works on this sum, so more layers give the filter more harmonics to carve.",
  },
  osc: {
    title: "Oscillator",
    short: "One wave at a pitch set by the played note, its octave and detune.",
    math: () => String.raw`f_k = f_\text{note} \cdot 2^{\text{oct}} \cdot 2^{\text{detune}/1200}`,
    interacts: "Two oscillators a few cents apart drift in and out of phase, which is what makes a sound wide and alive.",
  },
  noise: {
    title: "Noise",
    short: "Filtered white noise mixed in with the oscillators: breath, air, grit, or the body of a snare.",
    math: () => String.raw`x_\text{noise}(t) = \text{level} \cdot (h * \text{white})(t)`,
    interacts: "Goes through the same envelope and filter as the oscillators. The Snap burst plays even with the noise off.",
  },
  object: {
    title: "Object",
    short: "A struck physical object (bar, plate, drum, bell, string) simulated from its vibration modes.",
    math: () => String.raw`y(t) = \sum_m a_m \, e^{-t/\tau_m} \sin(2\pi r_m f t)`,
    interacts: "Where you strike sets each mode's level a_m; the material sets the decays τ_m; it then goes through the voice envelope and filter.",
  },
  voice: {
    title: "Voice",
    short: "How each note starts, holds and ends (the amp envelope), and whether notes overlap or glide.",
    math: () => String.raw`\text{out}(t) = a(t) \cdot x(t)`,
    interacts: "Switched off, notes open and close instantly (a gate) and always play in Poly.",
  },
  filter: {
    title: "Filter",
    short: "Removes or emphasizes ranges of frequencies: the main way to make a sound darker, brighter or vocal.",
    math: () => String.raw`Y(f) = H(f) \cdot X(f)`,
    interacts: "Cutoff follows the played note halfway (key tracking), and modulation routes can sweep it.",
  },
  filter2: {
    title: "Filter 2",
    short: "A second filter, in series (after Filter 1) or in parallel (beside it).",
    math: () => String.raw`H = H_1 H_2 \ \text{(series)}, \quad H = 0.7\,(H_1 + H_2)\ \text{(parallel)}`,
    interacts: "A highpass here cleans up low rumble without touching Filter 1's character.",
  },
  modulation: {
    title: "Modulation",
    short: "LFOs and envelopes that move other settings over time, connected by routes.",
    math: () => String.raw`p(t) = p_0 + \sum_r \text{amount}_r \cdot s_r(t)`,
    interacts: "A modulator does nothing until a route connects it to a target.",
  },
  lfo: {
    title: "LFO",
    short: "A slow repeating wave that moves whatever it is routed to: vibrato, wobble, tremolo, sweeps.",
    math: () => String.raw`s(t) = \text{wave}\big(\text{frac}(r\,t)\big)`,
    interacts: "Synced LFOs follow the BPM and stay in step across notes.",
  },
  env: {
    title: "Envelope",
    short: "A one-shot shape that starts with each note and moves whatever it is routed to.",
    math: () => String.raw`s(t) = \text{ADSR}(t) \ \text{or a drawn curve}`,
    interacts: "Routed to Filter 1 (Hz) it is a classic filter envelope; routed to Pitch it makes drum drops.",
  },
  routes: {
    title: "Routes",
    short: "Each route connects a source (LFO, envelope, velocity, mod wheel...) to a target, by an amount.",
    math: () => String.raw`\Delta p = \text{amount} \cdot s(t)`,
    interacts: "Several routes on one target add up.",
  },
  effects: {
    title: "Effects",
    short: "Drive, crush, ring mod and dynamics shape each note; chorus, delay and reverb are shared by all notes.",
    math: () => String.raw`\text{out} = \text{reverb}(\text{delay}(\text{chorus}(\text{tone}(\text{drive}(x)))))`,
    interacts: "Switched off, every effect is bypassed and their settings are kept.",
  },
  ott: {
    title: "Dynamics (OTT)",
    short: "Multiband squash: lifts quiet detail and flattens peaks in three bands, for a loud, dense, bright sound.",
    math: () => String.raw`\text{out} = (1 - 0.6d)\,x + d \cdot \text{OTT}(x)`,
    interacts: "Brings up noise and reverb tails along with everything else.",
  },
  drive: {
    title: "Drive",
    short: "Distortion: pushes the wave into a curve that flattens its peaks, adding harmonics.",
    math: () => String.raw`y = \frac{\tanh(A x)}{\tanh A}`,
    interacts: "More drive after a resonant filter makes the resonance scream; Tone tames the result.",
  },
  crush: {
    title: "Crush",
    short: "Bitcrusher: fewer amplitude steps and a lower sample rate, for a lo-fi, digital grit.",
    math: () => String.raw`y = \frac{\operatorname{round}(x \cdot 2^{b-1})}{2^{b-1}}`,
    interacts: "The rate drop snaps to multiples of the note, so its aliasing stays in tune.",
  },
  ring: {
    title: "Ring mod",
    short: "Multiplies the sound by a sine, adding metallic, bell-like sidebands.",
    math: () => String.raw`y = (1-m)\,x + m \cdot x \sin(2\pi r f t)`,
    interacts: "Whole-number ratios sound harmonic; .5 ratios add tones between the harmonics.",
  },
  chorus: {
    title: "Chorus",
    short: "Mixes in a copy with a gently wobbling delay, which thickens and widens the sound.",
    math: () => String.raw`y = (1-m)\,x(t) + m\,x\big(t - 18\text{ms} - D \sin(2\pi r t)\big)`,
    interacts: "Shared by all notes, so chords shimmer together.",
  },
  delay: {
    title: "Delay",
    short: "Echoes: a copy of the sound repeated after a set time, each repeat quieter.",
    math: () => String.raw`y(t) = (1-m)\,x(t) + m \sum_{k\ge1} g^{k-1} x(t - kT)`,
    interacts: "Synced times follow the BPM.",
  },
  reverb: {
    title: "Reverb",
    short: "Room sound: thousands of tiny reflections that blur into a tail.",
    math: () => String.raw`y = (1-m)\,x + m\,(x * h_\text{room})`,
    interacts: "Long decays on fast melodies smear notes together; shorten decay or lower mix.",
  },

  // --- Oscillator controls -------------------------------------------------
  oscWave: {
    title: "Wave",
    short: "The basic shape of one cycle, which decides which harmonics the tone has.",
    math: () => String.raw`w(\theta) = \sum_{n=1}^{64} a_n \sin(n\theta)`,
    interacts: "Bright waves (saw, square) give the filter more to work with; sine has nothing above the note.",
    choices: {
      sine: "Sine: the note alone, no harmonics. Pure, round, sub-bass.",
      saw: "Saw: every harmonic at 1/n. The brightest, buzziest classic synth wave.",
      square: "Square: odd harmonics at 1/n. Hollow, woody, clarinet-like.",
      triangle: "Triangle: odd harmonics at 1/n². Soft, flute-like, close to a sine.",
      draw: "Draw: your own cycle shape, turned into harmonics.",
      table: "Table: a wavetable, a stack of waves that Position scans through for evolving tones.",
    },
  },
  tableKind: {
    title: "Table",
    short: "Which stack of waves this oscillator scans. Each frame is one cycle; Position picks where in the stack you are.",
    math: () => String.raw`w(\theta, p) = (1-\beta)\,F_k(\theta) + \beta\,F_{k+1}(\theta),\ \ k + \beta = p\,(N-1)`,
    interacts: "Route an LFO or envelope to Table position to sweep through it while the note plays.",
    choices: {
      harmonics: "Sine → Saw: adds harmonics one by one, from a pure sine to a full saw.",
      pulse: "Pulse width: a square narrowing to a thin, nasal pulse.",
      vowel: "Vowels: sings A, E, I, O, U as Position moves.",
      fm: "FM depth: a sine frequency-modulated by itself, from clean to clangy.",
      sync: "Sync sweep: a hard-synced saw whose inner cycle speeds up.",
      fold: "Wavefold: a sine pushed harder and harder through a wavefolder.",
      oddEven: "Odd → Even: hollow odd harmonics trading places with even ones.",
      pair: "Morph pair: the two waves this oscillator used to morph between.",
    },
  },
  tablePosition: {
    title: "Position",
    short: "Where in the wavetable you are: 0 is the first frame, 1 the last. In between, neighbouring frames blend.",
    math: (v) => String.raw`p = ${n(v)}`,
    interacts: "Table position routes add to this, clamped to 0..1. Every table is stored at 17 band limits, so high notes stay clean.",
  },
  octave: {
    title: "Octave",
    short: "Moves this oscillator up or down in whole octaves. −1 thickens the bottom, +1 adds shine.",
    math: (v) => String.raw`f = f_\text{note} \cdot 2^{${n(v, 0)}}`,
    interacts: "Layers above the main oscillator are best kept quieter, or the whole sound reads an octave higher.",
  },
  detune: {
    title: "Detune",
    short: "Nudges the pitch by cents (100 cents = 1 semitone). A few cents against another oscillator makes it beat and widen.",
    math: (v) => String.raw`f = f_\text{note} \cdot 2^{${n(v, 0)}/1200}`,
    interacts: "The beat speed is the difference in Hz between two detuned oscillators: bigger on high notes.",
  },
  gain: {
    title: "Gain",
    short: "How loud this oscillator is in the mix.",
    math: (v) => String.raw`g = ${n(v)}`,
    interacts: "Overall loudness is leveled automatically, so gain sets the balance between layers rather than the volume.",
  },
  pan: {
    title: "Pan",
    short: "Places this oscillator left (−1) or right (+1) in the stereo field.",
    math: (v) => String.raw`L = \cos\!\left(\tfrac{\pi}{4}(1 + ${n(v)})\right), \ R = \sin\!\left(\tfrac{\pi}{4}(1 + ${n(v)})\right)`,
    interacts: "Unison copies spread around this position.",
  },
  unison: {
    title: "Voices",
    short: "Stacks copies of this oscillator, detuned and spread in stereo, for a thick supersaw-style sound.",
    math: (v) => String.raw`f_i = f \cdot 2^{s\,(i/(${n(v, 0)}-1) - 1/2)/1200}`,
    interacts: "Each copy is quieter (1/√voices) so the level stays put; costs more CPU with many notes.",
  },
  skew: {
    title: "Shape",
    short: "Moves the middle of the wave's cycle earlier or later. On a square it is pulse width (thin, nasal pulses at the ends); a triangle leans into a saw; a sine bends and gains overtones. On a wavetable it does the same to the frame being read. 0 is the plain wave.",
    math: (v) => String.raw`\text{half-cycle at } ${n((1 + v) / 2, 2)} \text{ of the cycle}`,
  },
  unisonSpread: {
    title: "Spread",
    short: "How far apart the unison copies are detuned, in cents, from lowest to highest.",
    math: (v) => String.raw`\pm ${n(v / 2, 1)}\ \text{cents}`,
    interacts: "Only does anything with 2 or more voices.",
  },
  oscMod: {
    title: "Modulation",
    short: "Extra ways for this oscillator to make complex tones on its own.",
    math: () => String.raw`\text{FM: } f(t) = f + I f_m \sin(2\pi f_m t)`,
    interacts: "Both add bright, metallic or vocal harmonics that the filter can then shape.",
    choices: {
      none: "None: the plain wave.",
      fm: "FM: a hidden sine wobbles this oscillator's pitch at audio rate, creating bell, electric piano and metallic tones.",
      sync: "Hard sync: a faster copy restarts every cycle of the note, for tearing, vocal lead sounds.",
    },
  },
  fmIndex: {
    title: "FM index",
    short: "How hard the hidden sine pushes the pitch. Low = subtle color, high = clangy, noisy.",
    math: (v) => String.raw`f(t) = f + ${n(v)} \cdot f_m \sin(2\pi f_m t)`,
    interacts: "Sidebands appear at f ± k·f_m; the ratio decides whether they are harmonic.",
  },
  fmRatio: {
    title: "Ratio",
    short: "The hidden sine's frequency as a multiple of the note. Whole numbers sound harmonic; 1.5 adds a fifth-like color.",
    math: (v) => String.raw`f_m = ${n(v)} \cdot f`,
    interacts: "Works with FM index: the ratio picks where sidebands land, the index how many.",
  },
  syncRatio: {
    title: "Sync ratio",
    short: "How fast the synced copy runs relative to the note. Sweeping it gives the classic tearing sync sound.",
    math: (v) => String.raw`f_\text{slave} = ${n(v)} \cdot f, \ \text{reset every } 1/f`,
    interacts: "Route an envelope or LFO to sweep it for movement (via Morph or Pitch routes).",
  },

  // --- Noise -----------------------------------------------------------------
  noiseLevel: {
    title: "Level",
    short: "How much noise is mixed in.",
    math: (v) => String.raw`\text{level} = ${n(v, 3)}`,
    interacts: "Small amounts add air to leads and pads; drums need much more.",
  },
  noiseFilter: {
    title: "Noise color",
    short: "Which part of the noise is kept.",
    math: () => String.raw`h = \text{biquad}(\text{type}, f_c, Q)`,
    interacts: "Band around 3 kHz reads as a snare, high above 6 kHz as hats and cymbals, low as rumble.",
    choices: {
      lowpass: "Low: keeps the lows. Rumble, wind, kick and tom thump.",
      bandpass: "Band: a slice around Color. Breath, snares, claps.",
      highpass: "High: keeps the highs. Hiss, hats, cymbals.",
    },
  },
  noiseColor: {
    title: "Color",
    short: "The center or edge frequency of the noise filter. Low = dark, high = hissy.",
    math: (v) => String.raw`f_c = ${n(v, 0)}\ \text{Hz}`,
    interacts: "Fixed in Hz: it doesn't follow the played note.",
  },
  swing: {
    title: "Swing",
    short: "Delays every off-beat eighth (and the sixteenths between beats) for a shuffled, bouncy feel. 0% is straight; 100% puts them on the triplet. Auto-play and Band both use it.",
    math: (v) => String.raw`\text{off-beat eighth moves } ${n(v / 6, 3)} \text{ beats late}`,
  },
  humanize: {
    title: "Humanize",
    short: "Every note lands up to 15 ms early or late and up to 20% softer or louder, so loops stop sounding machine-perfect. Auto-play and Band both use it.",
  },
  noiseDecay: {
    title: "Decay",
    short: "How long the noise lasts on its own: it fades 40 dB in this many seconds. 0 = as long as the note. Short values give a click or a snare rattle.",
  },
  noiseRes: {
    title: "Res",
    short: "How narrow and peaky the noise filter is. High = a whistling tone in the noise.",
    math: (v) => String.raw`Q = ${n(v, 1)}`,
    interacts: "With Band, high values turn noise into a pitched whoosh at Color.",
  },
  noiseSnap: {
    title: "Snap",
    short: "A short burst at the start of every note, for the crack of a drum hit.",
    math: () => String.raw`e^{-t/\tau}\ \text{burst, highpassed}`,
    interacts: "Plays even with the noise switched off.",
    choices: {
      off: "Off: no burst.",
      snare: "Snare: one sharp crack around 3–5 kHz.",
      clap: "Clap: three quick bursts, like several hands.",
    },
  },

  // --- Object ------------------------------------------------------------------
  objShape: {
    title: "Shape",
    short: "Which object is struck. Each has its own set of vibration modes (overtones).",
    math: () => String.raw`f_m = r_m \cdot f, \ r_m \text{ from the shape's physics}`,
    interacts: "Where you strike decides which of these modes sound.",
    choices: {
      bar: "Bar: like a xylophone key. Overtones at 2.76, 5.40, 8.93× (free-free beam): bright, inharmonic.",
      plate: "Plate: dense clusters of modes, gong-like.",
      membrane: "Drum: a circular skin. Overtones at 1.59, 2.14, 2.30× (Bessel zeros): tom and tabla tones.",
      bell: "Bell: hum, prime, tierce, quint and nominal partials, with a hum an octave below.",
      string: "String: nearly harmonic, slightly stretched by stiffness.",
    },
  },
  objMaterial: {
    title: "Material",
    short: "How long the object rings and how fast its high overtones die.",
    math: () => String.raw`\tau_m = \frac{T_\text{material} \cdot \text{decay}}{r_m^{\,\delta}}`,
    interacts: "Higher modes always fade sooner; damping δ sets how much sooner.",
    choices: {
      wood: "Wood: short and warm, highs vanish fast.",
      metal: "Metal: bright strike, ringing body.",
      glass: "Glass: clear, long, shimmering.",
      ceramic: "Ceramic: a dry clink between wood and glass.",
      skin: "Skin: soft, damped thud.",
    },
  },
  hardness: {
    title: "Hardness",
    short: "Mallet hardness. Soft = felt, warm and round; hard = metal, bright and clicky.",
    math: (v) => String.raw`t_\text{contact} = 6\text{ms} \cdot (0.25/6)^{${n(v)}}`,
    interacts: "Playing harder (velocity) also hardens the mallet.",
  },
  objDecay: {
    title: "Decay",
    short: "Scales how long every mode rings.",
    math: (v) => String.raw`\tau_m \times ${n(v)}`,
    interacts: "The voice envelope still cuts the sound off on release.",
  },
  stretch: {
    title: "Stretch",
    short: "Spreads the overtones apart (+) or squeezes them together (−). Changes the object's 'material' character.",
    math: (v) => String.raw`r_m' = r_m^{\,1 + ${n(v)}}`,
    interacts: "Small amounts are enough; large ones sound alien.",
  },
  objLevel: {
    title: "Level",
    short: "How loud the object is next to the oscillators.",
    math: (v) => String.raw`g = ${n(v)}`,
    interacts: "Clicking the object plays it alone.",
  },
  strikeX: {
    title: "Strike position",
    short: "Where the mallet hits. Striking on a still (dark) line silences the modes that bend there.",
    math: (v) => String.raw`a_m = \phi_m(${n(v)})`,
    interacts: "Drag the ball in the 3D view for the same thing.",
  },
  strikeY: {
    title: "Strike position (2nd axis)",
    short: "The other direction of the strike point, for plates, drums and bells.",
    math: (v) => String.raw`a_m = \phi_m(u, ${n(v)})`,
    interacts: "Center strikes on a drum excite the round modes; edge strikes the others.",
  },
  objMotion: {
    title: "Motion (view only)",
    short: "How far the 3D object visibly moves. Doesn't change the sound.",
    math: (v) => String.raw`\text{displacement} \times ${n(v)}`,
    interacts: "The animation is slowed down: the real vibration is far too fast to see.",
  },

  // --- Voice -----------------------------------------------------------------------
  attack: {
    title: "Attack",
    short: "Fade-in time when a note starts. Short = punchy, long = swelling pads.",
    math: (v) => String.raw`a(t) = t / ${n(Math.max(v, 0.006), 3)}\ \ (0 \le t \le A)`,
    interacts: "Under about 5 ms a click appears; very short attacks need the filter or drive to stay smooth.",
  },
  decay: {
    title: "Decay",
    short: "How long the level falls from the peak to the sustain level.",
    math: (v) => String.raw`a(t) = 1 - (1-S)\,\tfrac{t-A}{${n(v, 3)}}`,
    interacts: "With Sustain at 0 this is the whole length of a pluck.",
  },
  sustain: {
    title: "Sustain",
    short: "The level held while the key stays down, from silent (0) to full (1).",
    math: (v) => String.raw`a = ${n(v)}`,
    interacts: "Low sustain + short decay = plucks and drums; high = organs and pads.",
  },
  release: {
    title: "Release",
    short: "How long the sound fades after you let go.",
    math: (v) => String.raw`a(t) = a_\text{off}\, e^{-5(t - t_\text{off})/${n(v)}}`,
    interacts: "Long releases overlap the next notes; reverb adds more tail on top.",
  },
  voiceMode: {
    title: "Voice mode",
    short: "Whether notes can overlap, and how one note leads to the next.",
    math: () => String.raw`f(t) = f_1 \left(f_2/f_1\right)^{t/T_\text{glide}}`,
    interacts: "Glide only works in Mono and Legato.",
    choices: {
      poly: "Poly: every note its own voice. Chords work.",
      mono: "Mono: one note at a time; each new note restarts the envelope and glides.",
      legato: "Legato: one note; overlapping notes slide without restarting (808 slides).",
    },
  },
  glide: {
    title: "Glide",
    short: "How long the pitch slides from one note to the next in Mono or Legato.",
    math: (v) => String.raw`T_\text{glide} = ${n(v, 3)}\ \text{s}`,
    interacts: "Slides are exponential, so they sound even in every register.",
  },

  // --- Filter ----------------------------------------------------------------------
  filter1: {
    title: "Filter 1",
    short: "The main filter. Off passes the sound through untouched.",
    math: () => String.raw`H_1 = 1 \ \text{when off}`,
    interacts: "Filter 2 still works with Filter 1 off.",
  },
  filterType: {
    title: "Filter type",
    short: "What the filter keeps and removes.",
    math: () => String.raw`|H(f)| = \frac{1}{\sqrt{(1-x^2)^2 + (x/Q)^2}}, \ x = f/f_c`,
    interacts: "Formant and comb don't have a sweepable cutoff in the usual sense.",
    choices: {
      lowpass: "Lowpass: keeps everything below the cutoff. Darker as it closes. The classic synth filter.",
      highpass: "Highpass: keeps everything above. Thin, airy; removes body.",
      bandpass: "Bandpass: keeps a band around the cutoff. Nasal, telephone-like.",
      formant: "Formant: three peaks at a vowel's formants. Makes the sound talk (A E I O U).",
      comb: "Comb: a tiny tuned delay with feedback. Metallic, plucked-string or flanged tones.",
    },
  },
  cutoff: {
    title: "Cutoff",
    short: "Where the filter starts working. Low = dark and muffled, high = bright and open.",
    math: (v) => String.raw`f_c = ${n(v, 0)}\,\text{Hz} \cdot 2^{\frac{1}{2}\log_2(f/261.6)}`,
    interacts: "Follows the note halfway (key tracking). Resonance is loudest near it; envelopes and LFOs routed to Filter 1 sweep it.",
  },
  resonance: {
    title: "Res",
    short: "A boost right at the cutoff. Low = smooth, high = a whistling, squelchy peak.",
    math: (v) => String.raw`Q = 10^{${n(v, 1)}/20} = ${n(10 ** (v / 20))}`,
    interacts: "Matters most when the cutoff is near the note's harmonics; drive after it exaggerates the peak.",
  },
  vowel: {
    title: "Vowel",
    short: "Which vowel the formant filter speaks, sliding smoothly A → E → I → O → U.",
    math: () => String.raw`(F_1, F_2, F_3) \text{ interpolated between vowels}`,
    interacts: "Route an LFO to Filter 1 to make it 'talk'.",
  },
  filter2Type: {
    title: "Filter 2 type",
    short: "What the second filter keeps and removes.",
    math: () => String.raw`\text{notch: } |H| = \frac{|1-x^2|}{\sqrt{(1-x^2)^2 + (x/Q)^2}}`,
    interacts: "A highpass around 100 Hz is the most common use: it cleans mud.",
    choices: {
      lowpass: "Lowpass: a second darkening stage (steeper with Filter 1).",
      highpass: "Highpass: removes lows; great for cleaning mud.",
      bandpass: "Bandpass: keeps a band only.",
      notch: "Notch: cuts a narrow band, a hollow, phase-like hole.",
    },
  },
  filter2Routing: {
    title: "Routing",
    short: "Whether Filter 2 comes after Filter 1 or runs beside it.",
    math: () => String.raw`H_1 H_2 \ \text{vs.}\ 0.7(H_1 + H_2)`,
    interacts: "Parallel with two bandpasses makes a two-peak vocal sound.",
    choices: {
      serial: "Series: the sound goes through both, one after the other.",
      parallel: "Parallel: each filters the original and the results are mixed.",
    },
  },
  cutoff2: {
    title: "Cutoff",
    short: "Where Filter 2 starts working.",
    math: (v) => String.raw`f_c = ${n(v, 0)}\ \text{Hz}`,
    interacts: "Also follows the played note halfway.",
  },
  resonance2: {
    title: "Res",
    short: "Filter 2's peak at its cutoff.",
    math: (v) => String.raw`Q = 10^{${n(v, 1)}/20}`,
    interacts: "Filter 2 routes (Modulation) can sweep it.",
  },

  // --- Modulation controls --------------------------------------------------------
  lfoWave: {
    title: "LFO shape",
    short: "The shape of each LFO cycle.",
    math: () => String.raw`s(\phi), \ \phi \in [0, 1)`,
    interacts: "Square jumps between two values (trills, gates); ramps make rising or falling sweeps.",
    choices: {
      sine: "Sine: smooth back and forth. Vibrato, gentle wobble.",
      triangle: "Tri: straight up and down.",
      rampDown: "Saw ↓: jumps up, falls slowly.",
      rampUp: "Saw ↑: rises slowly, drops.",
      square: "Square: switches between two values.",
      custom: "Draw: your own shape.",
    },
  },
  lfoRate: {
    title: "Rate",
    short: "How fast the LFO cycles: per second, or synced to the BPM as a note length.",
    math: (v) => (typeof v === "number" ? String.raw`r = ${n(v)}\ \text{Hz}` : String.raw`r = 1/\text{(note length)}`),
    interacts: "Under ~10 Hz you hear movement; above ~20 Hz it turns into a tone (sidebands).",
  },
  polarity: {
    title: "Polarity",
    short: "Whether the modulator swings both ways around the setting or only pushes one way.",
    math: () => String.raw`\text{bipolar: } s \in [-1, 1], \quad \text{unipolar: } s \in [0, 1]`,
    interacts: "Vibrato wants bipolar; a filter envelope wants unipolar.",
    choices: {
      bipolar: "± Bipolar: swings above and below.",
      unipolar: "+ Unipolar: rises from the setting.",
    },
  },
  envStyle: {
    title: "Envelope style",
    short: "A standard four-stage shape, or one you draw.",
    math: () => String.raw`\text{ADSR or } s(t) = \text{curve}(t/L)`,
    interacts: "Drawn envelopes hold their last value until the note ends.",
    choices: {
      adsr: "ADSR: attack, decay, sustain, release.",
      curve: "Draw: any one-shot shape over a set length.",
    },
  },
  envAttack: {
    title: "Attack",
    short: "Time for this envelope to rise to its peak.",
    math: (v) => String.raw`s(t) = t/${n(Math.max(v, 0.002), 3)}`,
    interacts: "A short attack on Filter 1 (Hz) gives a 'pluck' opening.",
  },
  envDecay: {
    title: "Decay",
    short: "Time to fall from the peak to the sustain level.",
    math: (v) => String.raw`T_D = ${n(v, 3)}\ \text{s}`,
    interacts: "On a pitch route, decay is the length of a drum drop.",
  },
  envSustain: {
    title: "Sustain",
    short: "The level this envelope holds while the key is down.",
    math: (v) => String.raw`s = ${n(v)}`,
    interacts: "0 makes it a one-shot sweep.",
  },
  envRelease: {
    title: "Release",
    short: "Time for this envelope to return to rest after the key is released.",
    math: (v) => String.raw`s(t) = s_\text{off}\, e^{-4(t-t_\text{off})/${n(v)}}`,
    interacts: "Usually set near the Voice release so the sweep and the fade end together.",
  },
  envLength: {
    title: "Length",
    short: "How long the drawn envelope takes to play once.",
    math: (v) => (typeof v === "number" ? String.raw`L = ${n(v)}\ \text{s}` : String.raw`L = \text{note length at the BPM}`),
    interacts: "After it ends it holds its last value.",
  },
  routeSource: {
    title: "Source",
    short: "What does the moving: an LFO, an envelope, or something you play (velocity, mod wheel, aftertouch).",
    math: () => String.raw`s(t)`,
    interacts: "Velocity and key track are fixed for each note; LFOs and envelopes move during it.",
  },
  routeTarget: {
    title: "Target",
    short: "What gets moved: pitch, a filter, volume, drive, pan, or a wavetable's position.",
    math: () => String.raw`p(t) = p_0 + \text{amount}\cdot s(t)`,
    interacts: "Filter 1 moves in octaves; Filter 1 (Hz) in Hz, which can close it completely.",
  },
  routeAmount: {
    title: "Amount",
    short: "How far the source moves the target, in the target's own units (semitones, octaves, Hz, %, dB).",
    math: (v) => String.raw`\Delta p = ${n(v)} \cdot s(t)`,
    interacts: "Negative amounts move the target the other way.",
  },

  // --- Effects controls --------------------------------------------------------------
  ottDepth: {
    title: "Depth",
    short: "How much of the squashed signal is mixed in.",
    math: (v) => String.raw`\text{out} = ${n(1 - 0.6 * v)}\,x + ${n(v)}\,\text{OTT}(x)`,
    interacts: "High depth makes quiet tails as loud as attacks.",
  },
  distortion: {
    title: "Distortion type",
    short: "The shape of the drive curve, which decides the kind of harmonics added.",
    math: () => String.raw`y = c(x)`,
    interacts: "Asymmetric curves add even harmonics (warmer); symmetric ones odd (edgier).",
    choices: {
      softClip: "Soft clip: tanh, rounded and warm, like tape.",
      hardClip: "Hard clip: flat-topped, harsh, digital.",
      foldback: "Foldback: peaks fold back down, very bright and metallic.",
      asymmetric: "Asym: tilted tanh, adds even harmonics, tube-like.",
      fuzz: "Fuzz: extreme exponential clipping, a buzzing square-ish tone.",
    },
  },
  driveAmount: {
    title: "Drive",
    short: "How hard the signal hits the distortion curve.",
    math: (v) => String.raw`A = 1 + 64 \cdot ${n(v)} = ${n(1 + 64 * v, 1)}`,
    interacts: "Loudness is compensated, so more drive changes tone more than volume.",
  },
  preFilter: {
    title: "Pre-filter",
    short: "Soft saturation before the filter, so the filter shapes the grit.",
    math: (v) => String.raw`A_\text{pre} = 1 + 32 \cdot ${n(v)}`,
    interacts: "Different from Drive, which distorts after the filter.",
  },
  tone: {
    title: "Tone",
    short: "A lowpass after the distortion that tames fizz.",
    math: (v) => String.raw`f_c = ${n(v, 0)}\ \text{Hz}`,
    interacts: "Above 15.5 kHz it switches off.",
  },
  toneRes: {
    title: "Tone res",
    short: "A peak at the Tone cutoff.",
    math: (v) => String.raw`Q = 10^{${n(v, 1)}/20}`,
    interacts: "High values at a high Tone cutoff can get piercing.",
  },
  bits: {
    title: "Bit depth",
    short: "How many amplitude steps are kept. 16 = clean, 4 = crunchy, 2 = almost square.",
    math: (v) => String.raw`2^{${n(v, 0)}} = ${n(2 ** v, 0)}\ \text{levels}`,
    interacts: "Quiet sounds crush more, since they use fewer of the steps.",
  },
  rateDrop: {
    title: "Rate drop",
    short: "Lowers the sample rate, adding aliased tones. 0 = clean, 1 = very lo-fi.",
    math: (v) => String.raw`f_\text{hold} \approx f_s\,(1 - 0.92 \cdot ${n(v)})`,
    interacts: "Snapped to multiples of the note so the aliasing stays in key.",
  },
  ringRatio: {
    title: "Ratio",
    short: "The ring sine's frequency as a multiple of the note.",
    math: (v) => String.raw`f_\text{ring} = ${n(v)} \cdot f`,
    interacts: "Sidebands land at f·(n ± ratio): whole ratios stay harmonic.",
  },
  ringMix: {
    title: "Mix",
    short: "How much ring-modulated sound is mixed in.",
    math: (v) => String.raw`m = ${n(v)}`,
    interacts: "Small amounts add shimmer; full is pure metal.",
  },
  chorusMix: {
    title: "Mix",
    short: "How much of the wobbling copy is mixed in.",
    math: (v) => String.raw`m = ${n(v)}`,
    interacts: "Around 0.5 the doubling effect is strongest.",
  },
  chorusRate: {
    title: "Rate",
    short: "How fast the chorus wobbles.",
    math: (v) => (typeof v === "number" ? String.raw`r = ${n(v)}\ \text{Hz}` : String.raw`r = 1/\text{(note length)}`),
    interacts: "Slow = lush; fast = warbly vibrato.",
  },
  chorusDepth: {
    title: "Depth",
    short: "How far the delay wobbles, in milliseconds.",
    math: (v) => String.raw`D = ${n(v, 1)}\ \text{ms}`,
    interacts: "Deep and fast together detunes noticeably.",
  },
  delayTime: {
    title: "Time",
    short: "Gap between echoes: in seconds or as a note length.",
    math: (v) => (typeof v === "number" ? String.raw`T = ${n(v)}\ \text{s}` : String.raw`T = \text{note length at the BPM}`),
    interacts: "Under ~80 ms it sounds like a doubling (slapback) rather than echoes.",
  },
  delayFeedback: {
    title: "Feedback",
    short: "How much of each echo feeds the next. 0 = one echo, high = long trails.",
    math: (v) => String.raw`g = ${n(v)}, \ \text{echo } k \text{ at } g^{k-1}`,
    interacts: "Echo k is ≈ 20·log₁₀(g^{k−1}) dB down.",
  },
  delayMix: {
    title: "Mix",
    short: "How loud the echoes are against the dry sound.",
    math: (v) => String.raw`m = ${n(v)}`,
    interacts: "Shared by all notes.",
  },
  reverbDecay: {
    title: "Decay",
    short: "How long the reverb tail lasts: small room to cathedral.",
    math: (v) => String.raw`h(t) \propto e^{-6.9\,t/${n(v)}}\ (\text{RT}_{60} = ${n(v)}\,\text{s})`,
    interacts: "Long decays with fast notes blur everything; pair with lower mix.",
  },
  reverbMix: {
    title: "Mix",
    short: "How much reverb is heard.",
    math: (v) => String.raw`m = ${n(v)}`,
    interacts: "Drums usually want less than pads.",
  },

  // --- Keyboard and top bar ---------------------------------------------------------
  key: {
    title: "Key",
    short: "The root note of the on-screen keys and auto-play.",
    math: () => String.raw`f = 440 \cdot 2^{(m - 69)/12}`,
    interacts: "Together with Scale it decides the 8 notes on the keys.",
  },
  kbOctave: {
    title: "Octave",
    short: "Which octave the keys start in. 4 is middle C (Logic and Ableton call it 3).",
    math: (v) => String.raw`m = 12\,(${n(v, 0)} + 1) + \text{key}`,
    interacts: "The sound's own oscillator octaves stack on top of this.",
  },
  scale: {
    title: "Scale",
    short: "Which notes the 8 keys and auto-play use.",
    extra: (chords) => (chords ? `Chords in this key: ${chords}` : null),
    math: () => String.raw`\text{steps in semitones from the key}`,
    interacts: "Pentatonic scales can't play a wrong note against each other.",
  },
  bpm: {
    title: "BPM",
    short: "Tempo for auto-play and everything synced to the beat (LFOs, envelopes, delay, chorus).",
    math: (v) => String.raw`\text{beat} = 60/${n(v, 0)} = ${n(60 / v, 3)}\ \text{s}`,
    interacts: "Changing it re-times every synced modulator at once.",
  },
  density: {
    title: "Notes",
    short: "How busy auto-play is: Sparse (half and whole notes), Normal (mostly quarters) or Busy (eighths).",
    interacts: "Busy with long releases gets muddy.",
  },
  newSound: {
    title: "New sound",
    short: "Randomizes the sound on bar lines while auto-play runs.",
    interacts: "Respects every section lock and category lock.",
  },
  band: {
    title: "Band",
    short: "A fixed 4-bar loop of drums, bass and lead in your key and scale, at the synth's BPM.",
    math: () => String.raw`t_\text{step} = \frac{60}{\text{BPM} \cdot 4}`,
    interacts: "Bass and lead are leveled by how loud they sound, drums by measured hit level; Volume sets the balance on top.",
  },
  bandStyle: {
    title: "Style",
    short: "Which loop plays: its drum pattern, bass line, lead melody and chord progression.",
    math: () => String.raw`\text{note} = \text{scale}\big(\text{chord root} + \text{tone}\big)`,
    interacts: "Bass and lead are written against each bar's chord, so every style works in any key and scale.",
    choices: {
      house: "House: four-on-the-floor kick, offbeat bass, open hats (I vi IV V).",
      synthpop: "Synthpop: driving eighth-note bass under a singable lead (I V vi IV).",
      hiphop: "Hip-hop: laid-back kick and snare, long bass notes (I IV vi V).",
      techno: "Techno: relentless kick, rolling sixteenth bass, short stabs (i i VI VII).",
    },
  },
  randomize: {
    title: "Randomize",
    short: "Rolls a new sound guided by the four categories (Type, Character, Motion, Space).",
    interacts: "Frozen sections and locked categories are kept.",
  },
  chaos: {
    title: "Chaos",
    short: "Rolls every unlocked setting evenly across its whole range: anything can happen.",
    math: () => String.raw`p \sim \mathcal{U}(\min,\max), \ \text{frequencies} \sim \log\mathcal{U}`,
    interacts: "Keeps at least one sound source and caps resonance at high cutoffs.",
  },
};

// The explanation for one option of a choice group.
export function getChoiceText(id, choice) {
  return explanations[id]?.choices?.[choice];
}
