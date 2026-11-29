// Everything Randomize knows about sound, as data: one table per axis.
//
// Each axis (Quality, Type, Character, Motion, Space, Transient, Density,
// Register) has one profile per option. A profile doesn't pick one sound: it
// sets the ranges, odds and nudges the roll works within (see rollPatch.js),
// so every roll lands somewhere different in the same region.
//
// Conventions:
// - A chance is a probability from 0 to 1.
// - A range is [min, max]; ranges with a third number give the decimals
//   the value is rounded to.
// - "Per layer" lists give a value for each oscillator layer in order; layers
//   past the end of the list use its last value.
// - In oscOn lists, true and false are fixed, and a number is the chance that
//   layer is on.

// Quality: how wild the roll is overall. Picked fresh on every roll.
export const qualityProfiles = {
  clean: {
    oscOn: [true, true, 0.45, false, false],
    // Odds each effect is on before the Type, Character and Space nudges.
    effects: { noise: 0.25, chorus: 0.65, delay: 0.35, bitcrush: 0.08, ring: 0.08, reverb: 0.35 },
    driveMax: 0.16, crushMax: 0.18, ringMax: 0.18, delayMax: 0.22, reverbMax: 0.18,
    // Odds each upper layer is on, before the other axes' bonuses.
    layerChance: 0.12,
    drawWaveChance: 0.04,
    // Scales FM and sync odds and amounts, and filter drive.
    wildness: 0.4,
    secondFilterChance: 0.25,
    filterDriveChanceFloor: 0,
    noiseMaxFloor: 0,
    driveMin: 0,
    toneCutoffMin: 2800,
    toneResonanceMax: 4.2,
    filterResonanceCap: 4.8,
    glideMax: 0.22,
    chorusDepthMax: 10,
    ottChance: 0.08,
    ottDepthMax: 0.5,
    modulatorChance: 0.12,
    // Distortion types when the character doesn't name its own.
    distortion: ["softClip", "asymmetric"],
  },
  balanced: {
    oscOn: [true, true, 0.8, 0.38, 0.22],
    effects: { noise: 0.55, chorus: 0.65, delay: 0.55, bitcrush: 0.3, ring: 0.28, reverb: 0.55 },
    driveMax: 0.42, crushMax: 0.48, ringMax: 0.38, delayMax: 0.38, reverbMax: 0.28,
    layerChance: 0.34,
    drawWaveChance: 0.1,
    wildness: 1,
    secondFilterChance: 0.25,
    filterDriveChanceFloor: 0,
    noiseMaxFloor: 0,
    driveMin: 0,
    toneCutoffMin: 2800,
    toneResonanceMax: 4.2,
    filterResonanceCap: Infinity,
    glideMax: 0.22,
    chorusDepthMax: 16,
    ottChance: 0.3,
    ottDepthMax: 0.9,
    modulatorChance: 0.25,
    // null: any distortion type.
    distortion: null,
  },
  industrial: {
    oscOn: [true, true, true, 0.72, 0.52],
    effects: { noise: 0.78, chorus: 0.38, delay: 0.48, bitcrush: 0.62, ring: 0.55, reverb: 0.62 },
    driveMax: 0.82, crushMax: 0.74, ringMax: 0.62, delayMax: 0.42, reverbMax: 0.36,
    layerChance: 0.5,
    drawWaveChance: 0.18,
    wildness: 1.5,
    secondFilterChance: 0.45,
    filterDriveChanceFloor: 0.5,
    noiseMaxFloor: 0.032,
    driveMin: 0.18,
    toneCutoffMin: 1200,
    toneResonanceMax: 6.5,
    filterResonanceCap: Infinity,
    glideMax: 0.35,
    chorusDepthMax: 16,
    ottChance: 0.55,
    ottDepthMax: 0.9,
    modulatorChance: 0.4,
    distortion: null,
  },
};

