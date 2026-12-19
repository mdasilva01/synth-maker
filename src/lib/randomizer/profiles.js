// Everything Randomize knows about sound, as data: one table per axis.
//
// Each axis (Quality, Type, Character, Motion, Density) has one profile per
// option. A profile doesn't pick one sound: it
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

// Quality: how wild the roll is overall.
export const qualityProfiles = {
  clean: {
    oscOn: [true, true, 0.8, 0.3, 0.15],
    // Odds each effect is on before the Type and Character nudges.
    effects: { noise: 0.25, chorus: 0.4, delay: 0.3, bitcrush: 0.03, ring: 0.03, reverb: 0.35 },
    // Odds the drive is on, before the Character's `drive` nudge.
    driveChance: 0.15,
    driveMax: 0.16, crushMax: 0.18, ringMax: 0.18,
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
    toneCutoffMax: 10000,
    toneResonanceMax: 4.2,
    filterResonanceCap: 4.8,
    glideMax: 0.22,
    chorusDepthMax: 10,
    ottChance: 0.04,
    ottDepthMax: 0.5,
    modulatorChance: 0.12,
    // Distortion types when the character doesn't name its own.
    distortion: ["softClip", "asymmetric"],
    // On FX recipes: see `more` under Character.
    drum: { driveScale: 0.35, decay: 0.9, reverbScale: 0.8, noCrush: true },
  },
  balanced: {
    oscOn: [true, true, 1, 0.65, 0.4],
    effects: { noise: 0.55, chorus: 0.35, delay: 0.35, bitcrush: 0.1, ring: 0.1, reverb: 0.5 },
    driveChance: 0.35,
    driveMax: 0.42, crushMax: 0.48, ringMax: 0.38,
    layerChance: 0.34,
    drawWaveChance: 0.1,
    wildness: 1,
    secondFilterChance: 0.25,
    filterDriveChanceFloor: 0,
    noiseMaxFloor: 0,
    // Drive changes the sound most in its first fifth (data/sweep), so a
    // floor keeps Balanced's drive clearly past Clean's.
    driveMin: 0.1,
    toneCutoffMin: 2800,
    toneCutoffMax: 10000,
    toneResonanceMax: 4.2,
    filterResonanceCap: Infinity,
    glideMax: 0.22,
    chorusDepthMax: 16,
    ottChance: 0.12,
    ottDepthMax: 0.9,
    modulatorChance: 0.25,
    // null: any distortion type.
    distortion: null,
    drum: { ott: 0.08, ottDepth: [0.2, 0.5] },
  },
  industrial: {
    oscOn: [true, true, true, 0.85, 0.65],
    effects: { noise: 0.78, chorus: 0.2, delay: 0.25, bitcrush: 0.4, ring: 0.35, reverb: 0.4 },
    driveChance: 0.6,
    driveMax: 0.82, crushMax: 0.74, ringMax: 0.62,
    layerChance: 0.5,
    drawWaveChance: 0.18,
    wildness: 1.5,
    secondFilterChance: 0.45,
    filterDriveChanceFloor: 0.3,
    noiseMaxFloor: 0.16,
    driveMin: 0.18,
    // Industrial's grit is drive, crush and ring: the Tone filter after
    // them stays lower, so the grit doesn't turn to fizz.
    toneCutoffMin: 2500,
    toneCutoffMax: 7000,
    toneResonanceMax: 6.5,
    filterResonanceCap: Infinity,
    glideMax: 0.35,
    chorusDepthMax: 16,
    ottChance: 0.25,
    ottDepthMax: 0.75,
    modulatorChance: 0.4,
    distortion: null,
    drum: { driveAdd: 0.2, distortion: ["hardClip", "fuzz", "asymmetric"], distortionChance: 0.6, crush: 0.2, ring: 0.15, noise: 1, tone: 0.7, ott: 0.35, ottDepth: [0.4, 0.85] },
  },
};

