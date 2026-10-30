// Voice engine: builds each note's audio graph from a plain `sound` settings
// object, plus the shared output stage, worklets, and loudness helpers.
import { createDriveCurve } from "../lib/dsp.js";
import { createDefaultWave, sampleShape, shapeToHarmonics } from "../lib/shapes.js";
import { isWorkletReady, loadWorklets } from "./worklets.js";
import { divisionSeconds, getCurveLength, getLfoRate, getSourceInfo, migrateLegacyModulation, sampleLfo } from "../lib/modulation.js";
import { getMalletSeconds, getModalSpectrum } from "../lib/modal.js";

export const noiseRequiredTypes = ["hat", "cymbal", "clap"];
const drumPitchDrop = {
  kick: { start: 3.2, end: 0.82, time: 0.09 },
  tom: { start: 1.85, end: 0.92, time: 0.16 },
  perc: { start: 1.45, end: 0.95, time: 0.07 },
  rim: { start: 1.25, end: 1, time: 0.025 },
};
const sharedNoiseBuffers = new WeakMap();
const sharedReverbImpulses = new WeakMap();

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function getHarmonicAmplitude(type, n) {
  if (type === "sine") return n === 1 ? 1 : 0;
  if (type === "saw") return -(2 / Math.PI) * (1 / n);

  if (type === "square") {
    if (n % 2 === 0) return 0;
    return (4 / Math.PI) * (1 / n);
  }

  if (type === "triangle") {
    if (n % 2 === 0) return 0;
    const k = (n - 1) / 2;
    return (8 / (Math.PI * Math.PI)) * ((-1) ** k) * (1 / (n * n));
  }

  return 0;
}

export function centsToMultiplier(cents) {
  return 2 ** (cents / 1200);
}

export function octaveToMultiplier(octave) {
  return 2 ** octave;
}

export function getOscillatorFrequency(baseFrequency, oscillator) {
  return baseFrequency * octaveToMultiplier(oscillator.octave) * centsToMultiplier(oscillator.detune);
}

export function getOscillatorPan(space, index, total) {
  if (total <= 1) return 0;

  const scatteredPattern = [-0.76, 0.72, -0.42, 0.38, -0.9, 0.88, -0.18, 0.16];
  const widePattern = [-0.32, 0.32, -0.18, 0.18, -0.46, 0.46, -0.08, 0.08];

  if (space === "scattered") return scatteredPattern[index % scatteredPattern.length];
  if (space === "wide") return widePattern[index % widePattern.length];
  return 0;
}

const periodicWaveCache = new WeakMap();

export function createPhaseShiftedPeriodicWave(audioContext, type, phaseDegrees, drawnShape) {
  let cache = periodicWaveCache.get(audioContext);
  if (!cache) {
    cache = new Map();
    periodicWaveCache.set(audioContext, cache);
  }
  const key = `${type}|${phaseDegrees}|${type === "draw" ? JSON.stringify(drawnShape) : ""}`;
  if (!cache.has(key)) {
    if (cache.size > 300) cache.clear();
    cache.set(key, buildPeriodicWave(audioContext, type, phaseDegrees, drawnShape));
  }
  return cache.get(key);
}

function buildPeriodicWave(audioContext, type, phaseDegrees, drawnShape) {
  const harmonicCount = 64;

  if (type === "draw") {
    const { real, imag } = shapeToHarmonics(drawnShape || createDefaultWave(), harmonicCount, phaseDegrees);
    return audioContext.createPeriodicWave(real, imag, { disableNormalization: false });
  }

  const real = new Float32Array(harmonicCount + 1);
  const imag = new Float32Array(harmonicCount + 1);
  const phaseRadians = (phaseDegrees * Math.PI) / 180;

  for (let n = 1; n <= harmonicCount; n++) {
    const amp = getHarmonicAmplitude(type, n);
    real[n] = amp * Math.sin(n * phaseRadians);
    imag[n] = amp * Math.cos(n * phaseRadians);
  }

  return audioContext.createPeriodicWave(real, imag, { disableNormalization: false });
}

// Phase (0..1) of a loop running at `rate` Hz on the audio context's clock.
// Starting every voice's loops from this shared phase keeps a chord's notes
// wobbling together instead of drifting against each other.
export function getSyncedPhase(now, rate) {
  // Always 0..1: offline renders start before the live tempo clock's epoch,
  // and a negative offset would make AudioBufferSourceNode.start() throw.
  return (((now * rate) % 1) + 1) % 1;
}

export function createSyncedSineWave(audioContext, phase) {
  const angle = 2 * Math.PI * phase;
  return audioContext.createPeriodicWave(new Float32Array([0, Math.sin(angle)]), new Float32Array([0, Math.cos(angle)]));
}

export function connectChain(nodes) {
  nodes.reduce((from, to) => {
    from.connect(to);
    return to;
  });
}

export function getDistortionLabel(type) {
  const labels = {
    softClip: "Soft clip",
    hardClip: "Hard clip",
    foldback: "Foldback",
    asymmetric: "Asym",
    fuzz: "Fuzz",
  };

  return labels[type] || type;
}

// Every processor loads from the bundled worklet module (src/audio/worklets).
// `loadBitcrusherModule` is the older name, kept for existing callers.
export { isWorkletReady, loadWorklets, loadWorklets as loadBitcrusherModule };

export const keytrackReferenceHz = 261.63;

// The sample-and-hold rate is snapped to a whole multiple of the voice's
// lowest pitch, so the aliasing it creates folds onto that note's harmonics
// instead of fixed, note-independent frequencies that clash inside chords.
export function getKeytrackedHoldRate(sampleRate, reduction, referenceHz) {
  const holdHz = sampleRate * (1 - reduction * 0.92);
  const multiple = Math.max(1, Math.round(holdHz / referenceHz));
  return clamp((multiple * referenceHz) / sampleRate, 0.0005, 1);
}

// Above ~20 Hz ring mod is heard as pitch, so the rate is treated as its value
// at middle C and scales with the note, snapped to a half-integer multiple of
// the note so its sidebands land on harmonics instead of off-key tones.
// Below that it stays a fixed tremolo.
export function getKeytrackedRingRate(ringModRate, referenceHz) {
  if (ringModRate < 20) return ringModRate;
  const ratio = Math.max(0.5, Math.round((ringModRate / keytrackReferenceHz) * 2) / 2);
  return ratio * referenceHz;
}

export function createBitcrusher(audioContext, bits = 12, reduction = 1, referenceHz = keytrackReferenceHz) {
  const safeReduction = clamp(reduction, 0, 1);

  // Until the worklet module has loaded (only the first notes after the audio
  // context starts), crushing is bypassed rather than blocking the note.
  if (safeReduction <= 0.001 || !isWorkletReady(audioContext)) {
    return audioContext.createGain();
  }

  return new AudioWorkletNode(audioContext, "fourier-bitcrusher", {
    processorOptions: {
      bits: clamp(bits, 2, 16),
      holdRate: getKeytrackedHoldRate(audioContext.sampleRate, safeReduction, referenceHz),
    },
  });
}

export function createNoiseBuffer(audioContext, durationSeconds) {
  const length = Math.floor(audioContext.sampleRate * durationSeconds);
  const buffer = audioContext.createBuffer(1, length, audioContext.sampleRate);
  const data = buffer.getChannelData(0);

  for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;

  return buffer;
}

export function getSharedNoiseBuffer(audioContext, durationSeconds) {
  const safeDuration = Math.max(0.05, durationSeconds);
  const key = safeDuration.toFixed(2);
  let buffers = sharedNoiseBuffers.get(audioContext);

  if (!buffers) {
    buffers = new Map();
    sharedNoiseBuffers.set(audioContext, buffers);
  }

  if (!buffers.has(key)) {
    buffers.set(key, createNoiseBuffer(audioContext, safeDuration));
  }

  return buffers.get(key);
}