// Type: the job the sound does.
// - octave: per layer, a fixed octave or an [min, max] range.
// - gain: per layer [min] and [max] levels; cleanMax replaces max on Clean.
// - attack, decay, sustain, release: [min, max, decimals] (seconds, or level
//   for sustain).
// - cutoff (Hz), resonance and envelope (filter envelope depth, cents of
//   cutoff) are [min, max] ranges.
// - effectBias: added to each effect's odds.
// - transients: the Transients this type may roll (missing: any). Pads keep
//   their swell and sustain, plucks their quick start.
// - oscOn: as above; a false layer stays off whatever the Density, and if
//   the list ends in false, so do the layers past its end.
// Drums (kick through perc) play a recipe (lib/drumPatches.js), shaped by
// each Character, Motion and Space's `drum` field, so their profile here is
// only what the recipe leaves open: crush (the bitcrush odds, before
// Character's bitcrush bias), and lfoTargets and lfoRate (which LFO a Motion
// may add).
export const typeProfiles = {
  lead: {
    oscOn: [true, true, 0.75, 0.28, 0.16],
    waves: ["saw", "square", "triangle"],
    octave: [[0, 1], [0, 1], [-1, 1], [0, 2]],
    gain: { min: [0.12, 0.12, 0.12, 0.04], max: [0.46], cleanMax: [0.32] },
    attack: [0.003, 0.055, 3], decay: [0.05, 0.32, 3], sustain: [0.42, 0.92, 2], release: [0.08, 0.62, 2],
    filter: ["lowpass"], cutoff: [1800, 11500], resonance: [0.4, 8.5], envelope: [600, 7200],
    lfoTargets: ["off", "pitch", "filter"], lfoRate: [0.12, 6],
    effectBias: { noise: 0, chorus: 0.1, delay: 0.08, bitcrush: 0, ring: 0, reverb: 0 },
  },
  pad: {
    transients: ["soft", "smear", "punch"],
    oscOn: [true, true, true, 0.72, 0.42],
    waves: ["sine", "saw", "triangle"],
    octave: [[-1, 1], [0, 1], [0, 1], [0, 2]],
    gain: { min: [0.08, 0.08, 0.08, 0.03], max: [0.34], cleanMax: [0.26] },
    attack: [0.22, 1, 3], decay: [0.24, 1, 3], sustain: [0.66, 1, 2], release: [0.75, 2, 2],
    filter: ["lowpass"], cutoff: [650, 6200], resonance: [0.2, 4.2], envelope: [-700, 2600],
    lfoTargets: ["filter", "pitch"], lfoRate: [0.05, 1.2],
    effectBias: { noise: -0.12, chorus: 0.28, delay: 0.1, bitcrush: -0.2, ring: -0.22, reverb: 0.34 },
  },
  bass: {
    transients: ["soft", "pick", "punch", "click", "snap"],
    oscOn: [true, true, 0.46, false, false],
    waves: ["sine", "saw", "square", "triangle"],
    octave: [[-2, -1], [-1, -1], [-1, 0], [-1, -1]],
    gain: { min: [0.18, 0.08], max: [0.5], cleanMax: [0.34] },
    attack: [0.001, 0.035, 3], decay: [0.04, 0.28, 3], sustain: [0.35, 0.82, 2], release: [0.04, 0.32, 2],
    filter: ["lowpass"], cutoff: [180, 2800], resonance: [0.2, 6], envelope: [0, 4800],
    lfoTargets: ["off", "filter"], lfoRate: [0.08, 4],
    effectBias: { noise: -0.18, chorus: -0.18, delay: -0.28, bitcrush: 0.03, ring: -0.08, reverb: -0.3 },
  },
  pluck: {
    transients: ["pick", "punch", "click", "snap"],
    oscOn: [true, true, 0.38, false, false],
    waves: ["saw", "square", "triangle"],
    octave: [[0, 1], [0, 1], [-1, 1], [0, 1]],
    gain: { min: [0.1, 0.1, 0.05], max: [0.42], cleanMax: [0.3] },
    attack: [0.001, 0.018, 3], decay: [0.12, 0.6, 3], sustain: [0.02, 0.28, 2], release: [0.04, 0.34, 2],
    filter: ["lowpass"], cutoff: [900, 9400], resonance: [0.8, 10], envelope: [1200, 8000],
    lfoTargets: ["off", "filter"], lfoRate: [0.12, 5],
    effectBias: { noise: -0.06, chorus: -0.08, delay: 0.18, bitcrush: 0.04, ring: -0.04, reverb: -0.06 },
  },
  kick: { crush: 0.12, lfoTargets: ["pitch", "off"], lfoRate: [6, 12] },
  snare: { crush: 0.12, lfoTargets: ["off", "filter"], lfoRate: [0.2, 8] },
  clap: { crush: 0.12, lfoTargets: ["off"], lfoRate: [0.1, 2] },
  hat: { crush: 0.12, lfoTargets: ["off"], lfoRate: [0.1, 2] },
  cymbal: { crush: 0.12, lfoTargets: ["off", "filter"], lfoRate: [0.05, 3] },
  tom: { crush: 0.12, lfoTargets: ["pitch", "off"], lfoRate: [3, 10] },
  rim: { crush: 0.12, lfoTargets: ["off"], lfoRate: [0.1, 2] },
  perc: { crush: 0.12, lfoTargets: ["off", "pitch", "filter"], lfoRate: [0.2, 9] },
  // FX play a recipe too (lib/fxPatches.js), shaded the same way as drums.
  fx: { crush: 0.1, lfoTargets: ["off", "filter", "pitch"], lfoRate: [0.1, 8] },
};

