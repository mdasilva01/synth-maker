// WaveShaper transfer curve for the drive stage, shared by the audio engine
// and the Texture visual.

import { clamp } from "./helpers.js";

const driveCurveCache = new Map();

// Cached: building a 44,100-point curve per note was a large share of the
// per-note setup cost. The cache is small (drive rounded to 0.001).
export function createDriveCurve(drive, type = "softClip", samples = 44100) {
  const key = `${type}|${drive.toFixed(3)}|${samples}`;
  if (!driveCurveCache.has(key)) {
    if (driveCurveCache.size > 200) driveCurveCache.clear();
    driveCurveCache.set(key, buildDriveCurve(drive, type, samples));
  }
  return driveCurveCache.get(key);
}

// One drive type's transfer shape at an amount (0–1).
function driveShape(drive, type) {
  const amount = 1 + drive * 64;
  return (x) => {
    if (type === "hardClip") return clamp(x * amount * 0.25, -1, 1);
    if (type === "foldback") {
      const threshold = 0.35 + (1 - drive) * 0.55;
      let y = x * amount * 0.16;
      if (Math.abs(y) > threshold) y = Math.abs(Math.abs((y - threshold) % (threshold * 4)) - threshold * 2) - threshold;
      return clamp(y / threshold, -1, 1);
    }
    if (type === "asymmetric") {
      // The bias is scaled by 1/amount so the operating point stays on the
      // steep part of tanh at any drive; a fixed bias saturated it at high
      // drive and flattened quiet input to exactly zero.
      const bias = (0.6 * drive) / amount;
      return Math.tanh(amount * (x + bias)) / Math.tanh(amount);
    }
    if (type === "fuzz") {
      const boosted = x * (1 + drive * 80);
      return clamp(boosted < 0 ? -1 + Math.exp(boosted) : 1 - Math.exp(-boosted), -1, 1);
    }
    return Math.tanh(amount * x) / Math.tanh(amount);
  };
}

// RMS of a sine at `level` through a shape (re-centred so silence maps to 0).
function rmsThrough(shape, level = 0.5, points = 256) {
  const center = shape(0);
  let sum = 0;
  for (let i = 0; i < points; i++) {
    const y = shape(level * Math.sin((2 * Math.PI * i) / points)) - center;
    sum += y * y;
  }
  return Math.sqrt(sum / points);
}

// The types are level-matched: each is scaled so a sine at a typical level
// (0.5) comes out as loud as through Soft clip at the same amount. Drive
// sets how much; the type sets the flavour, not the volume.
function buildDriveCurve(drive, type, samples) {
  const curve = new Float32Array(samples);
  const shape = driveShape(drive, type);
  const match = type === "softClip" ? 1 : rmsThrough(driveShape(drive, "softClip")) / Math.max(1e-6, rmsThrough(shape));
  // Re-center so a silent input maps to 0; otherwise asymmetric shapes emit a
  // constant DC offset that pops when the voice starts and is disconnected.
  const center = shape(0);
  for (let i = 0; i < samples; i++) {
    curve[i] = (shape((i * 2) / samples - 1) - center) * match;
  }
  return curve;
}

// Finds the waveform's repeat length in samples (fractional) using
// autocorrelation on a decimated copy (~2048 points). Returns 0 when nothing
// repeats clearly (silence, noise, dense chords). Takes the first lag whose
// correlation is close to the best, which avoids locking onto a multiple of
// the true period, then refines it with parabolic interpolation.
export function detectPeriod(samples, sampleRate) {
  const factor = Math.max(2, Math.floor(samples.length / 2048));
  const decimated = new Float32Array(Math.floor(samples.length / factor));
  let energy = 0;

  for (let i = 0; i < decimated.length; i++) {
    decimated[i] = samples[i * factor];
    energy += decimated[i] * decimated[i];
  }

  if (energy / decimated.length < 1e-5) return 0;

  const rate = sampleRate / factor;
  const minLag = Math.max(2, Math.floor(rate / 2000));
  const maxLag = Math.min(decimated.length >> 1, Math.floor(rate / 25));
  const correlations = new Float32Array(maxLag + 2);
  let best = 0;

  for (let lag = minLag; lag <= maxLag + 1; lag++) {
    let sum = 0;
    let norm = 0;
    for (let i = 0; i + lag < decimated.length; i++) {
      sum += decimated[i] * decimated[i + lag];
      norm += decimated[i] * decimated[i] + decimated[i + lag] * decimated[i + lag];
    }
    correlations[lag] = norm > 0 ? (2 * sum) / norm : 0;
    if (lag <= maxLag) best = Math.max(best, correlations[lag]);
  }

  if (best < 0.6) return 0;

  for (let lag = minLag + 1; lag <= maxLag; lag++) {
    const [left, center, right] = [correlations[lag - 1], correlations[lag], correlations[lag + 1]];
    if (center >= best * 0.92 && center >= left && center >= right) {
      const curvature = left - 2 * center + right;
      const offset = curvature < 0 ? (0.5 * (left - right)) / curvature : 0;
      return (lag + offset) * factor;
    }
  }

  return 0;
}