// Type: the job the sound does.
// - octave: per layer, a fixed octave or an [min, max] range.
// - gain: per layer [min] and [max] levels; cleanMax replaces max on Clean.
// - attack, decay, sustain, release: [min, max, decimals] (seconds, or level
//   for sustain). Each range covers every good shape for the type, from
//   snappy to soft.
// - cutoff (Hz), resonance and envelope (filter envelope depth, cents of
//   cutoff) are [min, max] ranges.
// - effectBias: added to each effect's odds.
// - keytrack: [min, max] % the filters follow the played note (both filters,
//   rolled apart): a bass stays dark up high, a pluck brightens.
// - velocityFilter: odds playing harder opens the filter envelope further
//   (its route scaled via velocity).
// - shaperLength: stretches the one-shot shapers' lengths (lib/shapes.js).
// - spreadChance: odds the layers spread across octaves instead of stacking.
// - oscOn: as above, one entry per oscillator slot (8). It's the ceiling:
//   a slot the Type doesn't roll stays off, whatever Quality and Density
//   say. Density's typeBias shifts each number (never below 1%), so every
//   slot keeps some chance.
// FX (riser, downlifter, drone) play a recipe (lib/fxPatches.js), shaped by
// each Character and Motion's `drum` field, so their profile here is
// only what the recipe leaves open: crush (the bitcrush odds, before
// Character's bitcrush bias), and lfoTargets and lfoRate (which LFO a Motion
// may add).
export const typeProfiles = {
  lead: {
    shaperLength: 1, spreadChance: 0.45, keytrack: [20, 60], velocityFilter: 0.35,
    oscOn: [true, true, 0.85, 0.5, 0.3, 0.2, 0.12, 0.08],
    waves: ["saw", "square", "triangle"],
    octave: [[0, 1], [0, 1], [-1, 1], [0, 2]],
    gain: { min: [0.12, 0.12, 0.12, 0.04], max: [0.46], cleanMax: [0.32] },
    attack: [0.001, 0.1, 3], decay: [0.04, 0.45, 3], sustain: [0.35, 0.95, 2], release: [0.06, 0.9, 2],
    filter: ["lowpass"], cutoff: [2500, 10000], resonance: [0.4, 8.5], envelope: [600, 7200],
    lfoTargets: ["off", "pitch", "filter", "amp"], lfoRate: [0.12, 6],
    effectBias: { noise: 0, chorus: 0.1, delay: 0.08, bitcrush: 0, ring: 0, reverb: 0 },
  },
  pad: {
    shaperLength: 1.3, spreadChance: 0.5, keytrack: [10, 60], velocityFilter: 0.15,
    oscOn: [true, true, true, 0.7, 0.45, 0.3, 0.2, 0.12],
    waves: ["sine", "saw", "triangle"],
    octave: [[-1, 1], [0, 1], [0, 1], [0, 2]],
    gain: { min: [0.08, 0.08, 0.08, 0.03], max: [0.34], cleanMax: [0.26] },
    attack: [0.15, 1, 3], decay: [0.25, 1.6, 3], sustain: [0.6, 1, 2], release: [0.7, 2, 2],
    filter: ["lowpass"], cutoff: [1200, 8000], resonance: [0.2, 4.2], envelope: [-700, 2600],
    lfoTargets: ["filter", "pitch", "amp"], lfoRate: [0.05, 1.2],
    effectBias: { noise: -0.12, chorus: 0.28, delay: 0.1, bitcrush: -0.2, ring: -0.22, reverb: 0.34 },
  },
  bass: {
    shaperLength: 0.75, spreadChance: 0, keytrack: [0, 40], velocityFilter: 0.4,
    oscOn: [true, true, 0.9, 0.5, 0.2, 0.06, 0.04, 0.02],
    waves: ["sine", "saw", "square", "triangle"],
    // The main layer stays at -1: basses that sat at -2 (C1 for a C3 key)
    // had no body and were Bad a third of the time (check-up rounds 2-3).
    octave: [[-1, -1], [-1, -1], [-1, 0], [-1, -1]],
    gain: { min: [0.18, 0.08], max: [0.5], cleanMax: [0.34] },
    attack: [0.001, 0.05, 3], decay: [0.03, 0.32, 3], sustain: [0.2, 0.85, 2], release: [0.03, 0.36, 2],
    filter: ["lowpass"], cutoff: [400, 4000], resonance: [0.2, 6], envelope: [0, 4800],
    lfoTargets: ["off", "filter", "amp"], lfoRate: [0.08, 4],
    effectBias: { noise: -0.18, chorus: -0.18, delay: -0.28, bitcrush: 0.03, ring: -0.08, reverb: -0.3 },
  },
  pluck: {
    shaperLength: 0.65, spreadChance: 0.4, keytrack: [30, 70], velocityFilter: 0.5,
    oscOn: [true, true, 0.9, 0.5, 0.2, 0.06, 0.04, 0.02],
    waves: ["saw", "square", "triangle"],
    octave: [[0, 1], [0, 1], [-1, 1], [0, 1]],
    gain: { min: [0.1, 0.1, 0.05], max: [0.42], cleanMax: [0.3] },
    attack: [0.001, 0.012, 3], decay: [0.08, 0.5, 3], sustain: [0, 0.2, 2], release: [0.03, 0.28, 2],
    filter: ["lowpass"], cutoff: [1500, 9000], resonance: [0.8, 10], envelope: [1200, 8000],
    lfoTargets: ["off", "filter", "amp"], lfoRate: [0.12, 5],
    effectBias: { noise: -0.06, chorus: -0.08, delay: 0.18, bitcrush: 0.04, ring: -0.04, reverb: -0.06 },
  },
  // A drone is where Motion matters most.
  // lfoMax: the fastest the Motion LFO runs on a long FX (fast sweeps on a
  // bed of noise and saws read as clicks and flutter, not movement).
  riser: { crush: 0.05, lfoTargets: ["off", "filter"], lfoRate: [0.5, 8], lfoMax: 4 },
  downlifter: { crush: 0.05, lfoTargets: ["off", "filter"], lfoRate: [0.5, 8], lfoMax: 4 },
  // A drone always takes the Motion LFO (anything but Still), or Subtle and
  // Vibrato would mostly leave it alone.
  drone: { crush: 0.05, lfoTargets: ["filter", "pitch"], lfoRate: [0.05, 1.5], lfoMax: 3, alwaysLfo: true, lfoDepthScale: 1.5 },
};