// Character: what the sound sounds like. Everything an option does is here.
// - waves: replaces the Type's wave choices (null keeps them).
// - cutoffScale, toneScale: multiply Filter 1's cutoff range and the Tone
//   filter's.
// - resonanceAdd, driveAdd: added to the rolled resonance and drive.
// - effectBias: added to each effect's odds.
// - distortion: the distortion types to pick from (null: Quality decides).
// - forceFilter: Filter 1's type (never on a bass).
// - extraLayers: added to the odds of each upper oscillator layer.
// - jaggedWaves: drawn waves get jagged shapes.
// - fmChance: odds an oscillator gets FM (times Quality's wildness).
// - syncChance: odds a lead, bass or pluck oscillator gets sync (times
//   wildness; other types get 0.05).
// - formantChance, combChance: odds Filter 1 is a formant or comb filter.
// - filterDriveChance: odds of drive into Filter 1.
// - noiseMax: the loudest the noise gets (non-drum types).
// - drum: what it does to a drum recipe (any field may be left out):
//   tone, filter (multiply the Tone and Filter 1 cutoffs), resonance (added
//   to Filter 1's), drive (added to the drive amount), distortion (the types
//   to pick from), ring (chance of ring mod, on drums with oscillators: on
//   pure noise it only shifts the hiss; hats and cymbals already have it),
//   noise (multiplies the noise level), decay (multiplies the length),
//   reverb (added to the reverb mix), object (a struck object of that
//   material rings under the drum on `chance` of rolls; the perc, which is
//   already an object, always takes the material).
export const characterProfiles = {
  neutral: {
    waves: null, cutoffScale: 1, toneScale: 1, driveAdd: 0, resonanceAdd: 0,
    effectBias: {}, distortion: null,
    extraLayers: 0, jaggedWaves: false, fmChance: 0.06, syncChance: 0.05, formantChance: 0.04, combChance: 0.03,
    filterDriveChance: 0.15, noiseMax: 0.018,
    drum: {},
  },
  metallic: {
    waves: ["saw", "square"], cutoffScale: 1.28, toneScale: 1.38, driveAdd: 0.08, resonanceAdd: 2.2,
    effectBias: { ring: 0.34, bitcrush: 0.14, chorus: -0.1, reverb: 0.04 }, distortion: ["foldback", "hardClip", "asymmetric"],
    extraLayers: 0.12, jaggedWaves: true, fmChance: 0.2, syncChance: 0.2, formantChance: 0.04, combChance: 0.2,
    filterDriveChance: 0.15, noiseMax: 0.018,
    drum: { tone: 1.3, filter: 1.15, resonance: 1, drive: 0.06, distortion: ["foldback", "hardClip"], ring: 0.6, decay: 1.1, object: { material: "metal", chance: 0.8 } },
  },
  dreamy: {
    waves: ["sine", "triangle", "saw"], cutoffScale: 0.86, toneScale: 0.82, driveAdd: -0.04, resonanceAdd: -0.4,
    effectBias: { chorus: 0.34, delay: 0.28, reverb: 0.36, bitcrush: -0.14, ring: -0.12 }, distortion: ["softClip", "asymmetric"],
    extraLayers: 0.12, jaggedWaves: false, fmChance: 0.06, syncChance: 0.05, formantChance: 0.18, combChance: 0.03,
    filterDriveChance: 0.15, noiseMax: 0.018,
    drum: { tone: 0.8, decay: 1.25, drive: -0.05, reverb: 0.15 },
  },
  dark: {
    waves: ["sine", "triangle", "square"], cutoffScale: 0.52, toneScale: 0.48, driveAdd: 0.02, resonanceAdd: 0,
    effectBias: { delay: -0.04, reverb: 0.08, noise: -0.04 }, distortion: ["softClip", "asymmetric"],
    extraLayers: 0, jaggedWaves: false, fmChance: 0.06, syncChance: 0.05, formantChance: 0.04, combChance: 0.03,
    filterDriveChance: 0.15, noiseMax: 0.018,
    drum: { tone: 0.5, filter: 0.6, noise: 0.7 },
  },
  bright: {
    waves: ["saw", "square", "triangle"], cutoffScale: 1.45, toneScale: 1.55, driveAdd: 0.02, resonanceAdd: 0.8,
    effectBias: { noise: 0.08, delay: 0.04 }, distortion: null,
    extraLayers: 0, jaggedWaves: false, fmChance: 0.2, syncChance: 0.05, formantChance: 0.04, combChance: 0.03,
    filterDriveChance: 0.15, noiseMax: 0.018,
    drum: { tone: 1.5, filter: 1.3, noise: 1.35 },
  },
  gritty: {
    waves: ["saw", "square"], cutoffScale: 1.05, toneScale: 1.08, driveAdd: 0.18, resonanceAdd: 0.6,
    effectBias: { noise: 0.2, bitcrush: 0.28, ring: 0.08, reverb: -0.04 }, distortion: ["hardClip", "fuzz", "asymmetric"],
    extraLayers: 0, jaggedWaves: true, fmChance: 0.06, syncChance: 0.2, formantChance: 0.04, combChance: 0.03,
    filterDriveChance: 0.5, noiseMax: 0.032,
    drum: { drive: 0.25, distortion: ["hardClip", "fuzz", "asymmetric"], noise: 1.2 },
  },
  hollow: {
    waves: ["square", "triangle", "saw"], cutoffScale: 0.78, toneScale: 0.72, driveAdd: 0.04, resonanceAdd: 3.2,
    effectBias: { chorus: -0.04, ring: 0.1, reverb: 0.08 }, distortion: ["foldback", "asymmetric", "softClip"],
    forceFilter: ["bandpass"],
    extraLayers: 0, jaggedWaves: false, fmChance: 0.06, syncChance: 0.05, formantChance: 0.18, combChance: 0.03,
    filterDriveChance: 0.15, noiseMax: 0.018,
    drum: { filter: 0.8, resonance: 2.5, decay: 0.85, ring: 0.15 },
  },
  buzzy: {
    waves: ["saw", "square"], cutoffScale: 1.22, toneScale: 1.34, driveAdd: 0.1, resonanceAdd: 1.1,
    effectBias: { noise: 0.1, bitcrush: 0.08, chorus: -0.04, ring: 0.02 }, distortion: ["softClip", "asymmetric", "fuzz"],
    extraLayers: 0.12, jaggedWaves: true, fmChance: 0.06, syncChance: 0.2, formantChance: 0.04, combChance: 0.03,
    filterDriveChance: 0.5, noiseMax: 0.018,
    drum: { drive: 0.15, distortion: ["fuzz", "asymmetric"], noise: 1.15 },
  },
  thick: {
    waves: ["saw", "square", "triangle"], cutoffScale: 0.86, toneScale: 0.78, driveAdd: 0.06, resonanceAdd: -0.5,
    effectBias: { chorus: 0.22, reverb: 0.02, bitcrush: -0.08, ring: -0.12 }, distortion: ["softClip", "asymmetric"],
    extraLayers: 0.12, jaggedWaves: false, fmChance: 0.06, syncChance: 0.05, formantChance: 0.04, combChance: 0.03,
    filterDriveChance: 0.15, noiseMax: 0.018,
    drum: { tone: 0.85, decay: 1.2, drive: 0.06 },
  },
  warm: {
    waves: ["sine", "triangle", "saw"], cutoffScale: 0.7, toneScale: 0.62, driveAdd: 0.04, resonanceAdd: -0.8,
    effectBias: { chorus: 0.08, reverb: 0.12, bitcrush: -0.2, ring: -0.18, noise: -0.08 }, distortion: ["softClip"],
    extraLayers: 0, jaggedWaves: false, fmChance: 0.06, syncChance: 0.05, formantChance: 0.04, combChance: 0.03,
    filterDriveChance: 0.15, noiseMax: 0.018,
    drum: { tone: 0.6, filter: 0.8, drive: 0.04, distortion: ["softClip"], noise: 0.8, object: { material: "wood", chance: 0 } },
  },
  glassy: {
    waves: ["sine", "triangle", "square"], cutoffScale: 1.36, toneScale: 1.42, driveAdd: -0.05, resonanceAdd: 1.4,
    effectBias: { chorus: 0.2, delay: 0.12, reverb: 0.22, bitcrush: -0.14, noise: -0.04 }, distortion: ["softClip", "foldback"],
    extraLayers: 0.12, jaggedWaves: false, fmChance: 0.2, syncChance: 0.05, formantChance: 0.18, combChance: 0.03,
    filterDriveChance: 0.15, noiseMax: 0.018,
    drum: { tone: 1.4, filter: 1.2, decay: 1.1, ring: 0.25, reverb: 0.08, object: { material: "glass", chance: 0.5 } },
  },
};

