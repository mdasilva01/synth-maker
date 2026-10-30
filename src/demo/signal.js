// The default patch's signal chain, computed stage by stage with the engine's
// own formulas: the same harmonic tables, envelope shapes, Web Audio biquad
// filters and drive curve. Each render is a quasi-static snapshot: envelopes
// and filter sweeps are held at their value at time `t` for the ~90 ms window,
// which is short next to how fast they move.
import { getHarmonicAmplitude, getPatchInputGain, getStageMagnitude } from "../audio/engine.js";
import { createDriveCurve } from "../lib/dsp.js";

export const sampleRate = 44100;
export const windowSize = 4096;
const warmup = 4096;
const harmonicCount = 64;

// The default "Synthpop Lead" patch.
export const demoPatch = {
  oscillators: [
    { id: 1, type: "saw", octave: 0, detune: -8, gain: 0.26 },
    { id: 2, type: "saw", octave: 0, detune: 8, gain: 0.26 },
    { id: 3, type: "square", octave: -1, detune: 0, gain: 0.14 },
  ],
  amp: { attack: 0.015, decay: 0.16, sustain: 0.62, release: 0.42 },
  filter: { cutoff: 3400, resonance: 2.2 },
  env1: { attack: 0.005, decay: 0.25, sustain: 0.4, release: 0.3, amount: 2800 },
  lfo1: { rate: 0.85, amount: 350 },
  velocityAmount: 60,
  drive: 0.08,
  tone: { cutoff: 7200, resonance: 0.8 },
  noteOff: 0.8,
};

export const timelineEnd = 1.8;

// --- Waves -------------------------------------------------------------------

const waveCache = {};
// Harmonic amplitudes of a wave, scaled so the summed wave peaks at 1 (Web
// Audio normalizes periodic waves the same way).
export function getWave(type) {
  if (!waveCache[type]) {
    const amps = Array.from({ length: harmonicCount + 1 }, (_, n) => (n === 0 ? 0 : getHarmonicAmplitude(type, n)));
    let peak = 0;
    for (let i = 0; i < 2048; i++) {
      const theta = (2 * Math.PI * i) / 2048;
      let sum = 0;
      for (let n = 1; n <= harmonicCount; n++) sum += amps[n] * Math.sin(n * theta);
      peak = Math.max(peak, Math.abs(sum));
    }
    waveCache[type] = { amps, scale: 1 / peak };
  }
  return waveCache[type];
}

export function oscillatorFrequency(f0, osc) {
  return f0 * 2 ** osc.octave * 2 ** (osc.detune / 1200);
}

// --- Envelopes -----------------------------------------------------------------

// ADSR as the engine schedules it: linear attack and decay, then an
// exponential release from wherever the note-off caught it.
function adsr(t, { attack, decay, sustain, release }, noteOff, { minAttack, releaseTau }) {
  const attackEnd = Math.max(attack, minAttack);
  const held = (x) => (x < attackEnd ? x / attackEnd : x < attackEnd + decay ? 1 + (sustain - 1) * ((x - attackEnd) / decay) : sustain);
  if (t <= noteOff) return held(t);
  return held(noteOff) * Math.exp(-(t - noteOff) / releaseTau(release));
}

export function ampEnvelope(t, patch) {
  return adsr(t, patch.amp, patch.noteOff, {
    minAttack: 0.006,
    releaseTau: (release) => Math.max(Math.min(Math.max(release, 0.045), 2.5) / 5, 0.012),
  });
}

export function filterEnvelope(t, patch) {
  return adsr(t, patch.env1, patch.noteOff, { minAttack: 0.002, releaseTau: (release) => Math.max(release, 0.01) / 4 });
}

export function lfoValue(t, patch) {
  return Math.sin(2 * Math.PI * patch.lfo1.rate * t);
}

// The time of the last whole period of the patch's lowest oscillator before
// t: every oscillator at a whole octave above it repeats there too.
export function periodStart(t, patch, f0) {
  const lowest = f0 * 2 ** Math.min(...patch.oscillators.map((osc) => osc.octave));
  return Math.floor(t * lowest) / lowest;
}

export function keytrackCents(f0) {
  return 600 * Math.log2(f0 / 261.63);
}

export function cutoffAt(t, patch, f0) {
  const hz = patch.filter.cutoff + patch.env1.amount * filterEnvelope(t, patch) + patch.lfo1.amount * lfoValue(t, patch);
  return Math.max(0, hz) * 2 ** (keytrackCents(f0) / 1200);
}

export function velocityGain(velocity, patch) {
  const strength = patch.velocityAmount / 100;
  return 1 - strength + strength * velocity;
}

// The level the engine sets before the filter so the drive stage gets a
// healthy signal (engine.getPatchInputGain).
export function inputGain(patch, f0) {
  const settled = (patch.filter.cutoff + patch.env1.amount * patch.env1.sustain) * 2 ** (keytrackCents(f0) / 1200);
  return getPatchInputGain({
    enabledOscillators: patch.oscillators,
    effectiveNoiseLevel: 0,
    baseFrequency: f0,
    magnitudeAt: (frequency) => getStageMagnitude({ type: "lowpass", cutoff: settled, resonance: patch.filter.resonance, vowel: 0 }, frequency),
    sustainLevel: patch.amp.sustain,
    driveAmount: patch.drive,
  });
}