export function createReverbImpulse(audioContext, decaySeconds = 1.6) {
  const safeDecay = clamp(decaySeconds, 0.2, 6);
  const length = Math.floor(audioContext.sampleRate * safeDecay);
  const impulse = audioContext.createBuffer(2, length, audioContext.sampleRate);

  for (let channel = 0; channel < impulse.numberOfChannels; channel++) {
    const data = impulse.getChannelData(channel);

    for (let i = 0; i < length; i++) {
      const t = i / length;
      const envelope = Math.pow(1 - t, 2.6);
      data[i] = (Math.random() * 2 - 1) * envelope;
    }
  }

  return impulse;
}

export function getSharedReverbImpulse(audioContext, decaySeconds = 1.6) {
  const safeDecay = clamp(decaySeconds, 0.2, 6);
  const key = (Math.round(safeDecay * 10) / 10).toFixed(1);
  let impulses = sharedReverbImpulses.get(audioContext);

  if (!impulses) {
    impulses = new Map();
    sharedReverbImpulses.set(audioContext, impulses);
  }

  if (!impulses.has(key)) {
    // Keep the few most recent impulses; sweeping the decay would otherwise
    // keep one multi-second stereo buffer per 0.1 s step.
    if (impulses.size >= 6) impulses.delete(impulses.keys().next().value);
    impulses.set(key, createReverbImpulse(audioContext, Number(key)));
  }

  return impulses.get(key);
}

export const voiceOutputGain = 0.5;
const masterTrimGain = 0.6;

export function createSoftClipCurve() {
  const samples = 4096;
  const curve = new Float32Array(samples);
  const knee = 0.8;

  for (let i = 0; i < samples; i++) {
    const x = ((i * 2) / (samples - 1) - 1) * 2;
    const magnitude = Math.abs(x);
    const shaped = magnitude <= knee ? magnitude : knee + (1 - knee) * Math.tanh((magnitude - knee) / (1 - knee));
    curve[i] = Math.sign(x) * shaped * 0.98;
  }

  return curve;
}

// Shared output stage: a fast peak limiter plus a soft clipper that is
// transparent below 0.8. It only engages when several voices sum hot, and its
// short release means one loud chord does not duck the next note.
function createCascade(audioContext, type, frequency) {
  const first = audioContext.createBiquadFilter();
  const second = audioContext.createBiquadFilter();
  [first, second].forEach((filter) => {
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = Math.SQRT1_2;
  });
  first.connect(second);
  return { input: first, output: second };
}

// OTT-style multiband compression: the mix is split at 120 Hz and 2.5 kHz,
// each band is squashed hard with heavy makeup (so quiet detail comes up and
// peaks come down), and the result is blended in parallel by `depth`.
function createOtt(audioContext) {
  const input = audioContext.createGain();
  const output = audioContext.createGain();
  const bands = [
    { filters: [["lowpass", 120]], gain: 1.1 },
    { filters: [["highpass", 120], ["lowpass", 2500]], gain: 1 },
    { filters: [["highpass", 2500]], gain: 1.25 },
  ];

  bands.forEach((band) => {
    let last = input;
    band.filters.forEach(([type, frequency]) => {
      const cascade = createCascade(audioContext, type, frequency);
      last.connect(cascade.input);
      last = cascade.output;
    });

    const compressor = audioContext.createDynamicsCompressor();
    compressor.threshold.value = -36;
    compressor.knee.value = 6;
    compressor.ratio.value = 8;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.09;
    const bandGain = audioContext.createGain();
    bandGain.gain.value = band.gain;
    last.connect(compressor);
    compressor.connect(bandGain);
    bandGain.connect(output);
  });

  return { input, output };
}

// Shared output stage: optional OTT, then a fast peak limiter plus a soft
// clipper that is transparent below 0.8. The limiter only engages when
// several voices sum hot, and its short release means one loud chord does not
// duck the next note.
export function createMasterBus(audioContext, destination, { ottEnabled = false, ottDepth = 0.5 } = {}) {
  const input = audioContext.createGain();
  const dry = audioContext.createGain();
  const wet = audioContext.createGain();
  const ott = createOtt(audioContext);
  const limiter = audioContext.createDynamicsCompressor();
  const makeup = audioContext.createGain();
  const softClip = audioContext.createWaveShaper();
  const now = audioContext.currentTime;

  limiter.threshold.setValueAtTime(-3, now);
  limiter.knee.setValueAtTime(0, now);
  limiter.ratio.setValueAtTime(20, now);
  limiter.attack.setValueAtTime(0.001, now);
  limiter.release.setValueAtTime(0.05, now);

  // DynamicsCompressor applies its own automatic makeup gain, so trim here.
  makeup.gain.setValueAtTime(masterTrimGain, now);
  softClip.curve = createSoftClipCurve();
  softClip.oversample = "2x";

  input.connect(dry);
  input.connect(ott.input);
  ott.output.connect(wet);
  dry.connect(limiter);
  wet.connect(limiter);
  limiter.connect(makeup);
  makeup.connect(softClip);
  softClip.connect(destination);

  function setOtt(enabled, depth) {
    const mix = enabled ? clamp(depth, 0, 1) : 0;
    const t = audioContext.currentTime;
    dry.gain.setTargetAtTime(1 - mix * 0.6, t, 0.02);
    wet.gain.setTargetAtTime(mix, t, 0.02);
  }

  setOtt(ottEnabled, ottDepth);
  dry.gain.value = 1 - (ottEnabled ? clamp(ottDepth, 0, 1) : 0) * 0.6;
  wet.gain.value = ottEnabled ? clamp(ottDepth, 0, 1) : 0;

  return { input, makeup, setOtt };
}

// Each voice levels itself, so patches stay consistent in loudness without
// voices affecting each other. Gentler than a hard leveler so note tails and
// noise layers are not pumped back up as the note decays.
export function createOutputLeveler(audioContext, now, destination, outputGain = voiceOutputGain, { compressor: useCompressor = true } = {}) {
  const voiceGain = audioContext.createGain();
  if (!useCompressor) {
    // Callers that balance levels themselves (song tracks) skip the
    // per-voice compressor, the costliest node in a voice.
    voiceGain.gain.setValueAtTime(outputGain, now);
    voiceGain.connect(destination);
    return { input: voiceGain, output: voiceGain, nodes: [voiceGain] };
  }

  const compressor = audioContext.createDynamicsCompressor();

  compressor.threshold.setValueAtTime(-24, now);
  compressor.knee.setValueAtTime(10, now);
  compressor.ratio.setValueAtTime(4, now);
  compressor.attack.setValueAtTime(0.003, now);
  compressor.release.setValueAtTime(0.15, now);
  voiceGain.gain.setValueAtTime(outputGain, now);

  compressor.connect(voiceGain);
  voiceGain.connect(destination);

  return { input: compressor, output: voiceGain, nodes: [compressor, voiceGain] };
}

// Loudness calibration: each patch is rendered offline at a few pitches across
// the playable range, and every voice gets a gain that pulls its level toward
// a shared target. Only part of the difference is corrected so patches keep
// some of their natural loudness character.
export const calibrationMidiNotes = [24, 48, 72, 96];
const calibrationTargetDb = -10;
const calibrationStrength = 0.8;
const calibrationMaxDb = 12;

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

// Magnitude of the voice filter at a frequency. Web Audio's lowpass/highpass
// Q is in dB; bandpass Q is linear.
export function getFilterMagnitude(filterType, cutoff, q, frequency) {
  const linearQ = filterType === "bandpass" ? Math.max(0.1, q) : Math.max(0.1, 10 ** (q / 20));
  const x = frequency / cutoff;
  const denominator = Math.sqrt((1 - x * x) ** 2 + (x / linearQ) ** 2);
  if (filterType === "highpass") return (x * x) / denominator;
  if (filterType === "bandpass") return x / linearQ / denominator;
  return 1 / denominator;
}