// Character: what the sound sounds like. Everything an option does is here.
// - waves: replaces the Type's wave choices (null keeps them).
// - cutoffScale, toneScale: multiply Filter 1's cutoff range and the Tone
//   filter's.
// - resonanceAdd, driveAdd: added to the rolled resonance and drive.
// - effectBias: added to each effect's odds (drive: to Quality's driveChance).
// - distortion: the distortion types to pick from (null: Quality decides).
// - forceFilter: Filter 1's type (never on a bass).
// - extraLayers: added to the odds of each upper oscillator layer.
// - unisonChance: odds each of the first two layers gets unison (Thick).
// - envelopeLean: tilts the attack and release draws toward the slow end of
//   the Type's range (0 to 1; see audible.js), so soft Characters swell and
//   linger. A pluck stays a pluck: the Type's range still bounds it.
// - jaggedWaves: drawn waves get jagged shapes.
// - fmChance: odds an oscillator gets FM (times Quality's wildness).
// - syncChance: odds a lead, bass or pluck oscillator gets sync (times
//   wildness; other types get 0.05).
// - formantChance, combChance: odds Filter 1 is a formant or comb filter.
// - filterDriveChance: odds of drive into Filter 1.
// - noiseMax: the loudest the noise gets (pitched types). The step-sensitivity
//   test heard no change below about 0.02 (of 0.3), so rolls start there.
// - drum: what it does to an FX recipe (any field may be left out; named
//   for the drum recipes it was made for):
//   tone, filter (multiply the Tone and Filter 1 cutoffs), resonance (added
//   to Filter 1's), drive (added to the drive amount), distortion (the types
//   to pick from), ring (chance of ring mod, on recipes with oscillators: on
//   pure noise it only shifts the hiss),
//   noise (multiplies the noise level), decay (multiplies the length),
//   reverb (added to the reverb mix), object (a struck object of that
//   material rings under the sound on `chance` of rolls; a recipe that
//   already has an object takes the material).
// - drum.more: a further push for every FX: decay, tone, filter,
//   noise multiply; drive, reverb, resonance add; chorus, delay, crush,
//   ring, objectChance are chances; layer adds an oscillator ({ type,
//   octave, gain: [min, max] }); distortion picks the type; noCrush keeps
//   bitcrush off. Quality has a `drum` field the same way.
export const characterProfiles = {
  neutral: {
    waves: null, cutoffScale: 1, toneScale: 1, driveAdd: 0, resonanceAdd: 0,
    effectBias: {}, distortion: null,
    extraLayers: 0, jaggedWaves: false, fmChance: 0.06, syncChance: 0.05, formantChance: 0.04, combChance: 0.03,
    filterDriveChance: 0.08, noiseMax: 0.09,
    drum: { more: {} },
  },
  metallic: {
    waves: ["saw", "square"], cutoffScale: 1.28, toneScale: 1.38, driveAdd: 0.08, resonanceAdd: 2.2,
    effectBias: { drive: 0.1, ring: 0.34, bitcrush: 0.14, chorus: -0.1, reverb: 0.04 }, distortion: ["foldback", "hardClip", "asymmetric"],
    extraLayers: 0.12, jaggedWaves: true, fmChance: 0.2, syncChance: 0.2, formantChance: 0.04, combChance: 0.2,
    filterDriveChance: 0.08, noiseMax: 0.09,
    drum: { tone: 1.3, filter: 1.15, resonance: 1, drive: 0.06, distortion: ["foldback", "hardClip"], ring: 0.6, decay: 1.1, object: { material: "metal", chance: 0.8 }, more: { ring: 0.25, objectChance: 0.1, tone: 1.1 } },
  },
  dreamy: {
    waves: ["sine", "triangle", "saw"], cutoffScale: 0.86, toneScale: 0.82, driveAdd: -0.04, resonanceAdd: -0.4,
    effectBias: { drive: -0.08, chorus: 0.34, delay: 0.28, reverb: 0.36, bitcrush: -0.14, ring: -0.12 }, distortion: ["softClip", "asymmetric"],
    extraLayers: 0.12, jaggedWaves: false, fmChance: 0.06, syncChance: 0.05, formantChance: 0.18, combChance: 0.03,
    filterDriveChance: 0.08, noiseMax: 0.09, envelopeLean: { attack: 0.45, release: 0.4 },
    drum: { tone: 0.8, decay: 1.25, drive: -0.05, reverb: 0.15, more: { decay: 1.25, reverb: 0.1, chorus: 0.45, delay: 0.3 } },
  },
  dark: {
    waves: ["sine", "triangle", "square"], cutoffScale: 0.52, toneScale: 0.75, driveAdd: 0.02, resonanceAdd: 0,
    effectBias: { drive: 0.05, delay: -0.04, reverb: 0.08, noise: -0.04 }, distortion: ["softClip", "asymmetric"],
    extraLayers: 0, jaggedWaves: false, fmChance: 0.06, syncChance: 0.05, formantChance: 0.04, combChance: 0.03,
    filterDriveChance: 0.08, noiseMax: 0.09,
    drum: { tone: 0.5, filter: 0.6, noise: 0.7, more: { tone: 0.8, filter: 0.85, noise: 0.8 } },
  },
  bright: {
    waves: ["saw", "square", "triangle"], cutoffScale: 1.45, toneScale: 1.55, driveAdd: 0.02, resonanceAdd: 0.8,
    effectBias: { noise: 0.08, delay: 0.04 }, distortion: null,
    extraLayers: 0, jaggedWaves: false, fmChance: 0.2, syncChance: 0.05, formantChance: 0.04, combChance: 0.03,
    filterDriveChance: 0.08, noiseMax: 0.09,
    drum: { tone: 1.5, filter: 1.3, noise: 1.35, more: { tone: 1.15, filter: 1.1, noise: 1.15 } },
  },
  gritty: {
    waves: ["saw", "square"], cutoffScale: 1.05, toneScale: 1.08, driveAdd: 0.18, resonanceAdd: 0.6,
    effectBias: { drive: 0.3, noise: 0.2, bitcrush: 0.28, ring: 0.08, reverb: -0.04 }, distortion: ["hardClip", "fuzz", "asymmetric"],
    extraLayers: 0, jaggedWaves: true, fmChance: 0.06, syncChance: 0.2, formantChance: 0.04, combChance: 0.03,
    filterDriveChance: 0.35, noiseMax: 0.16,
    drum: { drive: 0.25, distortion: ["hardClip", "fuzz", "asymmetric"], noise: 1.2, more: { drive: 0.12, crush: 0.45, distortion: ["fuzz", "hardClip"] } },
  },
  hollow: {
    waves: ["square", "triangle", "saw"], cutoffScale: 0.78, toneScale: 0.72, driveAdd: 0.04, resonanceAdd: 1.6,
    effectBias: { chorus: -0.04, ring: 0.1, reverb: 0.08 }, distortion: ["foldback", "asymmetric", "softClip"],
    // A broad bandpass on half its rolls (rollPatch keeps it low and wide);
    // forced on every roll, its narrow band left sounds thin or honky.
    forceFilter: ["bandpass"], forceFilterChance: 0.5,
    extraLayers: 0, jaggedWaves: false, fmChance: 0.06, syncChance: 0.05, formantChance: 0.18, combChance: 0.03,
    filterDriveChance: 0.08, noiseMax: 0.09,
    drum: { filter: 0.8, resonance: 2.5, decay: 0.85, ring: 0.15, more: { resonance: 1.5, ring: 0.15 } },
  },
  buzzy: {
    waves: ["saw", "square"], cutoffScale: 1.22, toneScale: 1.34, driveAdd: 0.1, resonanceAdd: 1.1,
    effectBias: { drive: 0.3, noise: 0.1, bitcrush: 0.08, chorus: -0.04, ring: 0.02 }, distortion: ["softClip", "asymmetric", "fuzz"],
    extraLayers: 0.12, jaggedWaves: true, fmChance: 0.06, syncChance: 0.2, formantChance: 0.04, combChance: 0.03,
    filterDriveChance: 0.35, noiseMax: 0.09,
    drum: { drive: 0.15, distortion: ["fuzz", "asymmetric"], noise: 1.15, more: { drive: 0.08, layer: { type: "square", octave: 0, gain: [0.05, 0.1] } } },
  },
  thick: {
    waves: ["saw", "square", "triangle"], cutoffScale: 0.86, toneScale: 0.78, driveAdd: 0.06, resonanceAdd: -0.5,
    effectBias: { drive: 0.1, chorus: 0.22, reverb: 0.02, bitcrush: -0.08, ring: -0.12 }, distortion: ["softClip", "asymmetric"],
    extraLayers: 0.3, unisonChance: 0.45, jaggedWaves: false, fmChance: 0.06, syncChance: 0.05, formantChance: 0.04, combChance: 0.03,
    filterDriveChance: 0.08, noiseMax: 0.09,
    drum: { tone: 0.85, decay: 1.2, drive: 0.06, more: { decay: 1.15, chorus: 0.25, layer: { type: "sine", octave: -1, gain: [0.12, 0.22] } } },
  },
  warm: {
    waves: ["sine", "triangle", "saw"], cutoffScale: 0.7, toneScale: 0.8, driveAdd: 0.04, resonanceAdd: -0.8,
    effectBias: { drive: 0.12, chorus: 0.08, reverb: 0.12, bitcrush: -0.2, ring: -0.18, noise: -0.08 }, distortion: ["softClip"],
    extraLayers: 0, jaggedWaves: false, fmChance: 0.06, syncChance: 0.05, formantChance: 0.04, combChance: 0.03,
    filterDriveChance: 0.08, noiseMax: 0.09, envelopeLean: { attack: 0.25, release: 0.25 },
    drum: { tone: 0.6, filter: 0.8, drive: 0.04, distortion: ["softClip"], noise: 0.8, object: { material: "wood", chance: 0 }, more: { tone: 0.85, drive: 0.05, noCrush: true } },
  },
  glassy: {
    waves: ["sine", "triangle", "square"], cutoffScale: 1.36, toneScale: 1.42, driveAdd: -0.05, resonanceAdd: 1.4,
    effectBias: { drive: -0.08, chorus: 0.2, delay: 0.12, reverb: 0.22, bitcrush: -0.14, noise: -0.04 }, distortion: ["softClip", "foldback"],
    extraLayers: 0.12, jaggedWaves: false, fmChance: 0.2, syncChance: 0.05, formantChance: 0.18, combChance: 0.03,
    filterDriveChance: 0.08, noiseMax: 0.09, envelopeLean: { release: 0.35 },
    drum: { tone: 1.4, filter: 1.2, decay: 1.1, ring: 0.25, reverb: 0.08, object: { material: "glass", chance: 0.5 }, more: { objectChance: 0.25, reverb: 0.06, delay: 0.2 } },
  },
};