// --- DSP -----------------------------------------------------------------------

// Web Audio's biquad (RBJ cookbook, with Q in dB for low/highpass).
export function biquad(input, type, frequency, qDb) {
  const w0 = (2 * Math.PI * Math.min(Math.max(frequency, 1), sampleRate / 2 - 1)) / sampleRate;
  const alpha = Math.sin(w0) / (2 * 10 ** (qDb / 20));
  const cos = Math.cos(w0);
  const b = type === "lowpass" ? [(1 - cos) / 2, 1 - cos, (1 - cos) / 2] : [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2];
  const a0 = 1 + alpha;
  const a1 = -2 * cos;
  const a2 = 1 - alpha;
  const out = new Float32Array(input.length);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  for (let i = 0; i < input.length; i++) {
    const x = input[i];
    const y = (b[0] * x + b[1] * x1 + b[2] * x2 - a1 * y1 - a2 * y2) / a0;
    out[i] = y;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
  }
  return out;
}

// Magnitude of that biquad at a frequency, for the filter curve.
export function biquadMagnitude(type, cutoff, qDb, frequency) {
  const x = frequency / Math.max(cutoff, 1);
  const q = 10 ** (qDb / 20);
  const denominator = Math.sqrt((1 - x * x) ** 2 + (x / q) ** 2);
  return type === "lowpass" ? 1 / denominator : (x * x) / denominator;
}

export function driveAmountFactor(drive) {
  return 1 + drive * 64;
}

function waveshape(input, drive) {
  const curve = createDriveCurve(drive, "softClip");
  const last = curve.length - 1;
  const out = new Float32Array(input.length);
  for (let i = 0; i < input.length; i++) {
    const position = ((Math.max(-1, Math.min(1, input[i])) + 1) / 2) * last;
    const index = Math.floor(position);
    const frac = position - index;
    out[i] = curve[index] + (curve[Math.min(last, index + 1)] - curve[index]) * frac;
  }
  return out;
}

// --- Rendering -------------------------------------------------------------------

function renderOscillator(osc, f0, t, length) {
  const out = new Float32Array(length);
  const { amps, scale } = getWave(osc.type);
  const frequency = oscillatorFrequency(f0, osc);
  for (let n = 1; n <= harmonicCount; n++) {
    const amp = amps[n] * scale * osc.gain;
    if (amp === 0 || n * frequency >= sampleRate / 2) continue;
    // Rotate a phasor instead of calling sin for every sample.
    const step = (2 * Math.PI * n * frequency) / sampleRate;
    const start = 2 * Math.PI * n * frequency * (t - warmup / sampleRate);
    let s = Math.sin(start);
    let c = Math.cos(start);
    const ds = Math.sin(step);
    const dc = Math.cos(step);
    for (let i = 0; i < length; i++) {
      out[i] += amp * s;
      const next = s * dc + c * ds;
      c = c * dc - s * ds;
      s = next;
    }
  }
  return out;
}

export const stageIds = ["osc", "env", "filter", "drive", "tone"];

// Every stage's signal at time t. `length` includes the filter warm-up.
// Waves are drawn starting at `phaseTime` (default t): snapping it to whole
// periods keeps the display still from frame to frame, like a triggered
// scope, while envelopes and filter sweeps still follow t.
export function renderStages(patch, { f0, t, velocity, phaseTime = t, length = warmup + windowSize }) {
  const perOsc = patch.oscillators.map((osc) => renderOscillator(osc, f0, phaseTime, length));
  const osc = new Float32Array(length);
  perOsc.forEach((wave) => wave.forEach((value, i) => (osc[i] += value)));

  const level = ampEnvelope(t, patch) * velocityGain(velocity, patch) * inputGain(patch, f0);
  const env = osc.map((value) => value * level);
  const filter = biquad(env, "lowpass", cutoffAt(t, patch, f0), patch.filter.resonance);
  const drive = biquad(waveshape(filter, patch.drive), "highpass", 12, 0.707);
  const tone = biquad(drive, "lowpass", patch.tone.cutoff, patch.tone.resonance);

  const trim = (signal) => signal.subarray(warmup);
  return {
    perOsc: perOsc.map(trim),
    stages: { osc: trim(osc), env: trim(env), filter: trim(filter), drive: trim(drive), tone: trim(tone) },
  };
}

// --- Spectrum ---------------------------------------------------------------------

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const angle = (-2 * Math.PI) / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < size / 2; k++) {
        const wr = Math.cos(angle * k);
        const wi = Math.sin(angle * k);
        const a = start + k;
        const b = a + size / 2;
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

// Magnitude spectrum in dB (Hann window), bins 0..N/2.
export function spectrumDb(signal) {
  const n = signal.length;
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  for (let i = 0; i < n; i++) re[i] = signal[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)));
  fft(re, im);
  const out = new Float32Array(n / 2);
  for (let k = 0; k < n / 2; k++) out[k] = 20 * Math.log10(Math.max(1e-7, (Math.hypot(re[k], im[k]) * 4) / n));
  return out;
}