// Gain applied before the filter so the signal reaches the drive and crush
// stages at a healthy level. It estimates what the filter will actually pass
// at this note (each oscillator's first harmonics, plus noise across the
// band), so narrow bandpass/highpass settings far from the note don't starve
// the later stages; quiet input there would otherwise come out as silence.
export function getPatchInputGain({
  enabledOscillators,
  effectiveNoiseLevel,
  type,
  baseFrequency,
  magnitudeAt,
  sustainLevel,
  driveAmount,
  modalLevel = 0,
}) {
  const nyquist = 22050;
  let filteredPower = 0;

  enabledOscillators.forEach((osc) => {
    const oscFrequency = baseFrequency * 2 ** osc.octave;
    const harmonicType = osc.type === "draw" ? "saw" : osc.type;
    for (let n = 1; n <= 24 && n * oscFrequency < nyquist; n++) {
      const amplitude = osc.gain * getHarmonicAmplitude(harmonicType, n) * magnitudeAt(n * oscFrequency);
      filteredPower += (amplitude * amplitude) / 2;
    }
  });

  if (effectiveNoiseLevel > 0) {
    // White noise: average the filter's power response over linear frequency.
    let passed = 0;
    for (let k = 1; k <= 64; k++) passed += magnitudeAt((k / 64) * 20000) ** 2;
    const noiseScale = noiseRequiredTypes.includes(type) ? 2.6 : 1;
    filteredPower += (effectiveNoiseLevel * effectiveNoiseLevel * noiseScale * passed) / 64 / 3;
  }

  if (modalLevel > 0) {
    // A struck object averages roughly a third of its peak over the note.
    const modalAmplitude = modalLevel * 0.35 * magnitudeAt(baseFrequency);
    filteredPower += (modalAmplitude * modalAmplitude) / 2;
  }

  const estimatedLevel = Math.sqrt(filteredPower);
  const envelopeCompensation = noiseRequiredTypes.includes(type)
    ? 1.25
    : clamp(0.72 / Math.max(sustainLevel, 0.18), 0.85, 2.4);
  const driveCompensation = clamp(1 - driveAmount * 0.38, 0.68, 1);
  const targetLevel = noiseRequiredTypes.includes(type) ? 0.42 : 0.45;

  return clamp((targetLevel / Math.max(estimatedLevel, 0.004)) * envelopeCompensation * driveCompensation, 0.3, 60);
}

export function configureNoiseToneFilter(filter, type, cutoff, now) {
  if (type === "kick" || type === "tom" || type === "bass") {
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(clamp(cutoff * 0.85, 180, 2600), now);
    filter.Q.setValueAtTime(0.7, now);
    return;
  }

  if (noiseRequiredTypes.includes(type)) {
    filter.type = type === "snare" || type === "clap" ? "bandpass" : "highpass";
    filter.frequency.setValueAtTime(
      type === "snare" ? 3300 : type === "clap" ? 5200 : 6200,
      now
    );
    filter.Q.setValueAtTime(type === "hat" || type === "cymbal" ? 0.9 : 1.8, now);
    return;
  }

  filter.type = "bandpass";
  filter.frequency.setValueAtTime(clamp(cutoff * 0.75, 650, 5200), now);
  filter.Q.setValueAtTime(0.8, now);
}

export function addCrispPercussionTransient({
  audioContext,
  now,
  type,
  destination,
  sources,
  nodes,
}) {
  if (type !== "snare" && type !== "clap") return;

  const transientSource = audioContext.createBufferSource();
  const transientGain = audioContext.createGain();
  const transientHighpass = audioContext.createBiquadFilter();
  const transientPeak = audioContext.createBiquadFilter();
  const transientDuration = type === "clap" ? 0.16 : 0.11;

  transientSource.buffer = getSharedNoiseBuffer(audioContext, transientDuration);

  transientHighpass.type = "highpass";
  transientHighpass.frequency.setValueAtTime(type === "clap" ? 4200 : 3000, now);
  transientHighpass.Q.setValueAtTime(0.75, now);

  transientPeak.type = "peaking";
  transientPeak.frequency.setValueAtTime(type === "clap" ? 6500 : 5200, now);
  transientPeak.Q.setValueAtTime(type === "clap" ? 1.7 : 1.35, now);
  transientPeak.gain.setValueAtTime(type === "clap" ? 7 : 5, now);

  transientGain.gain.setValueAtTime(0.0001, now);

  if (type === "clap") {
    transientGain.gain.linearRampToValueAtTime(0.28, now + 0.001);
    transientGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.011);
    transientGain.gain.setValueAtTime(0.2, now + 0.016);
    transientGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.027);
    transientGain.gain.setValueAtTime(0.16, now + 0.034);
    transientGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.078);
  } else {
    transientGain.gain.linearRampToValueAtTime(0.32, now + 0.001);
    transientGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.042);
  }

  transientSource.connect(transientGain);
  transientGain.connect(transientHighpass);
  transientHighpass.connect(transientPeak);
  transientPeak.connect(destination);
  transientSource.start(now);
  transientSource.stop(now + transientDuration);

  sources?.push(transientSource);
  nodes?.push(transientGain, transientHighpass, transientPeak);
}

export function scheduleOscillatorFrequency(frequencyParam, frequency, type, now) {
  const pitchDrop = drumPitchDrop[type];

  if (!pitchDrop) {
    frequencyParam.setValueAtTime(frequency, now);
    return;
  }

  frequencyParam.setValueAtTime(frequency * pitchDrop.start, now);
  frequencyParam.exponentialRampToValueAtTime(
    Math.max(frequency * pitchDrop.end, 20),
    now + pitchDrop.time
  );
}

// Vowel formants (F1, F2, F3 in Hz) for the formant filter; the vowel
// control morphs between neighbors.
const vowelFormants = [
  [800, 1150, 2900], // A
  [400, 1600, 2700], // E
  [350, 2300, 3000], // I
  [450, 800, 2830], // O
  [325, 700, 2530], // U
];
const formantLevels = [1, 0.7, 0.45];

export function getVowelFormants(vowel) {
  const position = clamp(vowel, 0, vowelFormants.length - 1);
  const lower = Math.floor(position);
  const upper = Math.min(vowelFormants.length - 1, lower + 1);
  const t = position - lower;
  return vowelFormants[lower].map((frequency, i) => frequency + (vowelFormants[upper][i] - frequency) * t);
}

function getFormantQ(resonance) {
  return 4 + resonance * 1.4;
}

// Comb filters follow the played note fully so their ringing stays in tune.
function getCombFrequency(cutoff, baseFrequency) {
  return clamp(cutoff * (baseFrequency / keytrackReferenceHz), 30, 6000);
}

function getCombFeedback(resonance) {
  return clamp(resonance / 19, 0, 0.95);
}

// Magnitude of any filter stage at a frequency (for the input-gain estimate).
export function getStageMagnitude({ type, cutoff, resonance, vowel }, frequency) {
  if (type === "formant") {
    const q = getFormantQ(resonance);
    return getVowelFormants(vowel).reduce((sum, formant, i) => sum + formantLevels[i] * getFilterMagnitude("bandpass", formant, q, frequency), 0);
  }
  if (type === "comb") {
    // Comb peaks average out to roughly unity across a spectrum of harmonics.
    return 1;
  }
  return getFilterMagnitude(type, cutoff, resonance, frequency);
}

