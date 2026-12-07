// TEMPORARY (check-up analysis): renders every check-up sound offline,
// silently, through the real engine with the phrase the check-up plays, and
// sends measurements of each render to a local collector (port 8787).
// Delete with checkup-analysis.html once the analysis is done.
import { checkupPasses, checkupPhrase, checkupSeeds, checkupSound } from "../lib/checkup.js";
import { buildVoice, createEffectsBus, createMasterBus, getEffectsSettings, releaseVoiceAt, voiceOutputGain } from "../audio/engine.js";
import { loadWorklets } from "../audio/worklets.js";
import { measureSoundCalibration } from "../audio/render.js";
import { getCalibratedGain, measureLoudnessDb } from "../audio/loudness.js";
import { getScaleKeyboard } from "../lib/notes.js";
import { divisionSeconds } from "../lib/modulation.js";
import { soundVersion } from "../lib/soundHelpers.js";

const sampleRate = 44100;
const tempo = 120;
const keyboard = getScaleKeyboard("C", 4, "major");
const drumTypes = ["kick", "snare", "clap", "hat", "cymbal", "tom", "rim", "perc"];
const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

// The patch as App.jsx hands it to the engine (its `sound` object).
function toSound(p) {
  const shaping = p.voiceEnabled && p.shapingEnabled;
  return {
    version: soundVersion,
    oscillators: p.oscillatorsEnabled && p.sourcesEnabled ? p.oscillators : p.oscillators.map((osc) => ({ ...osc, enabled: false })),
    attack: shaping ? p.attack : 0.003,
    decay: shaping ? p.decay : 0.001,
    sustain: shaping ? p.sustain : 1,
    release: shaping ? p.release : 0.02,
    noteLength: shaping ? p.noteLength : "key",
    filterEnabled: p.filterEnabled && p.filterSectionEnabled && p.shapingEnabled,
    filterType: p.filterType,
    filterCutoff: p.filterCutoff,
    filterResonance: p.filterResonance,
    filterKeytrack: p.filterKeytrack,
    filterDrive: p.filterDrive,
    filterVowel: p.filterVowel,
    filter2Enabled: p.filter2Enabled && p.filterSectionEnabled && p.shapingEnabled,
    filter2Type: p.filter2Type,
    filter2Cutoff: p.filter2Cutoff,
    filter2Resonance: p.filter2Resonance,
    filter2Keytrack: p.filter2Keytrack,
    filter2Routing: p.filter2Routing,
    modal: p.sourcesEnabled ? p.modal : { ...p.modal, enabled: false },
    modulation: p.modulationEnabled && p.shapingEnabled ? p.modulation : { modulators: p.modulation.modulators, routes: [] },
    noiseEnabled: p.noiseEnabled && p.sourcesEnabled,
    noiseLevel: p.noiseLevel,
    noiseFilterType: p.noiseFilterType,
    noiseColor: p.noiseColor,
    noiseResonance: p.noiseResonance,
    noiseSnap: p.sourcesEnabled ? p.noiseSnap : "off",
    noiseDecay: p.noiseDecay,
    driveEnabled: p.driveEnabled && p.effectsEnabled,
    drive: p.drive,
    distortionType: p.distortionType,
    toneCutoff: p.toneCutoff,
    toneResonance: p.toneResonance,
    bitcrushEnabled: p.bitcrushEnabled && p.effectsEnabled,
    bitcrushBits: p.bitcrushBits,
    bitcrushAmount: p.bitcrushAmount,
    ringModEnabled: p.ringModEnabled && p.effectsEnabled,
    ringModRatio: p.ringModRatio,
    ringModMix: p.ringModMix,
    chorusEnabled: p.chorusEnabled && p.effectsEnabled,
    chorusMix: p.chorusMix,
    chorusDepthMs: p.chorusDepthMs,
    chorusDivision: p.chorusDivision,
    delayEnabled: p.delayEnabled && p.effectsEnabled,
    delayFeedback: p.delayFeedback,
    delayMix: p.delayMix,
    delayDivision: p.delayDivision,
    reverbEnabled: p.reverbEnabled && p.effectsEnabled,
    reverbDecay: p.reverbDecay,
    reverbMix: p.reverbMix,
    tempo,
    tempoEpoch: 0,
  };
}