// Motion: how the sound moves.
// - targets: what the main LFO mostly moves ("off", "pitch", "filter",
//   "amp"); any other target keeps a small chance (rollPatch's `rare`).
// - rate: LFO speed range (Hz); pitchDepth (cents), filterDepth (Hz) and
//   ampDepth (%).
// - shapes: the LFO's shape, one of these presets (missing: a sine).
// - divisions: the beats the LFO is set to (missing: the nearest to rate).
//   Pulse chops on short beats; Wobble sweeps on long ones.
// - extraLayers: added to the odds of each upper oscillator layer.
// - modulatorBonus: added to the odds of each extra modulator shape.
// - freeRunning: the LFO runs at its own speed instead of on the beat.
// - oneShotsOnly: extra shapes may only play once per note (a blip or a
//   sweep at the start), never loop, so the held tone stays put.
// - drum: pitch multiplies a recipe's pitch drop; lfo is the chance the
//   Motion's LFO plays on an FX recipe too (where its type allows it).
export const motionProfiles = {
  still: { targets: ["off"], rate: [0.05, 0.4], pitchDepth: [0, 8], filterDepth: [0, 80], ampDepth: [10, 30], extraLayers: 0, modulatorBonus: -0.1, freeRunning: true, oneShotsOnly: true, drum: { pitch: 0.75, lfo: 0 } },
  subtle: { targets: ["off", "filter", "pitch"], rate: [0.05, 1.4], pitchDepth: [2, 18], filterDepth: [60, 550], ampDepth: [15, 40], extraLayers: 0, modulatorBonus: 0, freeRunning: true, drum: { pitch: 1, lfo: 0.2 } },
  pulse: {
    targets: ["amp", "amp", "filter"], rate: [0.5, 5.5], pitchDepth: [0, 12], filterDepth: [600, 2000], ampDepth: [60, 100],
    shapes: ["gate", "square"], divisions: ["1/16", "1/8", "1/8", "1/8T", "1/16T"],
    extraLayers: 0.06, modulatorBonus: 0.12, freeRunning: false, drum: { pitch: 1, lfo: 0.6 },
  },
  wobble: {
    targets: ["filter"], rate: [0.18, 4.2], pitchDepth: [12, 45], filterDepth: [900, 3200], ampDepth: [30, 70],
    shapes: ["sine", "sine", "triangle"], divisions: ["1/4", "1/4", "1/2", "1/4T", "1/8T", "1/8"],
    extraLayers: 0.06, modulatorBonus: 0.15, freeRunning: false, drum: { pitch: 1.15, lfo: 0.7 },
  },
  vibrato: { targets: ["pitch"], rate: [3.5, 7.5], pitchDepth: [10, 40], filterDepth: [0, 300], ampDepth: [15, 35], extraLayers: 0.06, modulatorBonus: 0.05, freeRunning: true, drum: { pitch: 1, lfo: 0.7 } },
  chaotic: { targets: ["pitch", "filter"], rate: [2, 12], pitchDepth: [30, 120], filterDepth: [900, 4000], ampDepth: [40, 100], extraLayers: 0.06, modulatorBonus: 0.4, freeRunning: false, drum: { pitch: 1.4, lfo: 0.85 } },
};