// Motion: how the sound moves.
// - targets: what the main LFO may move ("off", "pitch", "filter").
// - rate: LFO speed range (Hz); pitchDepth (cents) and filterDepth (Hz).
// - extraLayers: added to the odds of each upper oscillator layer.
// - modulatorBonus: added to the odds of each extra modulator shape.
// - freeRunning: the LFO runs at its own speed instead of on the beat.
// - drum: pitch multiplies a drum's pitch drop; lfo is the chance the
//   Motion's LFO plays on a drum too (where the drum's type allows it).
export const motionProfiles = {
  still: { targets: ["off"], rate: [0.05, 0.4], pitchDepth: [0, 8], filterDepth: [0, 80], extraLayers: 0, modulatorBonus: -0.1, freeRunning: true, drum: { pitch: 0.75, lfo: 0 } },
  subtle: { targets: ["off", "filter", "pitch"], rate: [0.05, 1.4], pitchDepth: [2, 18], filterDepth: [60, 550], extraLayers: 0, modulatorBonus: 0, freeRunning: true, drum: { pitch: 1, lfo: 0.2 } },
  pulse: { targets: ["filter"], rate: [0.5, 5.5], pitchDepth: [0, 12], filterDepth: [450, 1900], extraLayers: 0.06, modulatorBonus: 0.12, freeRunning: false, drum: { pitch: 1, lfo: 0.6 } },
  wobble: { targets: ["filter", "pitch"], rate: [0.18, 4.2], pitchDepth: [12, 45], filterDepth: [700, 2800], extraLayers: 0.06, modulatorBonus: 0.15, freeRunning: false, drum: { pitch: 1.15, lfo: 0.7 } },
  vibrato: { targets: ["pitch"], rate: [3.5, 7.5], pitchDepth: [10, 40], filterDepth: [0, 300], extraLayers: 0.06, modulatorBonus: 0.05, freeRunning: true, drum: { pitch: 1, lfo: 0.7 } },
  chaotic: { targets: ["pitch", "filter"], rate: [2, 12], pitchDepth: [30, 120], filterDepth: [900, 4000], extraLayers: 0.06, modulatorBonus: 0.2, freeRunning: false, drum: { pitch: 1.4, lfo: 0.85 } },
};