// The renders made of each sound: as heard, plus versions with one part
// taken out (to find what causes a trait).
function variantsFor(type, sound) {
  const v = [["full", sound]];
  const wet = sound.reverbEnabled || sound.delayEnabled || sound.chorusEnabled;
  if (wet) v.push(["dry", { ...sound, reverbEnabled: false, delayEnabled: false, chorusEnabled: false }]);
  if (drumTypes.includes(type)) {
    if (sound.reverbEnabled) v.push(["noReverb", { ...sound, reverbEnabled: false }]);
    if (sound.delayEnabled) v.push(["noDelay", { ...sound, delayEnabled: false }]);
    if (sound.chorusEnabled) v.push(["noChorus", { ...sound, chorusEnabled: false }]);
    if (sound.noiseEnabled && sound.noiseLevel > 0) {
      v.push(["noNoise", { ...sound, noiseEnabled: false }]);
      if (sound.noiseDecay > 0) v.push(["noiseShort", { ...sound, noiseDecay: sound.noiseDecay * 0.4 }]);
      v.push(["noiseDark", { ...sound, noiseColor: sound.noiseColor * 0.5 }]);
    }
    if (sound.bitcrushEnabled) v.push(["noCrush", { ...sound, bitcrushEnabled: false }]);
  }
  if (sound.driveEnabled && sound.drive > 0.05) v.push(["noDrive", { ...sound, driveEnabled: false }]);
  return v;
}

function phraseNotes(type, sound) {
  const minHold = sound.noteLength && sound.noteLength !== "key" ? divisionSeconds(sound.noteLength, tempo) : 0;
  const notes = [];
  for (const event of checkupPhrase(type)) {
    for (const key of event.keys) {
      notes.push({ at: event.at, hold: Math.max(event.length, minHold), frequency: keyboard[key].frequency, velocity: event.velocity, chord: event.keys.length });
    }
  }
  return notes;
}

async function render(sound, patch, type, calibration) {
  const notes = phraseNotes(type, sound);
  const release = clamp(sound.release, 0.045, 2.5);
  const phraseEnd = Math.max(...notes.map((n) => n.at + n.hold));
  let tail = 0.4;
  if (sound.reverbEnabled && sound.reverbMix > 0.001) tail = Math.max(tail, clamp(sound.reverbDecay, 0.2, 6) + 0.2);
  if (sound.delayEnabled && sound.delayMix > 0.001) tail = Math.max(tail, 1.5);
  const duration = clamp(phraseEnd + release + tail, 1, 12);
  const ctx = new OfflineAudioContext(2, Math.ceil(duration * sampleRate), sampleRate);
  await loadWorklets(ctx).catch(() => {});
  const master = createMasterBus(ctx, ctx.destination, { ottEnabled: patch.ottEnabled && patch.effectsEnabled, ottDepth: patch.ottDepth });
  const effects = createEffectsBus(ctx, master.input, getEffectsSettings(sound));
  const mono = patch.voiceMode !== "poly" && patch.voiceEnabled && patch.shapingEnabled && (!sound.noteLength || sound.noteLength === "key");
  let last = null;
  for (const n of notes) {
    const glideFrom = mono && last && patch.glideTime > 0 ? last.frequency : null;
    const voice = buildVoice(ctx, sound, {
      baseFrequency: n.frequency,
      now: n.at,
      destination: effects.input,
      outputGain: voiceOutputGain * getCalibratedGain(calibration, n.frequency) / Math.sqrt(n.chord),
      glideFrom,
      glideTime: glideFrom ? patch.glideTime : 0,
      velocity: n.velocity,
    });
    releaseVoiceAt(voice, n.at + n.hold, release);
    last = n;
  }
  const buffer = await ctx.startRendering();
  return { buffer, notes, phraseEnd, release, duration };
}

// ---- Measurement ----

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
    const ang = (-2 * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti;
        re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}

