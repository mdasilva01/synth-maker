// How loud a sound is, and the per-pitch gains that even it out.
// Calibration renders each patch offline at a few pitches across the playable
// range (audio/render.js measureSoundCalibration) and every live voice takes
// a gain from it (getCalibratedGain) that pulls its level toward a shared
// target. Only part of the difference is corrected so patches keep some of
// their natural loudness character.

import { clamp } from "../lib/helpers.js";

export const calibrationMidiNotes = [24, 48, 72, 96];
const calibrationTargetDb = -10;
const calibrationStrength = 0.8;
const calibrationMaxDb = 12;

// K-weighting (ITU-R BS.1770, the curve behind LUFS): a +4 dB shelf above
// ~1.7 kHz, where hearing is most sensitive, and a gentle cut below ~40 Hz.
// Plain RMS treats a thin, bright sound as quiet, so leveling boosted it far
// past how loud it actually sounds.
function kWeight(data, sampleRate) {
  const shelf = (() => {
    const gain = 3.999843853973347;
    const q = 0.7071752369554196;
    const w0 = (2 * Math.PI * 1681.974450955533) / sampleRate;
    const a = 10 ** (gain / 40);
    const alpha = Math.sin(w0) / (2 * q);
    const cos = Math.cos(w0);
    const root = 2 * Math.sqrt(a) * alpha;
    return {
      b: [a * (a + 1 + (a - 1) * cos + root), -2 * a * (a - 1 + (a + 1) * cos), a * (a + 1 + (a - 1) * cos - root)],
      a: [a + 1 - (a - 1) * cos + root, 2 * (a - 1 - (a + 1) * cos), a + 1 - (a - 1) * cos - root],
    };
  })();
  const highpass = (() => {
    const w0 = (2 * Math.PI * 38.13547087613982) / sampleRate;
    const alpha = Math.sin(w0) / (2 * 0.5003270373253953);
    const cos = Math.cos(w0);
    return { b: [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2], a: [1 + alpha, -2 * cos, 1 - alpha] };
  })();
  let out = data;
  [shelf, highpass].forEach(({ b, a }) => {
    const next = new Float32Array(out.length);
    let x1 = 0;
    let x2 = 0;
    let y1 = 0;
    let y2 = 0;
    for (let i = 0; i < out.length; i++) {
      const x = out[i];
      const y = (b[0] * x + b[1] * x1 + b[2] * x2 - a[1] * y1 - a[2] * y2) / a[0];
      next[i] = y;
      x2 = x1;
      x1 = x;
      y2 = y1;
      y1 = y;
    }
    out = next;
  });
  return out;
}

// Gated level in dB with K-weighting, i.e. close to how loud it sounds.
export function measureLoudnessDb(buffer) {
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => kWeight(buffer.getChannelData(c), buffer.sampleRate));
  return measureGatedRmsDb({ numberOfChannels: channels.length, getChannelData: (c) => channels[c] });
}

// The level calibration levels by (render.js, weighting "k"): K-weighted
// like measureLoudnessDb, but the loudest 400 ms window (momentary loudness,
// BS.1770) instead of a gated average. On a held sound the two agree; a short
// or peaky hit (a closed hat, a clap) reads quieter, as it sounds, so it gets
// more of a lift. The gated average read such hits as loud as a held tone, and
// in the check-up they came out about 1 SD quieter than their Type.
export function measureMomentaryLoudnessDb(buffer, windowSeconds = 0.4) {
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => kWeight(buffer.getChannelData(c), buffer.sampleRate));
  const length = channels[0]?.length ?? 0;
  const window = Math.min(length, Math.round(windowSeconds * buffer.sampleRate));
  if (window === 0) return null;
  // Mean square across channels, per sample, then a sliding sum.
  const power = new Float64Array(length);
  channels.forEach((data) => {
    for (let i = 0; i < length; i++) power[i] += (data[i] * data[i]) / channels.length;
  });
  let sum = 0;
  for (let i = 0; i < window; i++) sum += power[i];
  let loudest = sum;
  for (let i = window; i < length; i++) {
    sum += power[i] - power[i - window];
    if (sum > loudest) loudest = sum;
  }
  const meanSquare = loudest / window;
  if (meanSquare < 1e-10) return null;
  return 10 * Math.log10(meanSquare);
}

export function measureGatedRmsDb(buffer) {
  let peak = 0;

  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
  }

  if (peak < 1e-5) return null;

  // Ignore samples more than 40 dB below the peak so silence before a slow
  // attack or after a short hit does not drag the average down.
  const gate = peak * 0.01;
  let sumSquares = 0;
  let count = 0;

  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < data.length; i++) {
      if (Math.abs(data[i]) >= gate) {
        sumSquares += data[i] * data[i];
        count++;
      }
    }
  }

  return 20 * Math.log10(Math.sqrt(sumSquares / count));
}

export function getCalibrationCorrectionDb(measuredDb) {
  if (measuredDb === null) return 0;
  return clamp((calibrationTargetDb - measuredDb) * calibrationStrength, -calibrationMaxDb, calibrationMaxDb);
}

export function getCalibratedGain(calibration, frequency) {
  if (!calibration || calibration.length === 0) return 1;

  const midi = 69 + 12 * Math.log2(frequency / 440);
  if (midi <= calibration[0].midi) return 10 ** (calibration[0].db / 20);

  const last = calibration[calibration.length - 1];
  if (midi >= last.midi) return 10 ** (last.db / 20);

  const upperIndex = calibration.findIndex((point) => point.midi >= midi);
  const lower = calibration[upperIndex - 1];
  const upper = calibration[upperIndex];
  const t = (midi - lower.midi) / (upper.midi - lower.midi);

  return 10 ** ((lower.db + (upper.db - lower.db) * t) / 20);
}
