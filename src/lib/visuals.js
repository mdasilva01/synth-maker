// Mini visuals for section headers. Every function returns display samples in
// [0, 1] (0.5 = silence) so they can all be drawn by <WavePreview>.
import { getStageMagnitude } from "../audio/engine.js";
import { createDriveCurve } from "./dsp.js";
import { evaluateShape, waveValueAt } from "./shapes.js";

const COUNT = 72;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function flat(count = COUNT) {
  return new Float32Array(count).fill(0.5);
}

// Signed values (-1..1) -> display range, scaled so the loudest point fills it.
function toDisplay(signed, normalize = true) {
  const peak = normalize ? Math.max(1e-6, ...signed.map(Math.abs)) : 1;
  return signed.map((value) => clamp(0.5 + (value / peak) * 0.46, 0, 1));
}

// Deterministic noise so visuals don't flicker on every render.
function seededNoise(seed) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return (state / 4294967296) * 2 - 1;
  };
}

function shapeThroughCurve(x, curve) {
  const index = Math.round(((clamp(x, -1, 1) + 1) / 2) * (curve.length - 1));
  return curve[index];
}

// Two cycles of the enabled oscillators mixed at their gains and octaves.
export function oscillatorMixSamples(oscillators) {
  const active = oscillators.filter((osc) => osc.enabled && osc.gain > 0);
  if (active.length === 0) return flat();

  const signed = new Float32Array(COUNT);
  for (let i = 0; i < COUNT; i++) {
    const t = (i / (COUNT - 1)) * 2;
    signed[i] = active.reduce((sum, osc) => {
      const position = (t * 2 ** osc.octave + osc.phase / 360) % 1;
      return sum + osc.gain * (waveValueAt(osc.type, osc.wave, position) * 2 - 1);
    }, 0);
  }

  return toDisplay(signed);
}

export function shapersSamples(shapers) {
  const active = shapers.filter((shaper) => shaper.enabled && shaper.depth > 0);
  if (active.length === 0) return flat();

  const signed = new Float32Array(COUNT);
  for (let i = 0; i < COUNT; i++) {
    const x = i / (COUNT - 1);
    signed[i] = active.reduce((sum, shaper) => sum + (evaluateShape(shaper.shape, x) - 0.5), 0);
  }

  return toDisplay(signed);
}

export function lfoSamples(target) {
  if (target === "off") return flat();
  return toDisplay(Float32Array.from({ length: COUNT }, (_, i) => Math.sin((i / (COUNT - 1)) * 4 * Math.PI)), false);
}

// One cycle of a sine through the drive curve, with the noise layer on top.
function textureSigned(drive, distortionType, noise) {
  const curve = createDriveCurve(drive, distortionType, 512);
  const random = seededNoise(7);
  return Float32Array.from({ length: COUNT }, (_, i) => {
    const sine = Math.sin((i / (COUNT - 1)) * 2 * Math.PI) * 0.9;
    return shapeThroughCurve(sine, curve) + random() * noise * 4;
  });
}

export function textureSamples({ drive, distortionType, noiseEnabled, noiseLevel }) {
  return toDisplay(textureSigned(drive, distortionType, noiseEnabled ? noiseLevel : 0));
}

// Sample-and-hold steps plus bit quantization, then ring modulation.
function industrialSigned(input, { bitcrushEnabled, bitcrushBits, bitcrushAmount, ringModEnabled, ringModMix }) {
  const holdLength = bitcrushEnabled ? Math.max(1, Math.round(bitcrushAmount * 9)) : 1;
  const levels = bitcrushEnabled ? 2 ** clamp(Math.round(bitcrushBits / 3), 1, 5) : 0;

  return input.map((value, i) => {
    let next = input[i - (i % holdLength)];
    if (levels) next = Math.round(next * levels) / levels;
    if (ringModEnabled) next *= 1 - ringModMix + ringModMix * Math.sin((i / (COUNT - 1)) * 6 * Math.PI);
    return next;
  });
}

export function industrialSamples(settings) {
  if (!settings.bitcrushEnabled && !settings.ringModEnabled) return flat();
  const sine = Float32Array.from({ length: COUNT }, (_, i) => Math.sin((i / (COUNT - 1)) * 2 * Math.PI));
  return toDisplay(industrialSigned(sine, settings));
}

// The sine as the effects chain colors it: drive and noise, then crush/ring.
export function effectsChainSamples(settings) {
  const textured = textureSigned(settings.drive, settings.distortionType, settings.noiseEnabled ? settings.noiseLevel : 0);
  return toDisplay(industrialSigned(textured, settings));
}

export function chorusSamples({ chorusEnabled, chorusMix, chorusDepthMs }) {
  if (!chorusEnabled) return flat();
  const detune = 1 + 0.08 + chorusDepthMs / 120;
  return toDisplay(
    Float32Array.from({ length: COUNT }, (_, i) => {
      const t = (i / (COUNT - 1)) * 6 * Math.PI;
      return Math.sin(t) * (1 - chorusMix * 0.5) + Math.sin(t * detune) * chorusMix;
    })
  );
}