const N = 2048, hop = 512, bins = N / 2;
const hann = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N));
const binHz = sampleRate / N;
const bandEdges = [20, 120, 250, 500, 1000, 2000, 4000, 8000, 12000, 22050];
const logBands = Array.from({ length: 41 }, (_, i) => 30 * Math.pow(18000 / 30, i / 40));
const hzBin = (hz) => Math.min(bins - 1, Math.max(1, Math.round(hz / binHz)));
const r3 = (x) => (Number.isFinite(x) ? Math.round(x * 1000) / 1000 : null);
const db = (x) => 10 * Math.log10(x + 1e-20);

function measure({ buffer, notes, phraseEnd, release }) {
  const L = buffer.getChannelData(0), R = buffer.getChannelData(1);
  const len = L.length;
  const x = new Float32Array(len);
  let side = 0, mid = 0;
  for (let i = 0; i < len; i++) {
    x[i] = 0.5 * (L[i] + R[i]);
    const s = 0.5 * (L[i] - R[i]);
    side += s * s; mid += x[i] * x[i];
  }
  let peak = 0, sumSq = 0;
  for (let i = 0; i < len; i++) { const a = Math.abs(x[i]); if (a > peak) peak = a; sumSq += x[i] * x[i]; }
  const rms = Math.sqrt(sumSq / len);

  // Frames.
  const frames = [];
  const totalSpec = new Float64Array(bins);
  const re = new Float64Array(N), im = new Float64Array(N);
  const lo = hzBin(100), hi = hzBin(16000), hfLo = hzBin(4000), pkLo = hzBin(2000), pkHi = hzBin(12000);
  for (let start = 0; start + N <= len; start += hop) {
    for (let i = 0; i < N; i++) { re[i] = x[start + i] * hann[i]; im[i] = 0; }
    fft(re, im);
    const P = new Float64Array(bins);
    let E = 0, cent = 0;
    for (let k = 1; k < bins; k++) { P[k] = re[k] * re[k] + im[k] * im[k]; E += P[k]; cent += P[k] * k * binHz; totalSpec[k] += P[k]; }
    // Flatness: geometric / arithmetic mean of power, 100 Hz - 16 kHz, and 4 - 16 kHz.
    const flat = (a, b) => { let g = 0, m = 0; for (let k = a; k < b; k++) { g += Math.log(P[k] + 1e-20); m += P[k]; } m /= b - a; return m > 0 ? Math.exp(g / (b - a)) / m : 0; };
    // Narrow peaks 2-12 kHz: energy in bins standing 10x above their neighbourhood.
    let peakE = 0, bandE = 0;
    let win = 0; const W = 20;
    for (let k = pkLo - W; k <= pkLo + W; k++) win += P[k];
    for (let k = pkLo; k < pkHi; k++) {
      const local = (win - P[k]) / (2 * W);
      bandE += P[k];
      if (P[k] > 10 * local) peakE += P[k];
      win += P[k + W + 1] - P[k - W];
    }
    let hfE = 0; for (let k = hfLo; k < hi; k++) hfE += P[k];
    frames.push({ t: (start + N / 2) / sampleRate, E, cent: E > 0 ? cent / E : 0, flat: flat(lo, hi), hfFlat: flat(hfLo, hi), hfE, peakE, bandE, P });
  }
  const maxE = Math.max(...frames.map((f) => f.E), 1e-20);
  const active = frames.filter((f) => f.E > maxE * 1e-4); // within 40 dB of the loudest frame
  const wsum = (key, list = active) => { let s = 0, w = 0; for (const f of list) { s += f[key] * f.E; w += f.E; } return w > 0 ? s / w : null; };

  // Band shares and the long-term spectrum.
  const totalE = totalSpec.reduce((a, b) => a + b, 0) || 1e-20;
  const band = (a, b) => { let s = 0; for (let k = hzBin(a); k < hzBin(b); k++) s += totalSpec[k]; return s / totalE; };
  const bandShares = {};
  for (let i = 0; i < bandEdges.length - 1; i++) bandShares[`b${bandEdges[i]}_${bandEdges[i + 1]}`] = r3(band(bandEdges[i], bandEdges[i + 1]));
  const spectrum = [];
  for (let i = 0; i < logBands.length - 1; i++) spectrum.push(r3(db(band(logBands[i], logBands[i + 1]))));
  let rolloff = 0;
  { let acc = 0; for (let k = 1; k < bins; k++) { acc += totalSpec[k]; if (acc >= 0.85 * totalE) { rolloff = k * binHz; break; } } }

  // Tail: after the last note's release has finished.
  const tailStart = phraseEnd + release + 0.05;
  const tailFrames = frames.filter((f) => f.t > tailStart);
  const tailE = tailFrames.reduce((s, f) => s + f.E, 0);
  const allE = frames.reduce((s, f) => s + f.E, 0) || 1e-20;
  // Late part of each hit: 120 ms after each note onset until the next.
  const onsets = [...new Set(notes.map((n) => n.at))].sort((a, b) => a - b);
  const lateFrames = frames.filter((f) => { const o = onsets.filter((t) => t <= f.t).pop(); return o != null && f.t - o > 0.12; });
  const earlyFrames = frames.filter((f) => { const o = onsets.filter((t) => t <= f.t).pop(); return o != null && f.t - o <= 0.06; });

  // Movement while notes are held (skip each note's first 120 ms).
  const held = frames.filter((f) => notes.some((n) => f.t > n.at + 0.12 && f.t < n.at + n.hold) && f.E > maxE * 1e-3);
  const std = (arr) => { if (arr.length < 3) return null; const m = arr.reduce((a, b) => a + b, 0) / arr.length; return Math.sqrt(arr.reduce((a, b) => a + (b - m) ** 2, 0) / arr.length); };
  const heldDb = held.map((f) => db(f.E));
  const heldCent = held.map((f) => Math.log2(Math.max(f.cent, 20)));
  let flux = 0, fluxN = 0;
  for (let i = 1; i < held.length; i++) {
    if (held[i].t - held[i - 1].t > hop / sampleRate + 1e-6) continue;
    let s = 0, a = 0, b = 0;
    for (let k = 1; k < bins; k += 4) { const p = Math.sqrt(held[i].P[k]), q = Math.sqrt(held[i - 1].P[k]); s += (p - q) ** 2; a += p * p; b += q * q; }
    flux += s / (Math.sqrt(a * b) + 1e-20); fluxN++;
  }

  // Envelope (10 ms RMS) for attack and ring-out.
  const step = Math.round(sampleRate * 0.01);
  const env = [];
  for (let i = 0; i + step <= len; i += step) { let s = 0; for (let j = i; j < i + step; j++) s += x[j] * x[j]; env.push(Math.sqrt(s / step)); }
  const envMax = Math.max(...env, 1e-9);
  const firstOn = Math.round(onsets[0] / 0.01);
  const nextOn = onsets[1] != null ? Math.round(onsets[1] / 0.01) : env.length;
  let firstPeak = 0; for (let i = firstOn; i < nextOn; i++) firstPeak = Math.max(firstPeak, env[i] ?? 0);
  let attack = null; for (let i = firstOn; i < nextOn; i++) if (env[i] >= 0.9 * firstPeak) { attack = (i - firstOn) * 0.01; break; }
  let lastLoud = 0; for (let i = 0; i < env.length; i++) if (env[i] > envMax * 0.01) lastLoud = i; // -40 dB
  const envOut = []; const envStep = Math.max(1, Math.ceil(env.length / 120));
  for (let i = 0; i < env.length; i += envStep) envOut.push(r3(20 * Math.log10(env[i] / envMax + 1e-6)));

  // Clicks: sudden broadband jumps. Second difference over 2 ms windows
  // against the median over the surrounding 200 ms; not near note starts
  // and ends (where a drum's hit is supposed to be).
  const d2 = new Float32Array(len);
  for (let i = 2; i < len; i++) d2[i] = x[i] - 2 * x[i - 1] + x[i - 2];
  const w2 = Math.round(sampleRate * 0.002);
  const winE = [];
  for (let i = 0; i + w2 <= len; i += w2) { let s = 0; for (let j = i; j < i + w2; j++) s += d2[j] * d2[j]; winE.push(s / w2); }
  const d2Mean = winE.reduce((a, b) => a + b, 0) / (winE.length || 1);
  const excused = (t) => notes.some((n) => Math.abs(t - n.at) < 0.02 || Math.abs(t - (n.at + n.hold)) < 0.02);
  let clicks = 0, clickMax = 0;
  const half = 50;
  for (let i = half; i < winE.length - half; i++) {
    const t = (i * w2) / sampleRate;
    if (excused(t) || winE[i] < d2Mean * 0.5) continue;
    const around = winE.slice(i - half, i + half).sort((a, b) => a - b)[half];
    const score = winE[i] / (around + 1e-20);
    if (score > clickMax) clickMax = score;
    if (score > 30 && winE[i] > winE[i - 1] * 4) { clicks++; i += 10; }
  }

  return {
    loudness: r3(measureLoudnessDb(buffer)),
    peakDb: r3(20 * Math.log10(peak + 1e-9)),
    crestDb: r3(20 * Math.log10(peak / (rms + 1e-12))),
    width: r3(side / (mid + 1e-20)),
    centroid: r3(wsum("cent")),
    rolloff: r3(rolloff),
    flatness: r3(wsum("flat")),
    hfFlatness: r3(wsum("hfFlat")),
    hfShare: r3(active.reduce((s, f) => s + f.hfE, 0) / (active.reduce((s, f) => s + f.E, 0) || 1e-20)),
    peakiness: r3(active.reduce((s, f) => s + f.peakE, 0) / (active.reduce((s, f) => s + f.bandE, 0) || 1e-20)),
    ...bandShares,
    tailShare: r3(tailE / allE),
    tailFlatness: tailFrames.length ? r3(wsum("flat", tailFrames.filter((f) => f.E > maxE * 1e-5))) : null,
    lateShare: r3(lateFrames.reduce((s, f) => s + f.E, 0) / allE),
    lateFlatness: lateFrames.length ? r3(wsum("flat", lateFrames)) : null,
    lateHfShare: lateFrames.length ? r3(lateFrames.reduce((s, f) => s + f.hfE, 0) / (lateFrames.reduce((s, f) => s + f.E, 0) || 1e-20)) : null,
    earlyFlatness: earlyFrames.length ? r3(wsum("flat", earlyFrames)) : null,
    heldDbStd: r3(std(heldDb)),
    heldCentStd: r3(std(heldCent)),
    flux: fluxN ? r3(flux / fluxN) : null,
    attack: r3(attack),
    ringOut: r3(lastLoud * 0.01 - phraseEnd),
    clicks,
    clickMax: r3(clickMax),
    spectrum,
    env: envOut,
  };
}