// Effects: the ranges reverb, delay and chorus roll in once they're on
// (Quality, Type and Character set the odds they come on).
// - *Mix, delayFeedback, reverbDecay (seconds): [min, max] ranges.
// - widePanChance: odds the layers spread left and right.
// - drum: the chances delay and chorus come on for an FX (their
//   reverb comes from the recipe).
export const effectRanges = {
  chorusMix: [0.04, 0.3], delayMix: [0.04, 0.3], delayFeedback: [0.04, 0.4], reverbMix: [0.04, 0.2], reverbDecay: [0.4, 2],
  widePanChance: 0.3,
  drum: { delay: 0.2, chorus: 0.1 },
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
  // Lean, Focused and Layered average about 3, 3.5 and 4 layers.
  lean: { profileBias: -0.1, typeBias: -0.12, upperDropoff: 0.08, detuneScale: 0.75, gainScale: 1, upperLayerChance: 0.03 },
  focused: { profileBias: 0, typeBias: 0, upperDropoff: 0.055, detuneScale: 0.9, gainScale: 1, upperLayerChance: 0.06 },
  layered: { profileBias: 0.1, typeBias: 0.12, upperDropoff: 0.035, detuneScale: 1, gainScale: 1, upperLayerChance: 0.18 },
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

// A value for this layer from a per-layer list (past the end: its last).
export function perLayer(list, index) {
  return list[Math.min(index, list.length - 1)];
}