// A short hit followed by echoes that fade by the feedback amount.
export function delaySamples({ delayEnabled, delayTime, delayFeedback, delayMix }) {
  if (!delayEnabled) return flat();
  const spacing = clamp(delayTime / 1.2, 0.12, 0.45);
  const signed = new Float32Array(COUNT);

  for (let echo = 0, level = 1; echo < 6 && level > 0.04; echo++) {
    const start = Math.round(echo * spacing * (COUNT - 1));
    for (let k = 0; k < 6 && start + k < COUNT; k++) signed[start + k] += level * Math.sin((k / 6) * 2 * Math.PI) * Math.exp(-k / 3);
    level = echo === 0 ? Math.max(delayMix, 0.15) : level * Math.max(delayFeedback, 0.2);
  }

  return toDisplay(signed);
}

// A dry hit, then a noisy tail whose length follows the decay time.
export function reverbSamples({ reverbEnabled, reverbDecay, reverbMix }) {
  if (!reverbEnabled) return flat();
  const random = seededNoise(11);
  const tail = clamp(reverbDecay / 6, 0.1, 1);

  return toDisplay(
    Float32Array.from({ length: COUNT }, (_, i) => {
      const x = i / (COUNT - 1);
      const dry = i < 5 ? Math.sin((i / 5) * 2 * Math.PI) : 0;
      return dry + random() * Math.max(reverbMix, 0.15) * Math.exp(-x / (tail * 0.45));
    })
  );
}

function combMagnitude(frequency, combFrequency, feedback) {
  // out = in + y, y = delayed(in + feedback * y): |1 + e^-jwD / (1 - fb e^-jwD)|
  const angle = (2 * Math.PI * frequency) / combFrequency;
  const re = 1 - feedback * Math.cos(angle);
  const im = feedback * Math.sin(angle);
  const denominator = re * re + im * im;
  const delayedRe = (Math.cos(angle) * re - Math.sin(angle) * im) / denominator;
  const delayedIm = (-Math.sin(angle) * re - Math.cos(angle) * im) / denominator;
  return Math.hypot(1 + delayedRe, delayedIm) * 0.6;
}

function stageMagnitude(stage, frequency) {
  if (stage.type === "comb") return combMagnitude(frequency, stage.cutoff, Math.min(0.95, stage.resonance / 19));
  return getStageMagnitude(stage, frequency);
}

// Magnitude response (log frequency, 20 Hz to 20 kHz) of the whole filter
// section: stage 1, plus stage 2 in series or parallel when enabled.
export function filterResponseSamples({ stage1, stage2 = null, routing = "serial" }, count = COUNT) {
  const values = new Float32Array(count);
  let peak = 0;

  for (let i = 0; i < count; i++) {
    const frequency = 20 * 1000 ** (i / (count - 1));
    let magnitude = stageMagnitude(stage1, frequency);
    if (stage2) {
      const second = stageMagnitude(stage2, frequency);
      magnitude = routing === "parallel" ? (magnitude + second) * 0.7 : magnitude * second;
    }
    values[i] = magnitude;
    peak = Math.max(peak, magnitude);
  }

  const scale = 1 / Math.max(peak, 1.4);
  return values.map((value) => Math.min(1, value * scale));
}

// A pitch line sliding between two notes, for the Voice section.
export function glideSamples(mode, glideTime) {
  if (mode === "poly") return Float32Array.from({ length: COUNT }, (_, i) => (i < COUNT / 2 ? 0.3 : 0.7));
  const slide = Math.max(0.04, Math.min(0.9, glideTime * 1.6));
  return Float32Array.from({ length: COUNT }, (_, i) => {
    const x = i / (COUNT - 1);
    if (x < 0.3) return 0.3;
    if (x > 0.3 + slide * 0.7) return 0.7;
    return 0.3 + 0.4 * ((x - 0.3) / (slide * 0.7));
  });
}

// A sine squashed the way OTT squashes: quiet parts lifted, peaks flattened.
export function ottSamples({ ottEnabled, ottDepth }) {
  if (!ottEnabled) return flat();
  const amount = 1 + ottDepth * 6;
  return toDisplay(
    Float32Array.from({ length: COUNT }, (_, i) => {
      const x = i / (COUNT - 1);
      const swell = Math.sin(x * Math.PI);
      return Math.tanh(Math.sin(x * 8 * Math.PI) * (0.2 + swell) * amount);
    })
  );
}

// A wave blended toward its morph partner.
export function morphedWaveSamples(osc, waveValueAt, count = COUNT) {
  const m = osc.morph || 0;
  return Float32Array.from({ length: count }, (_, i) => {
    const t = (i / (count - 1) + osc.phase / 360) % 1;
    return (1 - m) * waveValueAt(osc.type, osc.wave, t) + m * waveValueAt(osc.morphType || "square", osc.morphWave, t);
  });
}
