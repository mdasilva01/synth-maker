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

// In-place radix-2 FFT: `re` and `im` (Float64Arrays, a power-of-two long)
// become the spectrum. The sines and cosines for each size are worked out once.
const twiddleTables = new Map();
export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      let t = re[i];
      re[i] = re[j];
      re[j] = t;
      t = im[i];
      im[i] = im[j];
      im[j] = t;
    }
  }
  let table = twiddleTables.get(n);
  if (!table) {
    table = { cos: new Float64Array(n >> 1), sin: new Float64Array(n >> 1) };
    for (let k = 0; k < n >> 1; k++) {
      table.cos[k] = Math.cos((-2 * Math.PI * k) / n);
      table.sin[k] = Math.sin((-2 * Math.PI * k) / n);
    }
    twiddleTables.set(n, table);
  }
  for (let len = 2; len <= n; len <<= 1) {
    const half = len >> 1;
    const step = n / len;
    for (let i = 0; i < n; i += len) {
      for (let k = 0; k < half; k++) {
        const wr = table.cos[k * step];
        const wi = table.sin[k * step];
        const a = i + k;
        const b = a + half;
        const tr = re[b] * wr - im[b] * wi;
        const ti = re[b] * wi + im[b] * wr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
      }
    }
  }
}

// Pitch range the period search covers.
const periodLowHz = 25;
const periodHighHz = 5000;
// Working arrays for detectPeriod, kept between calls (the scope calls it
// every frame).
const periodBuffers = new Map();

// Finds the waveform's repeat length in samples (fractional), from the
// newest `window` samples, by autocorrelation at the full sample rate (the
// McLeod pitch method's normalised form: 1 is a perfect repeat). Returns 0
// when nothing repeats clearly (silence, noise, dense chords). Takes the
// first lag whose correlation is close to the best, which avoids locking onto
// a multiple of the true period, then refines it with parabolic
// interpolation. The correlations are worked out with an FFT: the same
// numbers as summing every lag, many times faster.
export function detectPeriod(samples, sampleRate, { window = 4096 } = {}) {
  const n = Math.min(samples.length, window);
  const offset = samples.length - n;
  let size = 1;
  while (size < 2 * n) size <<= 1;
  let buffers = periodBuffers.get(size);
  if (!buffers) {
    buffers = { re: new Float64Array(size), im: new Float64Array(size), energy: new Float64Array(size + 1) };
    periodBuffers.set(size, buffers);
  }
  const { re, im, energy } = buffers;

  // energy[k]: the sum of squares of the first k samples, so each lag's
  // normaliser (the energy of both overlapping stretches) is two lookups.
  energy[0] = 0;
  for (let i = 0; i < n; i++) {
    const x = samples[offset + i];
    re[i] = x;
    energy[i + 1] = energy[i] + x * x;
  }
  re.fill(0, n);
  im.fill(0);
  if (energy[n] / n < 1e-5) return 0;

  // Autocorrelation: the inverse FFT of the power spectrum. The zero padding
  // to twice the length keeps lags from wrapping round; the power spectrum is
  // real and symmetric, so a forward FFT inverts it (scaled by `size`).
  fft(re, im);
  for (let k = 0; k < size; k++) {
    re[k] = re[k] * re[k] + im[k] * im[k];
    im[k] = 0;
  }
  fft(re, im);

  const minLag = Math.max(2, Math.floor(sampleRate / periodHighHz));
  const maxLag = Math.min(n >> 1, Math.floor(sampleRate / periodLowHz));
  const correlation = (lag) => {
    const norm = energy[n - lag] + energy[n] - energy[lag];
    return norm > 0 ? (2 * re[lag]) / size / norm : 0;
  };
  let best = 0;
  for (let lag = minLag; lag <= maxLag; lag++) best = Math.max(best, correlation(lag));
  if (best < 0.6) return 0;

  for (let lag = minLag + 1; lag <= maxLag; lag++) {
    const [left, center, right] = [correlation(lag - 1), correlation(lag), correlation(lag + 1)];
    if (center >= best * 0.92 && center >= left && center >= right) {
      const curvature = left - 2 * center + right;
      const shift = curvature < 0 ? (0.5 * (left - right)) / curvature : 0;
      return lag + shift;
    }
  }

  return 0;
}
