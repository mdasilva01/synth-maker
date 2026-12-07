// Measurements of rendered sound: what a judge reads (how bright, noisy,
// rough, long a sound is), with no UI and no audio context, so they run on
// any samples (a render from audio/batch.js, a test signal).
//
// These are the sound check-up's measures (data/checkup), computed the same
// way, so their numbers compare with the rated sounds'; roughness is new.
//
// Frames: a 2048-point FFT (Hann window) every 512 samples. "Active" frames
// are within 40 dB of the loudest; averages over frames weigh each by its
// energy, so the loud part of a sound counts most.

import { measureLoudnessDb } from "./loudness.js";

const N = 2048;
const hop = 512;
const bins = N / 2;
const hann = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
export const bandEdges = [20, 120, 250, 500, 1000, 2000, 4000, 8000, 12000, 22050];
const logBands = Array.from({ length: 41 }, (_, i) => 30 * Math.pow(18000 / 30, i / 40));
const r3 = (x) => (Number.isFinite(x) ? Math.round(x * 1000) / 1000 : null);
const db = (x) => 10 * Math.log10(x + 1e-20);

// In-place radix-2 FFT.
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
  for (let len = 2; len <= n; len <<= 1) {
    const angle = (-2 * Math.PI) / len;
    const wr = Math.cos(angle);
    const wi = Math.sin(angle);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k;
        const b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci;
        const ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

// Roughness of one frame (Vassilakis 2007, after Sethares): the beating of
// every pair of strong partials. Partials are the spectrum's peaks from 50 Hz
// to 5 kHz within 40 dB of the frame's strongest anywhere (the 16 strongest,
// their frequency refined between bins), read relative to that strongest,
// so the number doesn't depend on level. A pair of equal partials about a
// quarter of a critical band apart is the roughest pair, about 0.09 at any
// pitch (440 and 470 Hz, or 2,000 and 2,080 Hz); a pure tone or an octave
// gives 0. Many partials add up: a saw is about 0.15, white noise 0.5+. It reads a longer
// frame than the other measures (8192 points, 5.4 Hz apart at 44.1 kHz),
// so partials beating 20-90 Hz apart, the roughest range, stay apart.
const roughN = 8192;
const roughHann = Float32Array.from({ length: roughN }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / roughN));
function frameRoughness(power, binHz) {
  const n = power.length;
  const lo = Math.max(2, Math.round(50 / binHz));
  const hi = Math.min(n - 2, Math.round(5000 / binHz));
  let strongest = 0;
  for (let k = 1; k < n; k++) strongest = Math.max(strongest, power[k]);
  if (strongest <= 0) return 0;
  const peaks = [];
  for (let k = lo; k <= hi; k++) {
    const p = power[k];
    if (p < strongest * 1e-4 || p < power[k - 1] || p <= power[k + 1]) continue;
    // Parabolic interpolation on log power for the peak's true frequency.
    const a = Math.log(power[k - 1] + 1e-30);
    const b = Math.log(p + 1e-30);
    const c = Math.log(power[k + 1] + 1e-30);
    const offset = a - 2 * b + c === 0 ? 0 : (0.5 * (a - c)) / (a - 2 * b + c);
    peaks.push({ f: (k + offset) * binHz, a: Math.sqrt(p / strongest) });
  }
  peaks.sort((x, y) => y.a - x.a);
  const top = peaks.slice(0, 16);
  let total = 0;
  for (let i = 0; i < top.length; i++) {
    for (let j = i + 1; j < top.length; j++) {
      const [low, high] = top[i].f < top[j].f ? [top[i], top[j]] : [top[j], top[i]];
      const s = 0.24 / (0.0207 * low.f + 18.96);
      const df = high.f - low.f;
      const amin = Math.min(low.a, high.a);
      const x = (low.a * high.a) ** 0.1;
      const y = 0.5 * ((2 * amin) / (low.a + high.a)) ** 3.11;
      const z = Math.exp(-3.5 * s * df) - Math.exp(-5.75 * s * df);
      total += x * y * z;
    }
  }
  return total;
}