// One filter stage. `frequencyParams` take the envelope and LFO in Hz;
// `detuneParams` take key tracking and shaper modulation in cents.
function createFilterStage(audioContext, { type, cutoff, resonance, vowel, baseFrequency, keytrackCents, now }) {
  if (type === "formant") {
    const input = audioContext.createGain();
    const output = audioContext.createGain();
    output.gain.setValueAtTime(2.2, now);
    const bands = getVowelFormants(vowel).map((formant, i) => {
      const band = audioContext.createBiquadFilter();
      const level = audioContext.createGain();
      band.type = "bandpass";
      band.frequency.setValueAtTime(formant, now);
      band.Q.setValueAtTime(getFormantQ(resonance), now);
      // Formants only follow the note a little, so the vowel stays readable.
      band.detune.setValueAtTime(keytrackCents * 0.3, now);
      level.gain.setValueAtTime(formantLevels[i], now);
      input.connect(band);
      band.connect(level);
      level.connect(output);
      return { band, level };
    });
    return {
      input,
      output,
      frequencyParams: [],
      detuneParams: bands.map(({ band }) => band.detune),
      keytrackParams: bands.map(({ band }) => ({ param: band.detune, scale: 0.3 })),
      nodes: [input, output, ...bands.flatMap(({ band, level }) => [band, level])],
    };
  }

  if (type === "comb") {
    const input = audioContext.createGain();
    const output = audioContext.createGain();
    const delay = audioContext.createDelay(0.1);
    const feedback = audioContext.createGain();
    delay.delayTime.setValueAtTime(1 / getCombFrequency(cutoff, baseFrequency), now);
    feedback.gain.setValueAtTime(getCombFeedback(resonance), now);
    output.gain.setValueAtTime(0.6, now);
    input.connect(output);
    input.connect(delay);
    delay.connect(feedback);
    feedback.connect(delay);
    delay.connect(output);
    return { input, output, frequencyParams: [], detuneParams: [], keytrackParams: [], combDelay: delay, nodes: [input, output, delay, feedback] };
  }

  const filter = audioContext.createBiquadFilter();
  filter.type = type;
  filter.frequency.setValueAtTime(clamp(cutoff, 20, 18000), now);
  filter.Q.setValueAtTime(resonance, now);
  // 50% key tracking: the cutoff (and its resonant peak) moves half as far as the note.
  filter.detune.setValueAtTime(keytrackCents, now);
  return {
    input: filter,
    output: filter,
    frequencyParams: [filter.frequency],
    detuneParams: [filter.detune],
    keytrackParams: [{ param: filter.detune, scale: 1 }],
    nodes: [filter],
  };
}

// Builds a voice's modulation: one signal per source that some route uses
// (modulators, the filter envelope, velocity, live controllers...), then one
// gain per route scaling that signal onto its target. Live controllers come in
// through a per-voice gain so a released voice can be unhooked from them.
// `targets` maps target ids to the AudioParams they move.
function buildModulation(audioContext, { modulators, routes }, { now, tempo, tempoEpoch, velocity, baseFrequency, filterCutoff, filterEnvelope, controllers, targets }) {
  const sources = [];
  const nodes = [];
  const controllerLinks = [];
  const ampNodes = [];
  const driveNodes = [];
  const sourceNodes = {};
  const envelopes = [];

  function constant(value) {
    const node = audioContext.createConstantSource();
    node.offset.setValueAtTime(value, now);
    node.start(now);
    sources.push(node);
    return node;
  }

  // ADSR on a constant source, mapped to the modulator's polarity.
  function adsr({ attack, decay, sustain, release }, map) {
    const node = constant(map(0));
    const attackEnd = now + Math.max(attack, 0.002);
    node.offset.linearRampToValueAtTime(map(1), attackEnd);
    node.offset.linearRampToValueAtTime(map(sustain), attackEnd + Math.max(decay, 0.001));
    envelopes.push({ param: node.offset, rest: map(0), release });
    return node;
  }

  function createModulatorNode(modulator) {
    const map = modulator.polarity === "bipolar" ? (y) => y * 2 - 1 : (y) => y;

    if (modulator.kind === "lfo") {
      // One cycle in a looping buffer, started at the tempo clock's phase so
      // every note's LFO moves together.
      const rate = getLfoRate(modulator, tempo);
      const values = sampleLfo(modulator, 1024).map(map);
      const buffer = audioContext.createBuffer(1, values.length, audioContext.sampleRate);
      buffer.copyToChannel(values, 0);
      const node = audioContext.createBufferSource();
      node.buffer = buffer;
      node.loop = true;
      node.playbackRate.setValueAtTime((rate * values.length) / audioContext.sampleRate, now);
      node.start(now, getSyncedPhase(now - (tempoEpoch || 0), rate) * buffer.duration);
      sources.push(node);
      return node;
    }

    if (modulator.style === "curve") {
      // Drawn one-shot: plays once over its length, then holds its last value.
      const values = sampleShape(modulator.shape, 256, { inclusive: true }).map(map);
      const node = constant(1);
      const curve = audioContext.createGain();
      curve.gain.setValueCurveAtTime(values, now, getCurveLength(modulator, tempo));
      node.connect(curve);
      nodes.push(curve);
      return curve;
    }

    return adsr(modulator, map);
  }

  function getSource(id) {
    if (sourceNodes[id]) return sourceNodes[id];
    const modulator = modulators.find((item) => item.id === id);
    let node;

    if (modulator) node = createModulatorNode(modulator);
    else if (id === "filterEnv") node = adsr({ ...filterEnvelope }, (y) => y);
    else if (id === "velocity") node = constant(clamp(velocity, 0, 1));
    else if (id === "keytrack") node = constant(clamp(Math.log2(baseFrequency / keytrackReferenceHz) / 4, -1, 1));
    else if (id === "random") node = constant(Math.random() * 2 - 1);
    else if (controllers?.[id]) {
      node = audioContext.createGain();
      controllers[id].connect(node);
      controllerLinks.push([controllers[id], node]);
      nodes.push(node);
    } else {
      // No live controller (offline renders): it rests at zero.
      node = constant(0);
    }

    sourceNodes[id] = node;
    return node;
  }

  // Multiplies the voice by base + scale x source.
  function gainStage(list, sourceId, base, scale) {
    const stage = audioContext.createGain();
    const depth = audioContext.createGain();
    stage.gain.setValueAtTime(base, now);
    depth.gain.setValueAtTime(scale, now);
    getSource(sourceId).connect(depth);
    depth.connect(stage.gain);
    list.push(stage);
    nodes.push(stage, depth);
  }

  routes.forEach(({ source: sourceId, target, amount }) => {
    const source = getSourceInfo(sourceId, modulators);
    if (!source || Math.abs(amount) < 1e-4) return;

    if (target === "amp") {
      // Volume turns the note down where the source is low (or high, for a
      // negative amount): full amount silences it at that end. Bipolar
      // sources are read as 0..1 first.
      const strength = Math.min(1, Math.abs(amount) / 100);
      const half = source.bipolar ? strength / 2 : 0;
      const scale = (source.bipolar ? strength / 2 : strength) * Math.sign(amount);
      gainStage(ampNodes, sourceId, amount >= 0 ? 1 - strength + half : 1 - half, scale);
      return;
    }

    if (target === "drive") {
      // Boosts (or cuts) the level going into the distortion by up to `amount` dB.
      const k = 10 ** (amount / 20) - 1;
      gainStage(driveNodes, sourceId, source.bipolar ? 1 + k / 2 : 1, source.bipolar ? k / 2 : k);
      return;
    }

    let params = targets[target] || [];
    let perUnit = { pitch: 100, filter: 1200, filter2: 1200, filterHz: 1, pan: 0.01, morph: 0.01 }[target];
    if (params.length === 0 && (target === "filter" || target === "filterHz")) {
      // Formant and comb filters have no cutoff in Hz. Filter 1 (Hz) moves
      // them by the equivalent cents at the cutoff setting.
      const centsPerUnit = target === "filter" ? 1200 : clamp(1200 * Math.log2(1 + Math.abs(amount) / Math.max(filterCutoff, 100)), 0, 2400) / Math.abs(amount);
      if (targets.filter.length > 0) {
        params = targets.filter;
        perUnit = centsPerUnit;
      } else if (targets.comb) {
        // A comb is tuned by its delay: higher means shorter. Linear around
        // the current delay, so large moves are approximate.
        params = [targets.comb.param];
        perUnit = ((-targets.comb.delay * Math.LN2) / 1200) * centsPerUnit;
      }
    }
    if (params.length === 0) return;
    const depth = audioContext.createGain();
    depth.gain.setValueAtTime(amount * perUnit, now);
    getSource(sourceId).connect(depth);
    params.forEach((param) => depth.connect(param));
    nodes.push(depth);
  });

  // Note release: ADSR envelopes fall back to rest; drawn ones keep holding.
  function release(time, filterRelease) {
    envelopes.forEach(({ param, rest, release: releaseSeconds }) => {
      if (typeof param.cancelAndHoldAtTime === "function") param.cancelAndHoldAtTime(time);
      else param.cancelScheduledValues(time);
      param.setTargetAtTime(rest, time, Math.max(releaseSeconds ?? filterRelease, 0.01) / 4);
    });
  }

  return { sources, nodes, controllerLinks, ampNodes, driveNodes, release };
}