// Space: where the sound sits.
// - chorus, delay, reverb: added to each effect's odds.
// - *Mix, delayFeedback, reverbDecay (seconds), delayTime (seconds):
//   [min, max] ranges.
// - extraLayers: added to the odds of each upper oscillator layer.
// - drum: reverb multiplies a drum recipe's reverb mix (its decay comes from
//   reverbDecay above); delay and chorus are the chances they come on.
export const spaceProfiles = {
  dry: { chorus: -0.55, delay: -0.55, reverb: -0.6, chorusMix: [0, 0.08], delayMix: [0, 0.06], delayFeedback: [0, 0.08], reverbMix: [0, 0.05], reverbDecay: [0.2, 0.55], extraLayers: 0, drum: { reverb: 0, delay: 0, chorus: 0 } },
  room: { chorus: -0.08, delay: -0.18, reverb: 0.12, chorusMix: [0.02, 0.16], delayMix: [0, 0.1], delayFeedback: [0.02, 0.14], reverbMix: [0.04, 0.16], reverbDecay: [0.35, 1.2], extraLayers: 0, drum: { reverb: 1, delay: 0, chorus: 0 } },
  slap: { chorus: -0.18, delay: 0.18, reverb: -0.08, chorusMix: [0, 0.12], delayMix: [0.08, 0.22], delayFeedback: [0.04, 0.18], reverbMix: [0, 0.11], reverbDecay: [0.25, 0.9], delayTime: [0.055, 0.14], extraLayers: 0, drum: { reverb: 0.7, delay: 0.6, chorus: 0 } },
  wide: { chorus: 0.34, delay: 0.02, reverb: 0.08, chorusMix: [0.16, 0.42], delayMix: [0.03, 0.16], delayFeedback: [0.06, 0.24], reverbMix: [0.06, 0.22], reverbDecay: [0.7, 2.4], extraLayers: 0.08, drum: { reverb: 1.6, delay: 0.1, chorus: 0.35 } },
  scattered: { chorus: 0.18, delay: 0.08, reverb: 0.04, chorusMix: [0.08, 0.28], delayMix: [0.04, 0.18], delayFeedback: [0.05, 0.26], reverbMix: [0.03, 0.18], reverbDecay: [0.55, 1.8], extraLayers: 0.08, drum: { reverb: 1.3, delay: 0.35, chorus: 0.2 } },
  echo: { chorus: 0, delay: 0.35, reverb: 0.06, chorusMix: [0.02, 0.22], delayMix: [0.16, 0.42], delayFeedback: [0.18, 0.55], reverbMix: [0.03, 0.2], reverbDecay: [0.55, 2], extraLayers: 0.08, drum: { reverb: 1.2, delay: 0.8, chorus: 0 } },
};

