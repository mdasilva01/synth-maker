// Mini visuals for section headers. Every function returns display samples in
// [0, 1] (0.5 = silence) so they can all be drawn by <WavePreview>.
import { resonanceToNative } from "./resonance.js";
import { getStageMagnitude } from "../audio/engine.js";
import { createDriveCurve } from "./dsp.js";
import { envelopeDisplaySamples, sampleShape, skewPhase, waveValueAt } from "./shapes.js";
import { getModalSpectrum } from "./modal.js";
import { sampleLfo } from "./modulation.js";
import { getOscillatorTableSpec, getTablePreview } from "./wavetables.js";
import { clamp } from "./helpers.js";

const COUNT = 72;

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

  const cycles = active.map(oscillatorCycle);
  const signed = new Float32Array(COUNT);
  for (let i = 0; i < COUNT; i++) {
    const t = (i / (COUNT - 1)) * 2;
    signed[i] = active.reduce((sum, osc, k) => sum + osc.gain * cycles[k]((t * 2 ** (osc.octave + (osc.semi ?? 0) / 12)) % 1), 0);
  }

  return toDisplay(signed);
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
  if (stage.type === "comb") return combMagnitude(frequency, stage.cutoff, Math.min(0.95, resonanceToNative("comb", stage.resonance) / 19));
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

// One cycle of an oscillator's wave (-1..1 at cycle position 0..1). Table
// oscillators show the frame at their Position.
export function oscillatorCycle(osc) {
  if (osc.type === "table") {
    const frames = getTablePreview(getOscillatorTableSpec(osc));
    const scan = Math.min(1, Math.max(0, osc.tablePosition ?? 0)) * (frames.length - 1);
    const f0 = Math.min(frames.length - 2, Math.floor(scan));
    const between = frames.length > 1 ? scan - Math.max(0, f0) : 0;
    const a = frames[Math.max(0, f0)];
    const b = frames[Math.min(frames.length - 1, Math.max(0, f0) + 1)];
    return (t) => {
      const i = Math.floor(skewPhase(((t % 1) + 1) % 1, osc.skew ?? 0) * a.length) % a.length;
      return a[i] + (b[i] - a[i]) * between;
    };
  }
  return (t) => waveValueAt(osc.type, osc.wave, skewPhase((((t + (osc.phase ?? 0) / 360) % 1) + 1) % 1, osc.skew ?? 0)) * 2 - 1;
}

// One cycle of an oscillator's wave for previews (0..1).
export function oscillatorWaveSamples(osc, count = COUNT) {
  const cycle = oscillatorCycle(osc);
  return Float32Array.from({ length: count }, (_, i) => (cycle(i / (count - 1)) + 1) / 2);
}

// One modulator's shape over a cycle (LFO) or a note (envelope).
export function modulatorPreviewValues(modulator, count = 48) {
  if (modulator.kind === "lfo") return sampleLfo(modulator, count);
  if (modulator.style === "curve") return sampleShape(modulator.shape, count, { inclusive: true });
  return envelopeDisplaySamples(Math.max(modulator.attack, 0.006), modulator.decay, modulator.sustain, modulator.release, count);
}

// The struck object ringing out: its modes added up, each fading at its
// own rate (higher modes faster), squeezed into a few cycles to be seen.
export function objectRingSamples(modal, count = 64) {
  const modes = getModalSpectrum(modal).slice(0, 8);
  const values = Array.from({ length: count }, (_, i) => {
    const x = i / (count - 1);
    return modes.reduce((sum, mode) => sum + mode.amp * Math.exp((-x * 1.5) / Math.max(0.15, Math.min(mode.decay, 3))) * Math.sin(2 * Math.PI * mode.ratio * 5 * x), 0);
  });
  const peak = Math.max(1e-6, ...values.map(Math.abs));
  return values.map((value) => value / peak);
}

// A still picture of the noise for its header: the same seeded random
// values every time, smoothed more for a darker colour (lower cutoff) and
// thinned toward the middle for a band-pass, so it reads like the setting.
export function noisePreviewSamples({ noiseColor = 2500, noiseFilterType = "lowpass", noiseLevel = 0.1 }, count = 48) {
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const brightness = Math.min(1, Math.max(0, Math.log2(noiseColor / 100) / Math.log2(12000 / 100)));
  const smoothing = noiseFilterType === "highpass" ? 0 : 0.85 * (1 - brightness);
  // Louder noise draws taller (0.3 to 0.45 of the box either side).
  const height = (0.3 + Math.min(1, noiseLevel / 0.15) * 0.15) * (noiseFilterType === "bandpass" ? 0.75 : 1);
  const raw = [];
  let previous = 0;
  for (let i = 0; i < count; i++) {
    previous = previous * smoothing + (random() * 2 - 1) * (1 - smoothing);
    raw.push(previous);
  }
  // Smoothing shrinks the swing, so scale it back up to fill the height.
  const peak = Math.max(1e-6, ...raw.map(Math.abs));
  return raw.map((value) => 0.5 + (value / peak) * height);
}