// The chorus, delay and reverb settings a sound uses, with tempo sync and
// on/off switches already applied (for createEffectsBus).
export function getEffectsSettings(sound) {
  const tempo = sound.tempo || 120;
  return {
    chorusMix: sound.chorusEnabled ? sound.chorusMix : 0,
    chorusRate: sound.chorusSync ? 1 / divisionSeconds(sound.chorusDivision, tempo) : sound.chorusRate,
    chorusDepthMs: sound.chorusDepthMs,
    delayMix: sound.delayEnabled ? sound.delayMix : 0,
    delayTime: getDelaySeconds({ ...sound, tempo }),
    delayFeedback: sound.delayFeedback,
    reverbMix: sound.reverbEnabled ? sound.reverbMix : 0,
    reverbDecay: sound.reverbDecay,
  };
}

// One chorus -> delay -> reverb chain shared by every note, in the same order
// and with the same dry/wet mixing as the per-note effects. Notes feed
// `input`; tails keep ringing here after a note is cleaned up. `update`
// moves the settings smoothly while notes and tails are playing.
//
// `leveler` replaces the per-note leveling compressor, which used to sit
// after each note's effects (and, with its automatic makeup gain, lifted the
// tails). It has the same settings, a threshold 6 dB lower because notes now
// arrive after their 0.5 output gain, and makeup trimmed to match: single
// notes measure within about 0.5 dB of the per-note version, tails included.
export const effectsLevelerTrim = 0.73;
export function createEffectsBus(audioContext, destination, settings, { leveler = true } = {}) {
  const gain = (value) => {
    const node = audioContext.createGain();
    node.gain.value = value;
    return node;
  };
  const input = gain(1);

  function wetDry(from) {
    const dry = gain(1);
    const wet = gain(0);
    const out = gain(1);
    from.connect(dry);
    dry.connect(out);
    wet.connect(out);
    return { dry, wet, out };
  }

  const chorus = wetDry(input);
  const chorusDelay = audioContext.createDelay(0.05);
  const chorusLfo = audioContext.createOscillator();
  const chorusDepth = gain(0);
  chorusDelay.delayTime.value = 0.018;
  chorusLfo.connect(chorusDepth);
  chorusDepth.connect(chorusDelay.delayTime);
  chorusLfo.start();
  input.connect(chorusDelay);
  chorusDelay.connect(chorus.wet);

  const delay = wetDry(chorus.out);
  const delayNode = audioContext.createDelay(4);
  const feedback = gain(0);
  chorus.out.connect(delayNode);
  delayNode.connect(feedback);
  feedback.connect(delayNode);
  delayNode.connect(delay.wet);

  // The convolver is the costly part, so it is only fed while the reverb is
  // on. A decay change swaps in a new convolver and lets the old tail finish.
  const reverb = wetDry(delay.out);
  let convolver = null;
  let impulseKey = null;
  if (leveler) {
    const compressor = audioContext.createDynamicsCompressor();
    compressor.threshold.value = -30;
    compressor.knee.value = 10;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.003;
    compressor.release.value = 0.15;
    const trim = gain(effectsLevelerTrim);
    reverb.out.connect(compressor);
    compressor.connect(trim);
    trim.connect(destination);
  } else {
    reverb.out.connect(destination);
  }

  function setReverb(mix, decay) {
    const key = (Math.round(clamp(decay, 0.2, 6) * 10) / 10).toFixed(1);
    if (mix <= 0.001) {
      if (convolver) {
        const old = convolver;
        delay.out.disconnect(old);
        setTimeout(() => old.disconnect(), (Number(impulseKey) + 0.5) * 1000);
        convolver = null;
      }
      return;
    }
    if (convolver && key === impulseKey) return;
    if (convolver) {
      const old = convolver;
      const oldDecay = Number(impulseKey);
      delay.out.disconnect(old);
      setTimeout(() => old.disconnect(), (oldDecay + 0.5) * 1000);
    }
    convolver = audioContext.createConvolver();
    convolver.buffer = getSharedReverbImpulse(audioContext, Number(key));
    delay.out.connect(convolver);
    convolver.connect(reverb.wet);
    impulseKey = key;
  }

  function update(next, smoothing = 0.03) {
    const time = audioContext.currentTime;
    const set = (param, value) => (smoothing > 0 ? param.setTargetAtTime(value, time, smoothing) : param.setValueAtTime(value, time));
    set(chorus.dry.gain, 1 - next.chorusMix);
    set(chorus.wet.gain, next.chorusMix);
    set(chorusLfo.frequency, next.chorusRate);
    set(chorusDepth.gain, next.chorusDepthMs / 1000);
    set(delay.dry.gain, 1 - next.delayMix);
    set(delay.wet.gain, next.delayMix);
    set(delayNode.delayTime, clamp(next.delayTime, 0.001, 4));
    set(feedback.gain, next.delayMix > 0.001 ? next.delayFeedback : 0);
    set(reverb.dry.gain, 1 - next.reverbMix);
    set(reverb.wet.gain, next.reverbMix);
    setReverb(next.reverbMix, next.reverbDecay);
  }

  update(settings, 0);
  return { input, update };
}

// Delay time in seconds, from the Time setting or the tempo when synced.
export function getDelaySeconds({ delaySync, delayDivision, delayTime, tempo }) {
  return delaySync ? Math.min(4, divisionSeconds(delayDivision, tempo)) : delayTime;
}

const maxOscillatorSources = 40;

// Maps morph / 2 (-1..1) to the morph clamped to 0..1.
let morphClampCurve = null;
function getMorphClampCurve() {
  if (!morphClampCurve) {
    morphClampCurve = new Float32Array(1025);
    for (let i = 0; i < morphClampCurve.length; i++) morphClampCurve[i] = clamp(((i / 1024) * 2 - 1) * 2, 0, 1);
  }
  return morphClampCurve;
}

