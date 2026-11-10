// Cutting a recording's region into wavetable frames (see
// lib/sampleTables.js). Pure functions with no page access, so they run in
// the background worker (sampleCut.worker.js) as well as on the page.
import { fft } from "./spectrum.js";
import { buildFromSpectra, cycleSpectrum, maxHarmonic, tableSize } from "./wavetables.js";

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

function mixDown(channels) {
  if (channels.length === 1) return channels[0];
  const mono = new Float32Array(channels[0].length);
  for (let i = 0; i < mono.length; i++) mono[i] = (channels[0][i] + channels[1][i]) / 2;
  return mono;
}

// The sound's period in samples near `center`, by autocorrelation between
// 40 Hz and 1500 Hz, or 0 if it has no clear pitch. Only samples between
// `from` and `to` (the region) are read, and at least two periods must fit.
// Searching only near `around` (when given) is much faster and keeps frames
// consistent.
function detectPeriod(signal, center, sampleRate, from, to, around = 0) {
  const minLag = around ? Math.max(2, Math.floor(around * 0.85)) : Math.floor(sampleRate / 1500);
  const maxLag = Math.min(around ? Math.ceil(around * 1.15) : Math.ceil(sampleRate / 40), Math.floor((to - from) / 2));
  const span = Math.min(2048, to - from - maxLag);
  if (maxLag <= minLag || span < 64) return 0;
  const start = clamp(Math.round(center - (span + maxLag) / 2), from, to - span - maxLag);
  const scores = new Float32Array(maxLag + 1);
  let best = 0;
  for (let lag = minLag; lag <= maxLag; lag++) {
    let sum = 0;
    let energyA = 0;
    let energyB = 0;
    for (let i = 0; i < span; i++) {
      const a = signal[start + i];
      const b = signal[start + i + lag];
      sum += a * b;
      energyA += a * a;
      energyB += b * b;
    }
    const score = sum / Math.sqrt(energyA * energyB + 1e-12);
    scores[lag] = score;
    best = Math.max(best, score);
  }
  if (best < 0.7) return 0;
  // The shortest lag nearly as good as the best avoids octave errors.
  for (let lag = minLag; lag <= maxLag; lag++) {
    if (scores[lag] >= best * 0.92 && (lag === maxLag || scores[lag] >= scores[lag + 1])) return lag;
  }
  return 0;
}

// The region's overall period: the median over several spots.
function regionPeriod(signal, from, to, sampleRate) {
  const found = [];
  for (let k = 0; k < 7; k++) {
    const period = detectPeriod(signal, from + ((k + 0.5) / 7) * (to - from), sampleRate, from, to);
    if (period) found.push(period);
  }
  if (found.length < 2) return 0;
  found.sort((a, b) => a - b);
  return found[Math.floor(found.length / 2)];
}

// `count` samples read from `signal` starting at a fractional index,
// stretched or squeezed from `length` samples.
function resample(signal, from, length, count) {
  const out = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const x = from + (i / count) * length;
    const index = Math.floor(x);
    const t = x - index;
    const a = signal[clamp(index, 0, signal.length - 1)];
    const b = signal[clamp(index + 1, 0, signal.length - 1)];
    out[i] = a + (b - a) * t;
  }
  return out;
}

function removeDc(cycle) {
  let mean = 0;
  for (let i = 0; i < cycle.length; i++) mean += cycle[i];
  mean /= cycle.length;
  for (let i = 0; i < cycle.length; i++) cycle[i] -= mean;
  return cycle;
}

// One cycle at the detected pitch, starting on a rising zero crossing so
// frames line up and the scan doesn't flutter.
function pitchFrame(signal, at, period) {
  let start = Math.round(at);
  const limit = Math.min(signal.length - period - 2, start + period);
  for (let i = start; i < limit; i++) {
    if (signal[i] <= 0 && signal[i + 1] > 0) {
      start = i + signal[i] / (signal[i] - signal[i + 1]);
      break;
    }
  }
  return cycleSpectrum(removeDc(resample(signal, start, period, tableSize)));
}

// tableSize samples as they are, with the end blended into the start so
// the loop doesn't click.
function chunkFrame(signal, at) {
  const cycle = resample(signal, at, tableSize, tableSize);
  const blend = 96;
  const before = resample(signal, at - blend, blend, blend);
  for (let i = 0; i < blend; i++) {
    const t = i / blend;
    cycle[tableSize - blend + i] = cycle[tableSize - blend + i] * (1 - t) + before[i] * t;
  }
  return cycleSpectrum(removeDc(cycle));
}

// The shape of the spectrum around `at`, laid over the harmonics of a
// 100 Hz tone, with fixed scattered phases so the frame isn't one spike.
const spectralSize = 4096;
const hann = Float32Array.from({ length: spectralSize }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (spectralSize - 1)));
const phases = Float64Array.from({ length: maxHarmonic + 1 }, (_, n) => ((Math.sin(n * 12.9898) * 43758.5453) % 1) * 2 * Math.PI);
function spectralFrame(signal, at, sampleRate) {
  const re = new Float32Array(spectralSize);
  const im = new Float32Array(spectralSize);
  const from = Math.round(at - spectralSize / 2);
  for (let i = 0; i < spectralSize; i++) {
    const index = from + i;
    re[i] = index >= 0 && index < signal.length ? signal[index] * hann[i] : 0;
  }
  fft(re, im);
  const binHz = sampleRate / spectralSize;
  const baseHz = 100;
  const sin = new Float64Array(maxHarmonic + 1);
  const cos = new Float64Array(maxHarmonic + 1);
  for (let n = 1; n <= maxHarmonic && n * baseHz < sampleRate / 2; n++) {
    const lo = Math.max(1, Math.floor(((n - 0.5) * baseHz) / binHz));
    const hi = Math.min(spectralSize / 2 - 1, Math.ceil(((n + 0.5) * baseHz) / binHz));
    let sum = 0;
    for (let k = lo; k <= hi; k++) sum += Math.hypot(re[k], im[k]);
    const amp = sum / Math.max(1, hi - lo + 1);
    cos[n] = amp * Math.cos(phases[n]);
    sin[n] = amp * Math.sin(phases[n]);
  }
  return { sin, cos };
}


// Builds the tables for one request: `channels` (one, or two for stereo)
// holding the region from `from` to `to` (sample indexes) with some margin
// around it. Returns the tables, named by `ids`, and the pitch found (Hz,
// 0 for none, null if not a pitch cut).
export function cutTables({ ids, channels, sampleRate, from, to, frames, method, reverse, normalize }) {
  const spots = Array.from({ length: frames }, (_, f) => from + ((f + 0.5) / frames) * (to - from));
  if (reverse) spots.reverse();

  // Pitch is found once, on the mix, so stereo sides cut the same cycles.
  // No clear pitch falls back to chunks.
  const mono = mixDown(channels);
  const period = method === "pitch" ? regionPeriod(mono, from, to, sampleRate) : 0;
  const periods = period ? spots.map((at) => detectPeriod(mono, at, sampleRate, from, to, period) || period) : null;

  const tables = channels.map((signal, c) => {
    const spectra = spots.map((at, f) => {
      if (method === "spectral") return spectralFrame(signal, at, sampleRate);
      if (periods) return pitchFrame(signal, at - periods[f] / 2, periods[f]);
      return chunkFrame(signal, at - tableSize / 2);
    });
    return buildFromSpectra(ids[c], spectra, { normalize: normalize ? "frame" : "table" });
  });
  return { tables, pitchHz: method === "pitch" ? (period ? sampleRate / period : 0) : null };
}