// Transient: how the sound starts. Multipliers on the Type's envelope times
// and sustain, and on the noise level.
export const transientProfiles = {
  soft: { attack: 2.5, decay: 1.25, sustain: 1.1, release: 1.45, noiseScale: 0.85 },
  pick: { attack: 0.55, decay: 0.62, sustain: 0.38, release: 0.7, noiseScale: 0.75 },
  punch: { attack: 0.55, decay: 0.85, sustain: 0.85, release: 0.82, noiseScale: 0.9 },
  click: { attack: 0.32, decay: 0.55, sustain: 0.28, release: 0.55, noiseScale: 0.65 },
  snap: { attack: 0.28, decay: 0.5, sustain: 0.2, release: 0.55, noiseScale: 0.72 },
  smear: { attack: 1.2, decay: 1.7, sustain: 1.15, release: 2.2, noiseScale: 0.8 },
};

// Density: how many layers.
// - profileBias, typeBias: added to the two odds each upper layer must pass.
// - upperDropoff: taken off those odds for each layer above the third.
// - upperLayerChance: a second chance for layers 4 and up.
// - detuneScale, gainScale: multiply the detune range and the layer levels.
// - unison: layers keep to the Type's first two octaves.
// - unisonVoices: unison on the first `below` layers, [min voices, max
//   voices, min spread, max spread], on `odds` of those layers if given.
export const densityProfiles = {
  lean: { profileBias: -0.18, typeBias: -0.16, upperDropoff: 0.08, detuneScale: 0.75, gainScale: 1, upperLayerChance: 0 },
  focused: { profileBias: -0.06, typeBias: -0.04, upperDropoff: 0.055, detuneScale: 0.9, gainScale: 1, upperLayerChance: 0.04 },
  layered: { profileBias: 0, typeBias: 0, upperDropoff: 0.035, detuneScale: 1, gainScale: 1, upperLayerChance: 0.1 },
  unison: {
    profileBias: 0.16, typeBias: 0.16, upperDropoff: 0.02, detuneScale: 0.65, gainScale: 0.88, unison: true, upperLayerChance: 0.34,
    unisonVoices: { below: 2, range: [3, 5, 12, 30] },
  },
  stacked: {
    profileBias: 0.2, typeBias: 0.18, upperDropoff: 0.015, detuneScale: 1.18, gainScale: 0.9, upperLayerChance: 0.44,
    unisonVoices: { below: 2, range: [2, 3, 10, 22], odds: 0.5 },
  },
  swarm: {
    profileBias: 0.34, typeBias: 0.28, upperDropoff: 0, detuneScale: 1.45, gainScale: 0.75, upperLayerChance: 0.56,
    unisonVoices: { below: 3, range: [5, 7, 20, 45] },
  },
};

// Register: how high or low. shift moves every layer's octave; cutoffScale
// multiplies Filter 1's cutoff range; wide spreads layers across octaves.
export const registerProfiles = {
  low: { shift: -1, cutoffScale: 0.78, wide: false },
  mid: { shift: 0, cutoffScale: 1, wide: false },
  high: { shift: 1, cutoffScale: 1.22, wide: false },
  spread: { shift: 0, cutoffScale: 1.04, wide: true },
};

// A value for this layer from a per-layer list (past the end: its last).
export function perLayer(list, index) {
  return list[Math.min(index, list.length - 1)];
}