/**
 * Every measure of a rendered phrase.
 *
 * @param audio.channels One or two Float32Arrays (mixed to mono to measure).
 * @param audio.sampleRate Samples per second.
 * @param audio.notes What played: each { at, hold } in seconds (batch.js
 *   gives them); without them the whole render counts as one note at 0.
 * @param audio.phraseEnd When the last note was let go (default: the end).
 * @param audio.releaseSeconds How long the release runs after that.
 * @returns A flat object of numbers (null where a measure has nothing to
 *   read), plus `spectrum` (40 log bands, dB) and `env` (about 120 points,
 *   dB from the loudest). See data/checkup/README.md for what each means.
 */
export function measureAudio({ channels, sampleRate, notes = null, phraseEnd = null, releaseSeconds = 0 }) {
  const left = channels[0];
  const right = channels[1] ?? channels[0];
  const len = left.length;
  const binHz = sampleRate / N;
  const hzBin = (hz) => Math.min(bins - 1, Math.max(1, Math.round(hz / binHz)));
  const played = notes ?? [{ at: 0, hold: len / sampleRate }];
  const end = phraseEnd ?? Math.max(...played.map((note) => note.at + note.hold));

  const x = new Float32Array(len);
  let side = 0;
  let mid = 0;
  for (let i = 0; i < len; i++) {
    x[i] = 0.5 * (left[i] + right[i]);
    const s = 0.5 * (left[i] - right[i]);
    side += s * s;
    mid += x[i] * x[i];
  }
  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < len; i++) {
    const a = Math.abs(x[i]);
    if (a > peak) peak = a;
    sumSq += x[i] * x[i];
  }
  const rms = Math.sqrt(sumSq / len);

  // Frames.
  const frames = [];
  const totalSpec = new Float64Array(bins);
  const re = new Float64Array(N);
  const im = new Float64Array(N);
  const lo = hzBin(100);
  const hi = hzBin(16000);
  const hfLo = hzBin(4000);
  const pkLo = hzBin(2000);
  const pkHi = hzBin(12000);
  for (let start = 0; start + N <= len; start += hop) {
    for (let i = 0; i < N; i++) {
      re[i] = x[start + i] * hann[i];
      im[i] = 0;
    }
    fft(re, im);
    const P = new Float64Array(bins);
    let E = 0;
    let cent = 0;
    for (let k = 1; k < bins; k++) {
      P[k] = re[k] * re[k] + im[k] * im[k];
      E += P[k];
      cent += P[k] * k * binHz;
      totalSpec[k] += P[k];
    }
    // Flatness: geometric over arithmetic mean of power (1 is white noise,
    // near 0 a few clean partials), 100 Hz-16 kHz and 4-16 kHz.
    const flat = (a, b) => {
      let g = 0;
      let m = 0;
      for (let k = a; k < b; k++) {
        g += Math.log(P[k] + 1e-20);
        m += P[k];
      }
      m /= b - a;
      return m > 0 ? Math.exp(g / (b - a)) / m : 0;
    };
    // Narrow peaks 2-12 kHz: energy in bins standing 10x above their neighbourhood.
    let peakE = 0;
    let bandE = 0;
    let win = 0;
    const W = 20;
    for (let k = pkLo - W; k <= pkLo + W; k++) win += P[k];
    for (let k = pkLo; k < pkHi; k++) {
      const local = (win - P[k]) / (2 * W);
      bandE += P[k];
      if (P[k] > 10 * local) peakE += P[k];
      win += P[k + W + 1] - P[k - W];
    }
    let hfE = 0;
    for (let k = hfLo; k < hi; k++) hfE += P[k];
    frames.push({ t: (start + N / 2) / sampleRate, E, cent: E > 0 ? cent / E : 0, flat: flat(lo, hi), hfFlat: flat(hfLo, hi), hfE, peakE, bandE, P });
  }
  const maxE = Math.max(...frames.map((f) => f.E), 1e-20);
  const active = frames.filter((f) => f.E > maxE * 1e-4);
  const wsum = (key, list = active) => {
    let s = 0;
    let w = 0;
    for (const f of list) {
      s += f[key] * f.E;
      w += f.E;
    }
    return w > 0 ? s / w : null;
  };
  // Roughness, from its own longer frames, weighed by energy like the rest.
  let roughSum = 0;
  let roughWeight = 0;
  {
    const rRe = new Float64Array(roughN);
    const rIm = new Float64Array(roughN);
    const rFrames = [];
    for (let start = 0; start + roughN <= len; start += roughN / 2) {
      for (let i = 0; i < roughN; i++) {
        rRe[i] = x[start + i] * roughHann[i];
        rIm[i] = 0;
      }
      fft(rRe, rIm);
      const P = new Float64Array(roughN / 2);
      let E = 0;
      for (let k = 1; k < roughN / 2; k++) {
        P[k] = rRe[k] * rRe[k] + rIm[k] * rIm[k];
        E += P[k];
      }
      rFrames.push({ P, E });
    }
    const rMax = Math.max(...rFrames.map((f) => f.E), 1e-20);
    for (const f of rFrames) {
      if (f.E <= rMax * 1e-4) continue;
      roughSum += frameRoughness(f.P, sampleRate / roughN) * f.E;
      roughWeight += f.E;
    }
  }

  // Band shares and the long-term spectrum.
  const totalE = totalSpec.reduce((a, b) => a + b, 0) || 1e-20;
  const band = (a, b) => {
    let s = 0;
    for (let k = hzBin(a); k < hzBin(b); k++) s += totalSpec[k];
    return s / totalE;
  };
  const bandShares = {};
  for (let i = 0; i < bandEdges.length - 1; i++) bandShares[`b${bandEdges[i]}_${bandEdges[i + 1]}`] = r3(band(bandEdges[i], bandEdges[i + 1]));
  const spectrum = [];
  for (let i = 0; i < logBands.length - 1; i++) spectrum.push(r3(db(band(logBands[i], logBands[i + 1]))));
  let rolloff = 0;
  let acc = 0;
  for (let k = 1; k < bins; k++) {
    acc += totalSpec[k];
    if (acc >= 0.85 * totalE) {
      rolloff = k * binHz;
      break;
    }
  }

  // The tail: after the last note's release has finished.
  const tailStart = end + releaseSeconds + 0.05;
  const tailFrames = frames.filter((f) => f.t > tailStart);
  const tailE = tailFrames.reduce((s, f) => s + f.E, 0);
  const allE = frames.reduce((s, f) => s + f.E, 0) || 1e-20;
  // Late part of each hit: from 120 ms after a note starts until the next.
  const onsets = [...new Set(played.map((note) => note.at))].sort((a, b) => a - b);
  const since = (t) => {
    let last = null;
    for (const o of onsets) if (o <= t) last = o;
    return last;
  };
  const lateFrames = frames.filter((f) => since(f.t) !== null && f.t - since(f.t) > 0.12);
  const earlyFrames = frames.filter((f) => since(f.t) !== null && f.t - since(f.t) <= 0.06);

  // Movement while notes are held (each note's first 120 ms left out).
  const held = frames.filter((f) => played.some((note) => f.t > note.at + 0.12 && f.t < note.at + note.hold) && f.E > maxE * 1e-3);
  const std = (arr) => {
    if (arr.length < 3) return null;
    const m = arr.reduce((a, b) => a + b, 0) / arr.length;
    return Math.sqrt(arr.reduce((a, b) => a + (b - m) ** 2, 0) / arr.length);
  };
  const heldDb = held.map((f) => db(f.E));
  const heldCent = held.map((f) => Math.log2(Math.max(f.cent, 20)));
  let flux = 0;
  let fluxN = 0;
  for (let i = 1; i < held.length; i++) {
    if (held[i].t - held[i - 1].t > hop / sampleRate + 1e-6) continue;
    let s = 0;
    let a = 0;
    let b = 0;
    for (let k = 1; k < bins; k += 4) {
      const p = Math.sqrt(held[i].P[k]);
      const q = Math.sqrt(held[i - 1].P[k]);
      s += (p - q) ** 2;
      a += p * p;
      b += q * q;
    }
    flux += s / (Math.sqrt(a * b) + 1e-20);
    fluxN++;
  }

  // The envelope (10 ms RMS), for attack and ring-out.
  const step = Math.round(sampleRate * 0.01);
  const env = [];
  for (let i = 0; i + step <= len; i += step) {
    let s = 0;
    for (let j = i; j < i + step; j++) s += x[j] * x[j];
    env.push(Math.sqrt(s / step));
  }
  const envMax = Math.max(...env, 1e-9);
  const firstOn = Math.round(onsets[0] / 0.01);
  const nextOn = onsets[1] != null ? Math.round(onsets[1] / 0.01) : env.length;
  let firstPeak = 0;
  for (let i = firstOn; i < nextOn; i++) firstPeak = Math.max(firstPeak, env[i] ?? 0);
  let attack = null;
  for (let i = firstOn; i < nextOn; i++) {
    if (env[i] >= 0.9 * firstPeak) {
      attack = (i - firstOn) * 0.01;
      break;
    }
  }
  let lastLoud = 0;
  for (let i = 0; i < env.length; i++) if (env[i] > envMax * 0.01) lastLoud = i;
  const envOut = [];
  const envStep = Math.max(1, Math.ceil(env.length / 120));
  for (let i = 0; i < env.length; i += envStep) envOut.push(r3(20 * Math.log10(env[i] / envMax + 1e-6)));

  // Clicks: sudden broadband jumps. The second difference's energy over 2 ms
  // windows against the median of the 200 ms around it, away from note
  // starts and ends (where a hit is meant to be).
  const d2 = new Float32Array(len);
  for (let i = 2; i < len; i++) d2[i] = x[i] - 2 * x[i - 1] + x[i - 2];
  const w2 = Math.round(sampleRate * 0.002);
  const winE = [];
  for (let i = 0; i + w2 <= len; i += w2) {
    let s = 0;
    for (let j = i; j < i + w2; j++) s += d2[j] * d2[j];
    winE.push(s / w2);
  }
  const d2Mean = winE.reduce((a, b) => a + b, 0) / (winE.length || 1);
  const excused = (t) => played.some((note) => Math.abs(t - note.at) < 0.02 || Math.abs(t - (note.at + note.hold)) < 0.02);
  let clicks = 0;
  let clickMax = 0;
  const half = 50;
  for (let i = half; i < winE.length - half; i++) {
    const t = (i * w2) / sampleRate;
    if (excused(t) || winE[i] < d2Mean * 0.5) continue;
    const around = winE.slice(i - half, i + half).sort((a, b) => a - b)[half];
    const score = winE[i] / (around + 1e-20);
    if (score > clickMax) clickMax = score;
    if (score > 30 && winE[i] > winE[i - 1] * 4) {
      clicks++;
      i += 10;
    }
  }

  const sumOver = (list, key) => list.reduce((s, f) => s + f[key], 0);
  return {
    loudness: r3(measureLoudnessDb({ numberOfChannels: 2, sampleRate, getChannelData: (c) => (c === 0 ? left : right) })),
    peakDb: r3(20 * Math.log10(peak + 1e-9)),
    crestDb: r3(20 * Math.log10(peak / (rms + 1e-12))),
    width: r3(side / (mid + 1e-20)),
    centroid: r3(wsum("cent")),
    rolloff: r3(rolloff),
    flatness: r3(wsum("flat")),
    hfFlatness: r3(wsum("hfFlat")),
    hfShare: r3(sumOver(active, "hfE") / (sumOver(active, "E") || 1e-20)),
    peakiness: r3(sumOver(active, "peakE") / (sumOver(active, "bandE") || 1e-20)),
    roughness: roughWeight > 0 ? r3(roughSum / roughWeight) : null,
    ...bandShares,
    tailShare: r3(tailE / allE),
    tailFlatness: tailFrames.length ? r3(wsum("flat", tailFrames.filter((f) => f.E > maxE * 1e-5))) : null,
    lateShare: r3(sumOver(lateFrames, "E") / allE),
    lateFlatness: lateFrames.length ? r3(wsum("flat", lateFrames)) : null,
    lateHfShare: lateFrames.length ? r3(sumOver(lateFrames, "hfE") / (sumOver(lateFrames, "E") || 1e-20)) : null,
    earlyFlatness: earlyFrames.length ? r3(wsum("flat", earlyFrames)) : null,
    heldDbStd: r3(std(heldDb)),
    heldCentStd: r3(std(heldCent)),
    flux: fluxN ? r3(flux / fluxN) : null,
    attack: r3(attack),
    ringOut: r3(lastLoud * 0.01 - end),
    clicks,
    clickMax: r3(clickMax),
    spectrum,
    env: envOut,
  };
}

// The measures of a batch render (audio/batch.js renderPatch's result).
export function measureRender({ buffer, notes, phraseEnd, releaseSeconds }) {
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  return measureAudio({ channels, sampleRate: buffer.sampleRate, notes, phraseEnd, releaseSeconds });
}