// ---- Driver ----

function allSounds() {
  const list = [];
  for (const pass of checkupPasses) for (const type of pass.types) for (const option of pass.options) for (const seed of checkupSeeds) list.push([pass.id, type, option.id, seed]);
  return list;
}

const status = (text) => (document.getElementById("status").textContent = text);

async function run() {
  const done = new Set(await fetch("http://127.0.0.1:8787/done").then((r) => r.json()));
  const todo = allSounds().filter(([p, t, o, s]) => !done.has(`${p}:${t}:${o}:${s}`));
  const perLoad = 60; // reload now and then, to give offline contexts back
  let count = 0;
  for (const [passId, type, option, seed] of todo) {
    const started = performance.now();
    const item = checkupSound(passId, type, option, seed);
    const sound = toSound(item.patch);
    const calibration = await measureSoundCalibration(sound, { weighting: "k" });
    const renders = {};
    for (const [name, variant] of variantsFor(type, sound)) renders[name] = measure(await render(variant, item.patch, type, calibration));
    await fetch("http://127.0.0.1:8787/", {
      method: "POST",
      body: JSON.stringify({ id: item.id, elapsed: Math.round(performance.now() - started), renders }),
    });
    count++;
    status(`${done.size + count} / ${done.size + todo.length}  (${item.id})`);
    if (count >= perLoad) {
      location.reload();
      return;
    }
  }
  status(`done: ${done.size + count}`);
  document.title = "analysis done";
}

run().catch((error) => {
  status(`error: ${error.stack || error}`);
  console.error(error);
});