// Builds one voice's full audio graph. Shared by live notes, sample export
// and loudness calibration so they always sound identical. `glideFrom`
// starts every oscillator at another note's pitch and slides into this one.
// `velocity` (0..1) and `controllers` (shared mod wheel, aftertouch and pitch
// bend nodes from live MIDI) only matter to the mod matrix and pitch bend.
export function buildVoice(audioContext, sound, { baseFrequency, now, destination, outputGain, glideFrom = null, glideTime = 0, reverbSend = null, perVoiceCompressor = true, light = false, velocity = 1, controllers = null, sharedEffects = false }) {
  const {
    attack,
    bitcrushAmount,
    bitcrushBits,
    bitcrushEnabled,
    chorusDepthMs,
    chorusEnabled,
    chorusMix,
    chorusRate,
    chorusSync,
    chorusDivision,
    decay,
    delayEnabled,
    delayFeedback,
    delayMix,
    delayTime,
    delaySync,
    delayDivision,
    distortionType,
    drive,
    filter2Cutoff,
    filter2Enabled,
    filter2Resonance,
    filter2Routing,
    filter2Type,
    filterAttack,
    filterCutoff,
    filterDecay,
    filterDrive,
    filterEnvelopeAmount,
    filterRelease,
    filterResonance,
    filterSustain,
    filterType,
    filterVowel,
    modal,
    noiseEnabled,
    noiseLevel,
    oscillators,
    reverbDecay,
    reverbEnabled,
    reverbMix,
    ringModEnabled,
    ringModMix,
    ringModRate,
    sustain,
    synthSpace,
    synthType,
    tempo,
    tempoEpoch,
    toneCutoff,
    toneResonance,
  } = sound;

  const sources = [];
  const lfos = [];
  const lfoGains = [];
  const nodes = [];

  const enabledOscillators = oscillators.filter((osc) => osc.enabled);
  const effectiveNoiseLevel = noiseEnabled ? noiseLevel : 0;
  const effectiveChorusMix = chorusEnabled ? chorusMix : 0;
  const effectiveDelayMix = delayEnabled ? delayMix : 0;
  const effectiveBitcrushAmount = bitcrushEnabled ? bitcrushAmount : 0;
  const effectiveRingModMix = ringModEnabled ? ringModMix : 0;
  const effectiveReverbMix = reverbEnabled ? reverbMix : 0;
  const effectiveDelayTime = getDelaySeconds({ delaySync, delayDivision, delayTime, tempo });
  const effectiveChorusRate = chorusSync ? 1 / divisionSeconds(chorusDivision, tempo) : chorusRate;
  const envelopeAttack = Math.max(attack, 0.006);
  const keytrackCents = 600 * Math.log2(baseFrequency / keytrackReferenceHz);

  // --- Filter stages (and the input-gain estimate that depends on them).
  const stage1Settings = { type: filterType, cutoff: filterCutoff, resonance: filterResonance, vowel: filterVowel ?? 0, baseFrequency };
  const stage2Settings = { type: filter2Type, cutoff: filter2Cutoff, resonance: filter2Resonance, vowel: 0, baseFrequency };
  const settledCutoff = clamp(filterCutoff + filterEnvelopeAmount * filterSustain, 20, 18000) * 2 ** (0.5 * Math.log2(baseFrequency / keytrackReferenceHz));
  const keytracked2 = filter2Cutoff * 2 ** (0.5 * Math.log2(baseFrequency / keytrackReferenceHz));
  const magnitudeAt = (frequency) => {
    const first = getStageMagnitude({ ...stage1Settings, cutoff: settledCutoff }, frequency);
    if (!filter2Enabled) return first;
    const second = getStageMagnitude({ ...stage2Settings, cutoff: keytracked2 }, frequency);
    return filter2Routing === "parallel" ? (first + second) * 0.7 : first * second;
  };
  const patchInputGain = getPatchInputGain({
    enabledOscillators,
    effectiveNoiseLevel,
    type: synthType,
    baseFrequency,
    magnitudeAt,
    sustainLevel: sustain,
    driveAmount: drive,
    modalLevel: modal?.enabled ? modal.level : 0,
  });

  const ampGain = audioContext.createGain();
  const patchGain = audioContext.createGain();
  const filterStage1 = createFilterStage(audioContext, { ...stage1Settings, keytrackCents, now });
  const filterStage2 = filter2Enabled ? createFilterStage(audioContext, { ...stage2Settings, keytrackCents, now }) : null;
  const filterOut = audioContext.createGain();
  const lowestOctave = enabledOscillators.length > 0 ? Math.min(...enabledOscillators.map((osc) => osc.octave)) : 0;
  const keytrackHz = baseFrequency * 2 ** lowestOctave;
  // With shared effects, leveling happens once on the effects bus instead.
  const outputLeveler = createOutputLeveler(audioContext, now, destination, outputGain, { compressor: perVoiceCompressor && !sharedEffects });

  nodes.push(ampGain, patchGain, ...filterStage1.nodes, ...(filterStage2?.nodes ?? []), filterOut, ...outputLeveler.nodes);

  // Filter envelope (its own ADSR) on the stages that have a cutoff in Hz.
  const baseCutoff = clamp(filterCutoff, 20, 18000);
  const peakCutoff = clamp(filterCutoff + filterEnvelopeAmount, 20, 18000);
  const sustainCutoff = clamp(filterCutoff + filterEnvelopeAmount * filterSustain, 20, 18000);
  const filterEnvAttack = Math.max(filterAttack, 0.002);
  filterStage1.frequencyParams.forEach((param) => {
    param.cancelScheduledValues(now);
    param.setValueAtTime(baseCutoff, now);
    param.linearRampToValueAtTime(peakCutoff, now + filterEnvAttack);
    param.linearRampToValueAtTime(sustainCutoff, now + filterEnvAttack + Math.max(filterDecay, 0.001));
  });

  ampGain.gain.cancelScheduledValues(now);
  ampGain.gain.setValueAtTime(0, now);
  ampGain.gain.linearRampToValueAtTime(1, now + envelopeAttack);
  ampGain.gain.linearRampToValueAtTime(sustain, now + envelopeAttack + decay);
  patchGain.gain.setValueAtTime(patchInputGain, now);

  // --- Oscillators: unison copies, optional morph partner, FM or hard sync.
  // Pitch targets scale with the played note (for glide); detune targets take
  // vibrato and pitch shapers.
  const pitchTargets = [];
  const detuneTargets = [];
  const morphBuses = [];
  // Song-mode sounds and older patches still describe modulation the old way.
  const modulation = sound.modulation ?? migrateLegacyModulation(sound);
  const morphShaperActive = modulation.routes.some((route) => route.target === "morph" && Math.abs(route.amount) > 1e-4);
  const gliding = glideFrom !== null && glideTime > 0;

  function schedulePitch(param, frequency) {
    if (gliding) {
      param.setValueAtTime(Math.max(1, glideFrom * (frequency / baseFrequency)), now);
      param.exponentialRampToValueAtTime(Math.max(1, frequency), now + glideTime);
    } else {
      scheduleOscillatorFrequency(param, frequency, synthType, now);
    }
  }

  function createSource(oscSpec, waveType, drawnWave, frequency) {
    if (oscSpec.mod === "sync" && isWorkletReady(audioContext)) {
      const node = new AudioWorkletNode(audioContext, "fourier-sync-osc", {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [1],
        processorOptions: { wave: waveType === "draw" ? "saw" : waveType, startTime: now },
      });
      node.parameters.get("ratio").setValueAtTime(clamp(oscSpec.modAmount ?? 2, 1, 16), now);
      schedulePitch(node.parameters.get("frequency"), frequency);
      // Worklet sources have no start/stop of their own: the start time is
      // passed in at creation, and stop sends the time to go silent and end.
      node.start = () => {};
      node.stop = (when) => node.port.postMessage({ stop: when });
      return { node, frequency: node.parameters.get("frequency"), detune: node.parameters.get("detune") };
    }

    const oscillator = audioContext.createOscillator();
    oscillator.setPeriodicWave(createPhaseShiftedPeriodicWave(audioContext, waveType, oscSpec.phase, drawnWave));
    schedulePitch(oscillator.frequency, frequency);
    return { node: oscillator, frequency: oscillator.frequency, detune: oscillator.detune };
  }

  // Keep the total number of oscillator sources per voice bounded.
  const requestedSources = enabledOscillators.reduce((sum, osc) => {
    const copies = clamp(Math.round(osc.unison || 1), 1, 7);
    const layers = (osc.morph || 0) > 0.001 || morphShaperActive ? 2 : 1;
    return sum + copies * layers * (osc.mod === "fm" ? 2 : 1);
  }, 0);
  const unisonScale = requestedSources > maxOscillatorSources ? maxOscillatorSources / requestedSources : 1;

  enabledOscillators.forEach((oscSpec, index) => {
    const copies = Math.max(1, Math.floor(clamp(Math.round(oscSpec.unison || 1), 1, 7) * unisonScale));
    const spread = oscSpec.unisonSpread ?? 20;
    const oscFrequency = getOscillatorFrequency(baseFrequency, oscSpec);
    const basePan = getOscillatorPan(synthSpace, index, enabledOscillators.length);
    const useMorph = (oscSpec.morph || 0) > 0.001 || morphShaperActive;
    const oscGain = audioContext.createGain();
    oscGain.gain.setValueAtTime(oscSpec.gain / Math.sqrt(copies), now);
    oscGain.connect(ampGain);
    nodes.push(oscGain);

    // Morph crossfade: A gets (1 - m), B gets m, where m = base morph plus any morph shaper.
    let morphInverter = null;
    let morphClamp = null;
    if (useMorph) {
      const morphSource = audioContext.createConstantSource();
      morphSource.offset.setValueAtTime(oscSpec.morph || 0, now);
      const morphBus = audioContext.createGain();
      morphInverter = audioContext.createGain();
      morphInverter.gain.setValueAtTime(-1, now);
      // Morph plus its modulation is clamped to 0..1 before it drives the
      // crossfade, so routes can't push a layer's gain negative.
      const morphHalf = audioContext.createGain();
      morphHalf.gain.setValueAtTime(0.5, now);
      morphClamp = audioContext.createWaveShaper();
      morphClamp.curve = getMorphClampCurve();
      morphSource.connect(morphBus);
      morphBus.connect(morphHalf);
      morphHalf.connect(morphClamp);
      morphClamp.connect(morphInverter);
      morphSource.start(now);
      sources.push(morphSource);
      morphBuses.push(morphBus);
      nodes.push(morphBus, morphHalf, morphClamp, morphInverter);
    }

    for (let copy = 0; copy < copies; copy++) {
      const position = copies === 1 ? 0 : copy / (copies - 1) - 0.5;
      const frequency = oscFrequency * 2 ** ((spread * position) / 1200);
      const panner = audioContext.createStereoPanner();
      panner.pan.setValueAtTime(clamp(copies === 1 ? basePan : basePan * 0.5 + position * 1.4, -1, 1), now);
      panner.connect(oscGain);
      nodes.push(panner);

      const layers = [[oscSpec.type, oscSpec.wave, false]];
      if (useMorph) layers.push([oscSpec.morphType || "square", oscSpec.morphWave, true]);

      layers.forEach(([waveType, drawnWave, isMorphTarget]) => {
        const source = createSource(oscSpec, waveType, drawnWave, frequency);
        let output = source.node;

        if (useMorph) {
          const crossfade = audioContext.createGain();
          crossfade.gain.setValueAtTime(isMorphTarget ? 0 : 1, now);
          (isMorphTarget ? morphClamp : morphInverter).connect(crossfade.gain);
          source.node.connect(crossfade);
          output = crossfade;
          nodes.push(crossfade);
        }

        output.connect(panner);
        pitchTargets.push({ param: source.frequency, ratio: frequency / baseFrequency });
        detuneTargets.push(source.detune);

        if (oscSpec.mod === "fm" && (oscSpec.modAmount ?? 0) > 0) {
          // 2-operator FM: a sine at frequency x ratio pushes this oscillator's
          // frequency by index x modulator frequency.
          const ratio = oscSpec.modRatio || 1;
          const modulator = audioContext.createOscillator();
          const modGain = audioContext.createGain();
          modulator.type = "sine";
          schedulePitch(modulator.frequency, frequency * ratio);
          schedulePitch(modGain.gain, frequency * ratio * oscSpec.modAmount);
          modulator.connect(modGain);
          modGain.connect(source.frequency);
          modulator.start(now);
          sources.push(modulator);
          nodes.push(modGain);
          pitchTargets.push({ param: modulator.frequency, ratio: (frequency * ratio) / baseFrequency });
          pitchTargets.push({ param: modGain.gain, ratio: (frequency * ratio * oscSpec.modAmount) / baseFrequency });
          detuneTargets.push(modulator.detune);
        }

        source.node.start(now);
        sources.push(source.node);
      });
    }
  });

  // --- Struck object (modal synthesis): one resonator bank per voice. Harder
  // playing also means a harder mallet.
  if (modal?.enabled && modal.level > 0 && isWorkletReady(audioContext)) {
    const modes = getModalSpectrum(modal);
    const node = new AudioWorkletNode(audioContext, "fourier-modal", {
      numberOfInputs: 0,
      numberOfOutputs: 1,
      outputChannelCount: [1],
      processorOptions: {
        modes,
        malletSeconds: getMalletSeconds(modal.hardness * (0.6 + 0.4 * clamp(velocity, 0, 1))),
        startTime: now,
      },
    });
    const frequency = node.parameters.get("frequency");
    schedulePitch(frequency, baseFrequency);
    node.start = () => {};
    node.stop = (when) => node.port.postMessage({ stop: when });
    const modalGain = audioContext.createGain();
    modalGain.gain.setValueAtTime(modal.level, now);
    node.connect(modalGain);
    modalGain.connect(ampGain);
    sources.push(node);
    nodes.push(modalGain);
    pitchTargets.push({ param: frequency, ratio: 1 });
    detuneTargets.push(node.parameters.get("detune"));
  }

  if (effectiveNoiseLevel > 0) {
    const noiseSource = audioContext.createBufferSource();
    const noiseGain = audioContext.createGain();
    const noiseTone = audioContext.createBiquadFilter();

    noiseSource.buffer = getSharedNoiseBuffer(audioContext, 3);
    noiseSource.loop = true;
    noiseGain.gain.setValueAtTime(effectiveNoiseLevel, now);
    configureNoiseToneFilter(noiseTone, synthType, filterCutoff, now);

    noiseSource.connect(noiseGain);
    noiseGain.connect(noiseTone);
    noiseTone.connect(ampGain);
    noiseSource.start(now, Math.random() * 2.2);

    sources.push(noiseSource);
    nodes.push(noiseGain, noiseTone);
  }

  addCrispPercussionTransient({
    audioContext,
    now,
    type: synthType,
    destination: patchGain,
    sources,
    nodes,
  });

  const voicePanner = audioContext.createStereoPanner();
  const modulationNodes = buildModulation(audioContext, modulation, {
    now,
    tempo: tempo || 120,
    tempoEpoch,
    velocity,
    baseFrequency,
    filterCutoff,
    filterEnvelope: { attack: filterAttack, decay: filterDecay, sustain: filterSustain, release: filterRelease },
    controllers,
    targets: {
      pitch: detuneTargets,
      filter: filterStage1.detuneParams,
      filterHz: filterStage1.frequencyParams,
      comb: filterStage1.combDelay ? { param: filterStage1.combDelay.delayTime, delay: 1 / getCombFrequency(filterCutoff, baseFrequency) } : null,
      filter2: filterStage2?.detuneParams ?? [],
      pan: [voicePanner.pan],
      morph: morphBuses,
    },
  });
  sources.push(...modulationNodes.sources);
  nodes.push(...modulationNodes.nodes);
  const ampMods = modulationNodes.ampNodes;
  const driveMods = modulationNodes.driveNodes;
  const controllerLinks = [...modulationNodes.controllerLinks];

  // Live pitch bend (in cents) reaches every oscillator through one per-voice node.
  if (controllers?.pitchBend) {
    const bendIn = audioContext.createGain();
    controllers.pitchBend.connect(bendIn);
    detuneTargets.forEach((param) => bendIn.connect(param));
    controllerLinks.push([controllers.pitchBend, bendIn]);
    nodes.push(bendIn);
  }

  // --- Wiring: envelope -> (filter drive) -> filter stage(s) -> drive -> effects.
  connectChain([ampGain, ...ampMods, patchGain]);

  let filterInput = patchGain;
  if ((filterDrive || 0) > 0.001) {
    const filterDriveNode = audioContext.createWaveShaper();
    filterDriveNode.curve = createDriveCurve(filterDrive * 0.5, "softClip", 4096);
    filterDriveNode.oversample = "2x";
    patchGain.connect(filterDriveNode);
    filterInput = filterDriveNode;
    nodes.push(filterDriveNode);
  }

  if (filterStage2 && filter2Routing === "parallel") {
    const parallelLevel = audioContext.createGain();
    parallelLevel.gain.setValueAtTime(0.7, now);
    filterInput.connect(filterStage1.input);
    filterInput.connect(filterStage2.input);
    filterStage1.output.connect(parallelLevel);
    filterStage2.output.connect(parallelLevel);
    parallelLevel.connect(filterOut);
    nodes.push(parallelLevel);
  } else if (filterStage2) {
    filterInput.connect(filterStage1.input);
    filterStage1.output.connect(filterStage2.input);
    filterStage2.output.connect(filterOut);
  } else {
    filterInput.connect(filterStage1.input);
    filterStage1.output.connect(filterOut);
  }

  // Post-filter effects. Only stages the sound actually uses are created,
  // so a plain patch is a short chain (much cheaper with many notes playing).
  let signal = filterOut;
  const stage = (node) => {
    signal.connect(node);
    signal = node;
    nodes.push(node);
    return node;
  };
  const gainNode = (value) => {
    const node = audioContext.createGain();
    node.gain.setValueAtTime(value, now);
    nodes.push(node);
    return node;
  };
  const mixInto = (wetChain, mix) => {
    // dry * (1 - mix) + wet * mix, summed into a new node.
    const sum = audioContext.createGain();
    const dry = gainNode(1 - mix);
    const wet = gainNode(mix);
    signal.connect(dry);
    dry.connect(sum);
    wetChain(signal).connect(wet);
    wet.connect(sum);
    signal = sum;
    nodes.push(sum);
  };

  connectChain([filterOut, ...driveMods]);
  if (driveMods.length > 0) signal = driveMods[driveMods.length - 1];

  // Drive (plus a DC blocker for asymmetric curves). Skipped when there is
  // no drive and nothing modulates it.
  if (drive > 0.02 || driveMods.length > 0 || distortionType !== "softClip") {
    const driveNode = stage(audioContext.createWaveShaper());
    driveNode.curve = createDriveCurve(drive, distortionType);
    // `light` voices (many notes at once, e.g. songs) trade a little aliasing
    // headroom for half the oversampling cost.
    driveNode.oversample = light ? "2x" : "4x";
    if (!light || distortionType === "asymmetric") {
      const dcBlocker = stage(audioContext.createBiquadFilter());
      dcBlocker.type = "highpass";
      dcBlocker.frequency.setValueAtTime(12, now);
      dcBlocker.Q.setValueAtTime(0.707, now);
    }
  }

  if (effectiveBitcrushAmount > 0.001) stage(createBitcrusher(audioContext, bitcrushBits, effectiveBitcrushAmount, keytrackHz));

  if (effectiveRingModMix > 0.001) {
    const ringOsc = audioContext.createOscillator();
    ringOsc.type = "sine";
    ringOsc.frequency.setValueAtTime(getKeytrackedRingRate(ringModRate, keytrackHz), now);
    ringOsc.start(now);
    sources.push(ringOsc);
    mixInto((input) => {
      const ringGain = gainNode(0);
      ringOsc.connect(ringGain.gain);
      input.connect(ringGain);
      return ringGain;
    }, effectiveRingModMix);
  }

  if (toneCutoff < 15500 || toneResonance > 1) {
    const postTone = stage(audioContext.createBiquadFilter());
    postTone.type = "lowpass";
    postTone.frequency.setValueAtTime(clamp(toneCutoff, 200, 18000), now);
    postTone.Q.setValueAtTime(toneResonance, now);
  }

  // With `sharedEffects`, chorus, delay and reverb live on one shared bus
  // (createEffectsBus) instead of in every note.
  if (!sharedEffects && effectiveChorusMix > 0.001) {
    mixInto((input) => {
      const chorusDelay = audioContext.createDelay(0.05);
      const chorusLfo = audioContext.createOscillator();
      const chorusLfoGain = gainNode(chorusDepthMs / 1000);
      chorusDelay.delayTime.setValueAtTime(0.018, now);
      chorusLfo.setPeriodicWave(createSyncedSineWave(audioContext, getSyncedPhase(now - (tempoEpoch || 0), effectiveChorusRate)));
      chorusLfo.frequency.setValueAtTime(effectiveChorusRate, now);
      chorusLfo.connect(chorusLfoGain);
      chorusLfoGain.connect(chorusDelay.delayTime);
      chorusLfo.start(now);
      lfos.push(chorusLfo);
      lfoGains.push(chorusLfoGain);
      nodes.push(chorusDelay);
      input.connect(chorusDelay);
      return chorusDelay;
    }, effectiveChorusMix);
  }

  if (!sharedEffects && effectiveDelayMix > 0.001) {
    mixInto((input) => {
      const delayNode = audioContext.createDelay(4);
      const feedbackGain = gainNode(delayFeedback);
      delayNode.delayTime.setValueAtTime(effectiveDelayTime, now);
      input.connect(delayNode);
      delayNode.connect(feedbackGain);
      feedbackGain.connect(delayNode);
      nodes.push(delayNode);
      return delayNode;
    }, effectiveDelayMix);
  }

  if (!sharedEffects && effectiveReverbMix > 0.001) {
    if (reverbSend) {
      // Shared reverb: the dry path stays here at (1 - mix); the wet level is
      // sent out and the reverb's return is mixed in by whoever owns it.
      const send = gainNode(effectiveReverbMix);
      signal.connect(send);
      send.connect(reverbSend);
      stage(gainNode(1 - effectiveReverbMix));
    } else {
      mixInto((input) => {
        const reverbNode = audioContext.createConvolver();
        reverbNode.buffer = getSharedReverbImpulse(audioContext, reverbDecay);
        input.connect(reverbNode);
        nodes.push(reverbNode);
        return reverbNode;
      }, effectiveReverbMix);
    }
  }

  stage(voicePanner);
  voicePanner.connect(outputLeveler.input);

  // Slide this voice to a new note (mono/legato glide).
  function setPitch(nextBaseFrequency, time, glide) {
    const end = time + Math.max(glide, 0.003);
    pitchTargets.forEach(({ param, ratio }) => {
      if (ratio <= 0) return;
      param.cancelScheduledValues(time);
      param.setValueAtTime(Math.max(1, param.value), time);
      param.exponentialRampToValueAtTime(Math.max(1, nextBaseFrequency * ratio), end);
    });
    const nextKeytrack = 600 * Math.log2(nextBaseFrequency / keytrackReferenceHz);
    [...filterStage1.keytrackParams, ...(filterStage2?.keytrackParams ?? [])].forEach(({ param, scale }) => {
      param.setTargetAtTime(nextKeytrack * scale, time, Math.max(glide, 0.003) / 3);
    });
    [filterStage1, filterStage2].forEach((stage) => {
      if (stage?.combDelay) {
        stage.combDelay.delayTime.setTargetAtTime(1 / getCombFrequency(filterCutoff, nextBaseFrequency), time, Math.max(glide, 0.003) / 3);
      }
    });
  }

  // Filter envelope release, run alongside the amp release.
  function releaseFilter(time) {
    filterStage1.frequencyParams.forEach((param) => {
      if (typeof param.cancelAndHoldAtTime === "function") param.cancelAndHoldAtTime(time);
      else param.cancelScheduledValues(time);
      param.setTargetAtTime(baseCutoff, time, Math.max(filterRelease, 0.01) / 4);
    });
    modulationNodes.release(time, filterRelease);
  }

  return { sources, lfos, lfoGains, nodes, controllerLinks, ampGain, outputNode: outputLeveler.output, setPitch, releaseFilter };
}

// Starts a voice's release at `time` (amp + filter envelopes) and stops its
// sources once the tail is over. Returns the time the voice falls silent.
export function releaseVoiceAt(voice, time, releaseSeconds) {
  const stopTime = time + releaseSeconds + 0.16;
  const gain = voice.ampGain.gain;

  if (typeof gain.cancelAndHoldAtTime === "function") gain.cancelAndHoldAtTime(time);
  else gain.cancelScheduledValues(time);
  gain.setTargetAtTime(0.0001, time, Math.max(releaseSeconds / 5, 0.012));
  gain.setValueAtTime(0, stopTime);
  voice.releaseFilter?.(time);

  [...voice.sources, ...voice.lfos].forEach((source) => {
    try {
      source.stop(stopTime);
    } catch {
      // A source may already have scheduled its own stop.
    }
  });

  return stopTime;
}
