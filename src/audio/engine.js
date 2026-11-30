// Voice engine: builds each note's audio graph from a plain `sound` settings
// object, plus the shared output stage, worklets, and loudness helpers.
import { nativePerPercent, resonanceToNative } from "../lib/resonance.js";
import { createDriveCurve } from "../lib/dsp.js";
import { createDefaultWave, getHarmonicAmplitude, sampleShape, samplesToHarmonics, shapeToHarmonics, skewPhase, waveValueAt } from "../lib/shapes.js";
import { isWorkletReady, loadWorklets } from "./worklets.js";
import { divisionSeconds, getActiveRoutes, getCurveLength, getLfoRate, getModTarget, getSourceInfo, sampleLfo } from "../lib/modulation.js";
import { getMalletSeconds, getModalSpectrum } from "../lib/modal.js";
import { getOscillatorTableSpec, getTable, hasTable } from "../lib/wavetables.js";
import { clamp } from "../lib/helpers.js";

// Which wavetables each audio context has been sent (see createSource).
const sentTables = new WeakMap();

const sharedNoiseBuffers = new WeakMap();
const sharedReverbImpulses = new WeakMap();


export function centsToMultiplier(cents) {
  return 2 ** (cents / 1200);
}

export function octaveToMultiplier(octave) {
  return 2 ** octave;
}

// The sampler as virtual Table oscillators, if it is on and its tables are
// built (see lib/sampleTables.js); none if its audio isn't loaded.
export function samplerOscillators(sample) {
  if (!sample?.enabled || !sample.tables?.length || !sample.tables.every(hasTable)) return [];
  const stereo = sample.tables.length > 1;
  return sample.tables.map((table, index) => ({
    id: `sample${index}`,
    enabled: true,
    type: "table",
    table,
    tablePosition: sample.position ?? 0,
    gain: (sample.level ?? 0.7) * (stereo ? 0.75 : 1),
    octave: sample.octave ?? 0,
    detune: 0,
    pan: stereo ? (index === 0 ? -1 : 1) : 0,
    unison: 1,
    mod: "none",
  }));
}

// Where an oscillator sits from the played note, in octaves: its octave
// plus its coarse tune (semitones).
export function oscillatorOctaves(oscillator) {
  return (oscillator.octave ?? 0) + (oscillator.semi ?? 0) / 12;
}

export function getOscillatorFrequency(baseFrequency, oscillator) {
  return baseFrequency * octaveToMultiplier(oscillatorOctaves(oscillator)) * centsToMultiplier(oscillator.detune);
}

const periodicWaveCache = new WeakMap();

export function createPhaseShiftedPeriodicWave(audioContext, type, phaseDegrees, drawnShape, skew = 0) {
  let cache = periodicWaveCache.get(audioContext);
  if (!cache) {
    cache = new Map();
    periodicWaveCache.set(audioContext, cache);
  }
  const key = `${type}|${phaseDegrees}|${skew}|${type === "draw" ? JSON.stringify(drawnShape) : ""}`;
  if (!cache.has(key)) {
    if (cache.size > 300) cache.clear();
    cache.set(key, buildPeriodicWave(audioContext, type, phaseDegrees, drawnShape, skew));
  }
  return cache.get(key);
}

function buildPeriodicWave(audioContext, type, phaseDegrees, drawnShape, skew) {
  const harmonicCount = 64;

  // A skewed wave is sampled through the warped phase, then turned back into
  // harmonics (so it stays band-limited like the others).
  if (skew) {
    const shape = type === "draw" ? drawnShape || createDefaultWave() : null;
    const samples = Float32Array.from({ length: 2048 }, (_, k) => waveValueAt(type, shape, skewPhase(k / 2048, skew)));
    const { real, imag } = samplesToHarmonics(samples, harmonicCount, phaseDegrees);
    return audioContext.createPeriodicWave(real, imag, { disableNormalization: false });
  }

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

export function connectChain(nodes) {
  nodes.reduce((from, to) => {
    from.connect(to);
    return to;
  });
}

// Every processor loads from the bundled worklet module (src/audio/worklets).
// `loadBitcrusherModule` is the older name, kept for existing callers.
export { isWorkletReady, loadWorklets, loadWorklets as loadBitcrusherModule };
export { getHarmonicAmplitude };

export const keytrackReferenceHz = 261.63;

// The key track source: -1 to 1 over four octaves either side of middle C.
function getKeytrackValue(frequency) {
  return clamp(Math.log2(frequency / keytrackReferenceHz) / 4, -1, 1);
}

// The sample-and-hold rate is snapped to a whole multiple of the voice's
// lowest pitch, so the aliasing it creates folds onto that note's harmonics
// instead of fixed, note-independent frequencies that clash inside chords.
export function getKeytrackedHoldRate(sampleRate, reduction, referenceHz) {
  const holdHz = sampleRate * (1 - reduction * 0.92);
  const multiple = Math.max(1, Math.round(holdHz / referenceHz));
  return clamp((multiple * referenceHz) / sampleRate, 0.0005, 1);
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

  return { input, makeup, setOtt, limiter };
}

// Each voice levels itself, so patches stay consistent in loudness without
// voices affecting each other. Gentler than a hard leveler so note tails and
// noise layers are not pumped back up as the note decays.
// A note's own output level, into `destination` (the shared effects bus,
// which levels every note together).
export function createVoiceOutput(audioContext, now, destination, outputGain = voiceOutputGain) {
  const voiceGain = audioContext.createGain();
  voiceGain.gain.setValueAtTime(outputGain, now);
  voiceGain.connect(destination);
  return { input: voiceGain, output: voiceGain, nodes: [voiceGain] };
}

// Magnitude of the voice filter at a frequency. Web Audio's lowpass/highpass
// Q is in dB; bandpass and notch Q are linear.
export function getFilterMagnitude(filterType, cutoff, q, frequency) {
  const linearQ = filterType === "bandpass" || filterType === "notch" ? Math.max(0.1, q) : Math.max(0.1, 10 ** (q / 20));
  const x = frequency / cutoff;
  const denominator = Math.sqrt((1 - x * x) ** 2 + (x / linearQ) ** 2);
  if (filterType === "highpass") return (x * x) / denominator;
  if (filterType === "bandpass") return x / linearQ / denominator;
  // A notch passes everything but a band around the cutoff.
  if (filterType === "notch") return Math.abs(1 - x * x) / denominator;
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
  noiseLed = false,
  baseFrequency,
  magnitudeAt,
  sustainLevel,
  driveAmount,
  modalLevel = 0,
}) {
  const nyquist = 22050;
  let filteredPower = 0;

  enabledOscillators.forEach((osc) => {
    const oscFrequency = baseFrequency * 2 ** oscillatorOctaves(osc);
    // Table oscillators are estimated by their first wave (a Morph pair) or
    // as a saw (built-in tables are mostly bright).
    const waveType = osc.type === "table" ? (osc.table === "pair" ? osc.tablePair?.a?.type : "saw") : osc.type;
    const harmonicType = waveType === "draw" || !waveType ? "saw" : waveType;
    for (let n = 1; n <= 24 && n * oscFrequency < nyquist; n++) {
      const amplitude = osc.gain * getHarmonicAmplitude(harmonicType, n) * magnitudeAt(n * oscFrequency);
      filteredPower += (amplitude * amplitude) / 2;
    }
  });

  if (effectiveNoiseLevel > 0) {
    // White noise: average the filter's power response over linear frequency.
    let passed = 0;
    for (let k = 1; k <= 64; k++) passed += magnitudeAt((k / 64) * 20000) ** 2;
    const noiseScale = noiseLed ? 2.6 : 1;
    filteredPower += (effectiveNoiseLevel * effectiveNoiseLevel * noiseScale * passed) / 64 / 3;
  }

  if (modalLevel > 0) {
    // A struck object averages roughly a third of its peak over the note.
    const modalAmplitude = modalLevel * 0.35 * magnitudeAt(baseFrequency);
    filteredPower += (modalAmplitude * modalAmplitude) / 2;
  }

  const estimatedLevel = Math.sqrt(filteredPower);
  const envelopeCompensation = noiseLed
    ? 1.25
    : clamp(0.72 / Math.max(sustainLevel, 0.18), 0.85, 2.4);
  const driveCompensation = clamp(1 - driveAmount * 0.38, 0.68, 1);
  const targetLevel = noiseLed ? 0.42 : 0.45;

  return clamp((targetLevel / Math.max(estimatedLevel, 0.004)) * envelopeCompensation * driveCompensation, 0.3, 60);
}

// Resonance is 0–100 % (see lib/resonance.js), as everywhere.
export function configureNoiseToneFilter(filter, { noiseFilterType = "bandpass", noiseColor = 2500, noiseResonance = 13 }, now) {
  filter.type = noiseFilterType;
  filter.frequency.setValueAtTime(clamp(noiseColor, 40, 20000), now);
  filter.Q.setValueAtTime(resonanceToNative(noiseFilterType, noiseResonance), now);
}

// A short filtered noise burst on top of the note: one crack ("snare") or
// three quick claps ("clap").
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
// `resonance` is 0–100 % (see lib/resonance.js).
export function getStageMagnitude({ type, cutoff, resonance, vowel }, frequency) {
  const native = resonanceToNative(type, resonance);
  if (type === "formant") {
    const q = getFormantQ(native);
    return getVowelFormants(vowel).reduce((sum, formant, i) => sum + formantLevels[i] * getFilterMagnitude("bandpass", formant, q, frequency), 0);
  }
  if (type === "comb") {
    // Comb peaks average out to roughly unity across a spectrum of harmonics.
    return 1;
  }
  return getFilterMagnitude(type, cutoff, native, frequency);
}

// A switched-off filter: passes the signal through, with nothing to modulate.
function createBypassStage(audioContext) {
  const node = audioContext.createGain();
  return { input: node, output: node, frequencyParams: [], detuneParams: [], keytrackParams: [], nodes: [node] };
}

// One filter stage. `frequencyParams` take the envelope and LFO in Hz;
// `detuneParams` take key tracking and shaper modulation in cents.
// `resonance` and `keytrack` are 0–100 %. Key tracking moves the cutoff that
// share of the way with the note (50 %: half an octave per octave); formants
// always follow 15 % so the vowel stays readable, and a comb follows fully to
// stay in tune. `keytrackParams` list each param and its cents per octave.
function createFilterStage(audioContext, { type, cutoff, resonance, vowel, baseFrequency, keytrack = 50, now }) {
  const native = resonanceToNative(type, resonance);
  const octavesFromReference = Math.log2(baseFrequency / keytrackReferenceHz);
  const qPerPercent = nativePerPercent(type, resonance);
  if (type === "formant") {
    const formantCentsPerOctave = 1200 * 0.15;
    const input = audioContext.createGain();
    const output = audioContext.createGain();
    output.gain.setValueAtTime(2.2, now);
    const bands = getVowelFormants(vowel).map((formant, i) => {
      const band = audioContext.createBiquadFilter();
      const level = audioContext.createGain();
      band.type = "bandpass";
      band.frequency.setValueAtTime(formant, now);
      band.Q.setValueAtTime(getFormantQ(native), now);
      band.detune.setValueAtTime(formantCentsPerOctave * octavesFromReference, now);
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
      qParams: bands.map(({ band }) => ({ param: band.Q, perUnit: qPerPercent })),
      keytrackParams: bands.map(({ band }) => ({ param: band.detune, centsPerOctave: formantCentsPerOctave })),
      nodes: [input, output, ...bands.flatMap(({ band, level }) => [band, level])],
    };
  }

  if (type === "comb") {
    const input = audioContext.createGain();
    const output = audioContext.createGain();
    const delay = audioContext.createDelay(0.1);
    const feedback = audioContext.createGain();
    delay.delayTime.setValueAtTime(1 / getCombFrequency(cutoff, baseFrequency), now);
    feedback.gain.setValueAtTime(getCombFeedback(native), now);
    output.gain.setValueAtTime(0.6, now);
    input.connect(output);
    input.connect(delay);
    delay.connect(feedback);
    feedback.connect(delay);
    delay.connect(output);
    return { input, output, frequencyParams: [], detuneParams: [], qParams: [], keytrackParams: [], combDelay: delay, nodes: [input, output, delay, feedback] };
  }

  const filter = audioContext.createBiquadFilter();
  filter.type = type;
  const centsPerOctave = 12 * keytrack;
  filter.frequency.setValueAtTime(clamp(cutoff, 20, 20000), now);
  filter.Q.setValueAtTime(native, now);
  filter.detune.setValueAtTime(centsPerOctave * octavesFromReference, now);
  return {
    input: filter,
    output: filter,
    frequencyParams: [filter.frequency],
    detuneParams: [filter.detune],
    qParams: [{ param: filter.Q, perUnit: qPerPercent }],
    keytrackParams: [{ param: filter.detune, centsPerOctave }],
    nodes: [filter],
  };
}

// One cycle of an LFO's shape, as a looping buffer. Made once per shape
// and polarity and kept (per audio context), instead of for every note.
const lfoBuffers = new WeakMap();
const maxLfoBuffers = 64;
function getLfoBuffer(audioContext, modulator, map) {
  let cache = lfoBuffers.get(audioContext);
  if (!cache) {
    cache = new Map();
    lfoBuffers.set(audioContext, cache);
  }
  const key = `${modulator.wave}|${modulator.polarity}|${modulator.wave === "custom" ? JSON.stringify(modulator.shape) : ""}`;
  let buffer = cache.get(key);
  if (!buffer) {
    const values = sampleLfo(modulator, 1024).map(map);
    buffer = audioContext.createBuffer(1, values.length, audioContext.sampleRate);
    buffer.copyToChannel(values, 0);
    // Oldest out first once it holds plenty (drawing a shape makes many).
    if (cache.size >= maxLfoBuffers) cache.delete(cache.keys().next().value);
    cache.set(key, buffer);
  }
  return buffer;
}

// How far one unit of a route's amount moves an AudioParam, by unit:
// semitones and octaves as cents, Hz as Hz, % as a fraction, Q as Q.
const perUnitByUnit = { st: 100, oct: 1200, Hz: 1, "%": 0.01, Q: 1, dB: 1 };

// A "level" route's multiplier, base + scale x source: full amount silences
// at the source's low end (or high end, for a negative amount). Bipolar
// sources are read as 0..1 first.
function levelShape(amount, bipolar) {
  const strength = Math.min(1, Math.abs(amount) / 100);
  const half = bipolar ? strength / 2 : 0;
  const scale = (bipolar ? strength / 2 : strength) * Math.sign(amount);
  return { base: amount >= 0 ? 1 - strength + half : 1 - half, scale };
}

// Builds a voice's modulation: one signal per source that some route uses
// (modulators, velocity, key track, random), then the routes onto their
// targets (lib/modulation.js lists them). `targets` holds what the voice
// can be moved by:
//   [id]: AudioParams, or { param, perUnit } entries, moved by amount x source
//   levels[id]: { from, to }, a connection a level route can sit in
//   mixes[id]: { wet, dry, mix }, an effect's wet and dry gains and its mix
//   comb: Filter 1's comb delay, for filter routes when it is a comb
// Modulators that are themselves targets (speed, depth) are made first,
// each after the ones that move it (there are no loops: see
// sanitizeModulation), so every route reads a finished source.
function buildModulation(audioContext, { modulators, routes }, { now, tempo, tempoEpoch, velocity, baseFrequency, filterCutoff, targets }) {
  const sources = [];
  const nodes = [];
  const ampNodes = [];
  const driveNodes = [];
  const levelStages = {};
  const sourceNodes = {};
  const rateParams = {};
  const envelopes = [];
  const finishing = new Set();

  function constant(value) {
    const node = audioContext.createConstantSource();
    node.offset.setValueAtTime(value, now);
    node.start(now);
    sources.push(node);
    return node;
  }

  function gain(value) {
    const node = audioContext.createGain();
    node.gain.setValueAtTime(value, now);
    nodes.push(node);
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
      // One cycle in a looping buffer; its speed can be routed (rateParams).
      const rate = getLfoRate(modulator, tempo);
      const buffer = getLfoBuffer(audioContext, modulator, map);
      const node = audioContext.createBufferSource();
      node.buffer = buffer;
      node.loop = true;
      const playbackRate = (rate * buffer.length) / audioContext.sampleRate;
      node.playbackRate.setValueAtTime(playbackRate, now);
      rateParams[modulator.id] = { param: node.playbackRate, base: playbackRate };
      // On the song clock every note's LFO moves together; restarted, each
      // note's begins at the start of its wave.
      const phase = modulator.retrigger ? 0 : getSyncedPhase(now - (tempoEpoch || 0), rate);
      node.start(now, phase * buffer.duration);
      sources.push(node);
      if (!(modulator.fade > 0.001)) return node;
      // Fade-in: the wobble swells from nothing over `fade` seconds.
      const swell = gain(0);
      swell.gain.linearRampToValueAtTime(1, now + modulator.fade);
      node.connect(swell);
      return swell;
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

  const isModulator = (id) => modulators.some((item) => item.id === id);

  function getSource(id) {
    if (sourceNodes[id]) return sourceNodes[id];
    if (isModulator(id)) return finishModulator(id);
    let node;
    if (id === "velocity") node = constant(clamp(velocity, 0, 1));
    else if (id === "keytrack") node = constant(getKeytrackValue(baseFrequency));
    else if (id === "random") node = constant(Math.random() * 2 - 1);
    // An unknown source (from an older patch) rests at zero.
    else node = constant(0);
    sourceNodes[id] = node;
    return node;
  }

  // A via source as 0..1 (bipolar ones read from their middle), so a route
  // scaled by it goes from nothing to its full amount.
  const viaNodes = {};
  function getVia(id) {
    if (viaNodes[id]) return viaNodes[id];
    const info = getSourceInfo(id, modulators);
    let node = getSource(id);
    if (info?.bipolar) {
      const scaled = gain(0.5);
      node.connect(scaled);
      constant(0.5).connect(scaled);
      node = scaled;
    }
    viaNodes[id] = node;
    return node;
  }

  // source (x via) -> a gain of `scale` -> each param.
  function drive(sourceId, viaId, scale, params) {
    const depth = gain(scale);
    if (viaId) {
      const product = gain(0);
      getVia(viaId).connect(product.gain);
      getSource(sourceId).connect(product);
      product.connect(depth);
    } else {
      getSource(sourceId).connect(depth);
    }
    params.forEach((param) => depth.connect(param));
  }

  // A gain stage multiplying by base + scale x source; with a via, the
  // whole change (base - 1 included) scales with it.
  function levelStage(sourceId, viaId, base, scale) {
    const stage = gain(viaId ? 1 : base);
    if (viaId) {
      const offset = gain(base - 1);
      getVia(viaId).connect(offset);
      offset.connect(stage.gain);
    }
    drive(sourceId, viaId, scale, [stage.gain]);
    return stage;
  }

  // A modulator, finished: made, with its speed and depth routes applied
  // (their sources finished first).
  function finishModulator(id) {
    if (sourceNodes[id]) return sourceNodes[id];
    if (finishing.has(id)) return constant(0);
    finishing.add(id);
    const modulator = modulators.find((item) => item.id === id);
    let output = createModulatorNode(modulator);
    routes.forEach((route) => {
      const target = getModTarget(route.target);
      if (!target || target.modulator !== id || Math.abs(route.amount) < 1e-4) return;
      const info = getSourceInfo(route.source, modulators);
      if (!info) return;
      if (target.aspect === "rate" && rateParams[id]) {
        drive(route.source, route.via, route.amount * rateParams[id].base * 0.01, [rateParams[id].param]);
      } else if (target.aspect === "depth") {
        const { base, scale } = levelShape(route.amount, info.bipolar);
        const stage = levelStage(route.source, route.via, base, scale);
        output.connect(stage);
        output = stage;
      }
    });
    sourceNodes[id] = output;
    finishing.delete(id);
    return output;
  }

  // Effect mixes: base wet and dry, plus each route's change.
  const mixBase = {};
  routes.forEach((route) => {
    const sourceId = route.source;
    const amount = route.amount;
    const via = route.via;
    const source = getSourceInfo(sourceId, modulators);
    const target = getModTarget(route.target);
    if (!source || !target || Math.abs(amount) < 1e-4 || target.modulator) return;
    const id = target.id;

    if (id === "amp") {
      const { base, scale } = levelShape(amount, source.bipolar);
      ampNodes.push(levelStage(sourceId, via, base, scale));
      return;
    }

    if (id === "drive") {
      // Boosts (or cuts) the level going into the distortion by up to `amount` dB.
      const k = 10 ** (amount / 20) - 1;
      driveNodes.push(levelStage(sourceId, via, source.bipolar ? 1 + k / 2 : 1, source.bipolar ? k / 2 : k));
      return;
    }

    if (target.kind === "level") {
      if (!targets.levels?.[id]) return;
      const { base, scale } = levelShape(amount, source.bipolar);
      (levelStages[id] ??= []).push(levelStage(sourceId, via, base, scale));
      return;
    }

    if (target.kind === "mix") {
      // The mix scaled like a level: wet = mix x (base + scale x source),
      // dry = 1 - wet.
      const mix = targets.mixes?.[id];
      if (!mix) return;
      const { base, scale } = levelShape(amount, source.bipolar);
      const totals = (mixBase[id] ??= { wet: mix.mix, dry: 1 - mix.mix, mix });
      if (via) {
        const offset = gain(mix.mix * (base - 1));
        const inverse = gain(-mix.mix * (base - 1));
        getVia(via).connect(offset);
        getVia(via).connect(inverse);
        offset.connect(mix.wet);
        inverse.connect(mix.dry);
      } else {
        totals.wet += mix.mix * (base - 1);
        totals.dry -= mix.mix * (base - 1);
      }
      drive(sourceId, via, mix.mix * scale, [mix.wet]);
      drive(sourceId, via, -mix.mix * scale, [mix.dry]);
      return;
    }

    // Plain params: amount x source, in each param's own units.
    let entries = (targets[id] || []).map((entry) => (entry instanceof AudioParam ? { param: entry, perUnit: perUnitByUnit[target.unit] ?? 1 } : entry));
    if (entries.length === 0 && (id === "filter" || id === "filterHz")) {
      // Formant and comb filters have no cutoff in Hz. Filter 1 (Hz) moves
      // them by the equivalent cents at the cutoff setting.
      const centsPerUnit = id === "filter" ? 1200 : clamp(1200 * Math.log2(1 + Math.abs(amount) / Math.max(filterCutoff, 100)), 0, 2400) / Math.abs(amount);
      if (targets.filter.length > 0) {
        entries = targets.filter.map((param) => ({ param, perUnit: centsPerUnit }));
      } else if (targets.comb) {
        // A comb is tuned by its delay: higher means shorter. Linear around
        // the current delay, so large moves are approximate.
        entries = [{ param: targets.comb.param, perUnit: ((-targets.comb.delay * Math.LN2) / 1200) * centsPerUnit }];
      }
    }
    // Grouped by how far a unit moves each, one gain per group.
    const byScale = new Map();
    entries.forEach(({ param, perUnit }) => {
      if (!byScale.has(perUnit)) byScale.set(perUnit, []);
      byScale.get(perUnit).push(param);
    });
    byScale.forEach((params, perUnit) => drive(sourceId, via, amount * perUnit, params));
  });
  Object.values(mixBase).forEach(({ wet, dry, mix }) => {
    mix.wet.setValueAtTime(wet, now);
    mix.dry.setValueAtTime(dry, now);
  });

  // Note release: ADSR envelopes fall back to rest; drawn ones keep holding.
  function release(time) {
    envelopes.forEach(({ param, rest, release: releaseSeconds }) => {
      if (typeof param.cancelAndHoldAtTime === "function") param.cancelAndHoldAtTime(time);
      else param.cancelScheduledValues(time);
      param.setTargetAtTime(rest, time, Math.max(releaseSeconds, 0.01) / 4);
    });
  }

  // `keytrack`: the key track source, if a route uses it (setPitch moves it).
  return { sources, nodes, ampNodes, driveNodes, levelStages, release, keytrack: sourceNodes.keytrack ?? null };
}

// The chorus, delay and reverb settings a sound uses, with tempo sync and
// on/off switches already applied (for createEffectsBus).
export function getEffectsSettings(sound) {
  const tempo = sound.tempo || 120;
  return {
    chorusMix: sound.chorusEnabled ? sound.chorusMix : 0,
    // The chorus sweeps once per its division at the BPM.
    chorusRate: 1 / divisionSeconds(sound.chorusDivision, tempo),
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
  // The bus's last stage, so the whole bus (echo and reverb tails
  // included) can be faded out when it is retired.
  const output = gain(1);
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
    trim.connect(output);
  } else {
    reverb.out.connect(output);
  }
  output.connect(destination);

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

  // Fades the bus out over `seconds` (tails and all) and then takes it
  // apart; a new bus takes its place for the next notes.
  function retire(seconds = 0.3) {
    const time = audioContext.currentTime;
    output.gain.cancelScheduledValues(time);
    output.gain.setValueAtTime(output.gain.value, time);
    output.gain.linearRampToValueAtTime(0, time + seconds);
    setTimeout(() => {
      try {
        chorusLfo.stop();
        input.disconnect();
        output.disconnect();
        convolver?.disconnect();
        feedback.disconnect();
      } catch {
        // Best-effort cleanup.
      }
    }, (seconds + 0.1) * 1000);
  }

  update(settings, 0);
  return { input, update, retire };
}

// Delay time in seconds: its division at the BPM (at most 4 s).
export function getDelaySeconds({ delayDivision, tempo }) {
  return Math.min(4, divisionSeconds(delayDivision, tempo));
}

const maxOscillatorSources = 40;

// Builds one voice's full audio graph. Shared by live notes, sample export
// and loudness calibration so they always sound identical. `glideFrom`
// starts every oscillator at another note's pitch and slides into this one.
// `velocity` (0..1) only matters to the routing. The voice ends at its
// own processing (drive, crush, ring, tone, pan); chorus, delay and reverb
// are on the shared effects bus (createEffectsBus) it is sent into.
export function buildVoice(audioContext, sound, { baseFrequency, now, destination, outputGain, glideFrom = null, glideTime = 0, velocity = 1 }) {
  const {
    attack,
    bitcrushAmount,
    bitcrushBits,
    bitcrushEnabled,
    decay,
    distortionType,
    filterDrive,
    drive,
    filter2Cutoff,
    filter2Enabled,
    filter2Resonance,
    filter2Routing,
    filter2Type,
    filterCutoff,
    filterResonance,
    filterType,
    filterVowel,
    modal,
    noiseEnabled,
    noiseDecay = 0,
    noiseLevel,
    noiseSnap,
    oscillators,
    ringModEnabled,
    ringModMix,
    ringModRatio,
    sustain,
    tempo,
    tempoEpoch,
    toneCutoff,
    toneResonance,
  } = sound;

  const sources = [];
  const lfos = [];
  const lfoGains = [];
  const nodes = [];

  // The sampler plays as one more Table oscillator (two, hard left and
  // right, for stereo), reading the table built from your audio.
  const enabledOscillators = [...oscillators.filter((osc) => osc.enabled), ...samplerOscillators(sound.sample)];
  const effectiveNoiseLevel = noiseEnabled ? noiseLevel : 0;
  const effectiveBitcrushAmount = bitcrushEnabled ? bitcrushAmount : 0;
  const effectiveRingModMix = ringModEnabled ? ringModMix : 0;
  const envelopeAttack = Math.max(attack, 0.006);

  // --- Filter stages (and the input-gain estimate that depends on them).
  const keytrack1 = sound.filterKeytrack ?? 50;
  const keytrack2 = sound.filter2Keytrack ?? 50;
  const stage1Settings = { type: filterType, cutoff: filterCutoff, resonance: filterResonance, vowel: filterVowel ?? 0, baseFrequency, keytrack: keytrack1 };
  const stage2Settings = { type: filter2Type, cutoff: filter2Cutoff, resonance: filter2Resonance, vowel: 0, baseFrequency, keytrack: keytrack2 };
  // Filter 1 and the Drive section (drive, pre-filter, tone) can be switched
  // off; switched-off modulators and routes don't sound either.
  const filterOn = sound.filterEnabled !== false;
  const driveOn = sound.driveEnabled !== false;
  const modulation = {
    modulators: sound.modulation.modulators,
    routes: getActiveRoutes(sound.modulation).filter((route) => driveOn || route.target !== "drive"),
  };
  // Where ADSR envelopes on Filter 1 (Hz) hold the cutoff while the note sustains.
  const sustainShift = modulation.routes.reduce((sum, route) => {
    const modulator = route.target === "filterHz" && modulation.modulators.find((item) => item.id === route.source);
    if (!modulator || modulator.kind !== "env" || modulator.style !== "adsr") return sum;
    return sum + route.amount * (modulator.polarity === "bipolar" ? modulator.sustain * 2 - 1 : modulator.sustain);
  }, 0);
  const settledCutoff = clamp(filterCutoff + sustainShift, 20, 20000) * 2 ** ((keytrack1 / 100) * Math.log2(baseFrequency / keytrackReferenceHz));
  const keytracked2 = filter2Cutoff * 2 ** ((keytrack2 / 100) * Math.log2(baseFrequency / keytrackReferenceHz));
  const magnitudeAt = (frequency) => {
    const first = filterOn ? getStageMagnitude({ ...stage1Settings, cutoff: settledCutoff }, frequency) : 1;
    if (!filter2Enabled) return first;
    const second = getStageMagnitude({ ...stage2Settings, cutoff: keytracked2 }, frequency);
    return filter2Routing === "parallel" ? (first + second) * 0.7 : first * second;
  };
  const patchInputGain = getPatchInputGain({
    enabledOscillators,
    effectiveNoiseLevel,
    // Bright noise sounds (hats, cymbals, claps) are mostly noise, so the noise
    // counts for more and the target level is a little lower.
    noiseLed: (effectiveNoiseLevel > 0 && sound.noiseFilterType === "highpass") || noiseSnap === "clap",
    baseFrequency,
    magnitudeAt,
    sustainLevel: sustain,
    driveAmount: driveOn ? drive : 0,
    modalLevel: modal?.enabled ? modal.level : 0,
  });

  const ampGain = audioContext.createGain();
  const patchGain = audioContext.createGain();
  // Every sound source (oscillators, object, noise) meets here before the
  // envelope; a unity gain, so the math panel can listen to the raw mix.
  const sourceBus = audioContext.createGain();
  sourceBus.connect(ampGain);
  const filterStage1 = filterOn ? createFilterStage(audioContext, { ...stage1Settings, now }) : createBypassStage(audioContext);
  const filterStage2 = filter2Enabled ? createFilterStage(audioContext, { ...stage2Settings, now }) : null;
  const filterOut = audioContext.createGain();
  const lowestOctave = enabledOscillators.length > 0 ? Math.min(...enabledOscillators.map(oscillatorOctaves)) : 0;
  const keytrackHz = baseFrequency * 2 ** lowestOctave;
  // The note's own level; leveling happens once, on the shared effects bus.
  const outputLeveler = createVoiceOutput(audioContext, now, destination, outputGain);

  nodes.push(ampGain, patchGain, ...filterStage1.nodes, ...(filterStage2?.nodes ?? []), filterOut, ...outputLeveler.nodes);

  ampGain.gain.cancelScheduledValues(now);
  ampGain.gain.setValueAtTime(0, now);
  ampGain.gain.linearRampToValueAtTime(1, now + envelopeAttack);
  ampGain.gain.linearRampToValueAtTime(sustain, now + envelopeAttack + decay);
  patchGain.gain.setValueAtTime(patchInputGain, now);

  // --- Oscillators: unison copies, FM or hard sync. Table oscillators scan
  // a wavetable (see lib/wavetables.js); their Position can be modulated.
  // Pitch targets scale with the played note (for glide); detune targets take
  // vibrato and pitch shapers.
  const pitchTargets = [];
  const detuneTargets = [];
  const positionTargets = [];
  const gliding = glideFrom !== null && glideTime > 0;

  function schedulePitch(param, frequency) {
    if (gliding) {
      param.setValueAtTime(Math.max(1, glideFrom * (frequency / baseFrequency)), now);
      param.exponentialRampToValueAtTime(Math.max(1, frequency), now + glideTime);
    } else {
      param.setValueAtTime(frequency, now);
    }
  }

  // Worklet sources have no start/stop of their own: the start time is
  // passed in at creation, and stop sends the time to go silent and end.
  function asScheduledSource(node) {
    node.start = () => {};
    node.stop = (when) => node.port.postMessage({ stop: when });
    return node;
  }

  function createSource(oscSpec, frequency) {
    if (oscSpec.type === "table") {
      if (!isWorkletReady(audioContext)) return null;
      const table = getTable(getOscillatorTableSpec(oscSpec));
      if (!table) return null;
      // Each table crosses into an audio context once; later notes name it.
      let sent = sentTables.get(audioContext);
      if (!sent) sentTables.set(audioContext, (sent = new Set()));
      const firstUse = !sent.has(table.id);
      sent.add(table.id);
      const node = asScheduledSource(
        new AudioWorkletNode(audioContext, "fourier-wavetable", {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [1],
          processorOptions: { ...(firstUse ? { table } : { tableId: table.id }), startTime: now },
        })
      );
      node.parameters.get("position").setValueAtTime(clamp(oscSpec.tablePosition ?? 0, 0, 1), now);
      node.parameters.get("sync").setValueAtTime(oscSpec.mod === "sync" ? clamp(oscSpec.syncRatio ?? 2, 1, 16) : 1, now);
      node.parameters.get("skew")?.setValueAtTime(clamp(oscSpec.skew ?? 0, -0.9, 0.9), now);
      schedulePitch(node.parameters.get("frequency"), frequency);
      positionTargets.push(node.parameters.get("position"));
      return { node, frequency: node.parameters.get("frequency"), detune: node.parameters.get("detune"), position: node.parameters.get("position") };
    }

    if (oscSpec.mod === "sync" && isWorkletReady(audioContext)) {
      const node = asScheduledSource(
        new AudioWorkletNode(audioContext, "fourier-sync-osc", {
          numberOfInputs: 0,
          numberOfOutputs: 1,
          outputChannelCount: [1],
          processorOptions: { wave: oscSpec.type === "draw" ? "saw" : oscSpec.type, startTime: now },
        })
      );
      node.parameters.get("ratio").setValueAtTime(clamp(oscSpec.syncRatio ?? 2, 1, 16), now);
      node.parameters.get("skew")?.setValueAtTime(clamp(oscSpec.skew ?? 0, -0.9, 0.9), now);
      schedulePitch(node.parameters.get("frequency"), frequency);
      return { node, frequency: node.parameters.get("frequency"), detune: node.parameters.get("detune") };
    }

    const oscillator = audioContext.createOscillator();
    oscillator.setPeriodicWave(createPhaseShiftedPeriodicWave(audioContext, oscSpec.type, oscSpec.phase ?? 0, oscSpec.wave, oscSpec.skew ?? 0));
    schedulePitch(oscillator.frequency, frequency);
    return { node: oscillator, frequency: oscillator.frequency, detune: oscillator.detune };
  }

  // Keep the total number of oscillator sources per voice bounded.
  const requestedSources = enabledOscillators.reduce((sum, osc) => {
    const copies = clamp(Math.round(osc.unison || 1), 1, 7);
    return sum + copies * (osc.mod === "fm" ? 2 : 1);
  }, 0);
  const unisonScale = requestedSources > maxOscillatorSources ? maxOscillatorSources / requestedSources : 1;

  // What routes can move on each oscillator ("osc3.pitch" and so on). The
  // sampler's oscillators share one level point, "sample".
  const oscParts = {};
  let sampleBus = null;

  enabledOscillators.forEach((oscSpec) => {
    const copies = Math.max(1, Math.floor(clamp(Math.round(oscSpec.unison || 1), 1, 7) * unisonScale));
    const spread = oscSpec.unisonSpread ?? 20;
    const oscFrequency = getOscillatorFrequency(baseFrequency, oscSpec);
    const basePan = clamp(oscSpec.pan ?? 0, -1, 1);
    const oscGain = audioContext.createGain();
    oscGain.gain.setValueAtTime(oscSpec.gain / Math.sqrt(copies), now);
    const fromSampler = String(oscSpec.id).startsWith("sample");
    if (fromSampler && !sampleBus) {
      sampleBus = audioContext.createGain();
      sampleBus.connect(sourceBus);
      nodes.push(sampleBus);
    }
    oscGain.connect(fromSampler ? sampleBus : sourceBus);
    nodes.push(oscGain);
    const parts = (oscParts[oscSpec.id] = { gain: oscGain, detune: [], pan: [], position: [], fm: [] });

    for (let copy = 0; copy < copies; copy++) {
      const position = copies === 1 ? 0 : copy / (copies - 1) - 0.5;
      const frequency = oscFrequency * 2 ** ((spread * position) / 1200);
      const panner = audioContext.createStereoPanner();
      panner.pan.setValueAtTime(clamp(copies === 1 ? basePan : basePan * 0.5 + position * 1.4, -1, 1), now);
      panner.connect(oscGain);
      nodes.push(panner);
      parts.pan.push(panner.pan);

      const source = createSource(oscSpec, frequency);
      if (!source) continue;
      source.node.connect(panner);
      pitchTargets.push({ param: source.frequency, ratio: frequency / baseFrequency });
      detuneTargets.push(source.detune);
      parts.detune.push(source.detune);
      if (source.position) parts.position.push(source.position);

      if (oscSpec.mod === "fm" && (oscSpec.fmIndex ?? 0) > 0) {
        // 2-operator FM: a sine at frequency x ratio pushes this oscillator's
        // frequency by index x modulator frequency.
        const ratio = oscSpec.modRatio || 1;
        const modulator = audioContext.createOscillator();
        const modGain = audioContext.createGain();
        modulator.type = "sine";
        schedulePitch(modulator.frequency, frequency * ratio);
        schedulePitch(modGain.gain, frequency * ratio * oscSpec.fmIndex);
        modulator.connect(modGain);
        modGain.connect(source.frequency);
        modulator.start(now);
        sources.push(modulator);
        nodes.push(modGain);
        pitchTargets.push({ param: modulator.frequency, ratio: (frequency * ratio) / baseFrequency });
        pitchTargets.push({ param: modGain.gain, ratio: (frequency * ratio * oscSpec.fmIndex) / baseFrequency });
        detuneTargets.push(modulator.detune);
        parts.detune.push(modulator.detune);
        // FM amount routes add index x modulator frequency.
        parts.fm.push({ param: modGain.gain, perUnit: frequency * ratio });
      }

      source.node.start(now);
      sources.push(source.node);
    }
  });

  // Where level routes can sit (a source's connection into the mix), and
  // the noise filter's tuning, filled in as the sources are made.
  const levelPoints = {};
  const noiseColorParams = [];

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
    modalGain.connect(sourceBus);
    levelPoints.object = { from: modalGain, to: sourceBus };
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
    // Its own fade, down 40 dB at noiseDecay seconds (a snare's rattle
    // shorter than its note, a kick's click).
    if (noiseDecay > 0) noiseGain.gain.setTargetAtTime(0, now + 0.0005, noiseDecay / 4.6);
    configureNoiseToneFilter(noiseTone, sound, now);

    noiseSource.connect(noiseGain);
    noiseGain.connect(noiseTone);
    noiseTone.connect(sourceBus);
    levelPoints.noise = { from: noiseTone, to: sourceBus };
    noiseColorParams.push(noiseTone.detune);
    noiseSource.start(now, Math.random() * 2.2);

    sources.push(noiseSource);
    nodes.push(noiseGain, noiseTone);
  }

  // The snap is part of the noise: it plays only while noise is on, and
  // goes in with the sources, so the amp envelope, velocity and the input
  // level shape it like everything else.
  if (effectiveNoiseLevel > 0) {
    addCrispPercussionTransient({
      audioContext,
      now,
      type: noiseSnap,
      destination: sourceBus,
      sources,
      nodes,
    });
  }

  Object.entries(oscParts).forEach(([id, parts]) => {
    if (!String(id).startsWith("sample")) levelPoints[`osc${id}.level`] = { from: parts.gain, to: sourceBus };
  });
  if (sampleBus) levelPoints.sample = { from: sampleBus, to: sourceBus };
  const routedTargets = new Set(modulation.routes.map((route) => route.target));

  // The post-filter stages that routes can move are made now, and wired in
  // after drive below: the tone filter (also made just to be moved),
  // ring mod and bitcrush, each with wet and dry gains when its mix is routed.
  // Tone is a lowpass that opens fully at its top (20 kHz), where it's left
  // out; below that it's always there, so it opens smoothly.
  const toneFilter = driveOn && (toneCutoff < 20000 || toneResonance > 0 || routedTargets.has("tone")) ? audioContext.createBiquadFilter() : null;
  if (toneFilter) {
    toneFilter.type = "lowpass";
    toneFilter.frequency.setValueAtTime(clamp(toneCutoff, 200, 20000), now);
    toneFilter.Q.setValueAtTime(resonanceToNative("lowpass", toneResonance), now);
  }
  const crusher = effectiveBitcrushAmount > 0.001 ? createBitcrusher(audioContext, bitcrushBits, effectiveBitcrushAmount, keytrackHz) : null;
  const crushMix = crusher && routedTargets.has("crush") ? { wet: audioContext.createGain(), dry: audioContext.createGain() } : null;
  if (crushMix) {
    crushMix.wet.gain.setValueAtTime(1, now);
    crushMix.dry.gain.setValueAtTime(0, now);
  }
  const ringMix =
    effectiveRingModMix > 0.001 ? { wet: audioContext.createGain(), dry: audioContext.createGain(), osc: audioContext.createOscillator(), multiply: audioContext.createGain() } : null;
  if (ringMix) {
    ringMix.wet.gain.setValueAtTime(effectiveRingModMix, now);
    ringMix.dry.gain.setValueAtTime(1 - effectiveRingModMix, now);
    ringMix.osc.type = "sine";
    // A multiple of the note, so the sidebands land on its harmonics.
    ringMix.osc.frequency.setValueAtTime(clamp(ringModRatio ?? 0.5, 0.5, 8) * keytrackHz, now);
    ringMix.multiply.gain.setValueAtTime(0, now);
    ringMix.osc.connect(ringMix.multiply.gain);
    ringMix.osc.start(now);
    sources.push(ringMix.osc);
  }
  nodes.push(...[toneFilter, crusher, crushMix?.wet, crushMix?.dry, ringMix?.wet, ringMix?.dry, ringMix?.multiply].filter(Boolean));

  const oscTargets = {};
  Object.entries(oscParts).forEach(([id, parts]) => {
    oscTargets[`osc${id}.pitch`] = parts.detune;
    oscTargets[`osc${id}.pan`] = parts.pan;
    oscTargets[`osc${id}.position`] = parts.position;
    oscTargets[`osc${id}.fm`] = parts.fm;
  });

  const voicePanner = audioContext.createStereoPanner();
  const modulationNodes = buildModulation(audioContext, modulation, {
    now,
    tempo: tempo || 120,
    tempoEpoch,
    velocity,
    baseFrequency,
    filterCutoff,
    targets: {
      pitch: detuneTargets,
      filter: filterStage1.detuneParams,
      filterHz: filterStage1.frequencyParams,
      comb: filterStage1.combDelay ? { param: filterStage1.combDelay.delayTime, delay: 1 / getCombFrequency(filterCutoff, baseFrequency) } : null,
      filter2: filterStage2?.detuneParams ?? [],
      filter2Hz: filterStage2?.frequencyParams ?? [],
      res1: filterStage1.qParams,
      res2: filterStage2?.qParams ?? [],
      pan: [voicePanner.pan],
      position: positionTargets,
      tone: toneFilter ? [toneFilter.detune] : [],
      noiseColor: noiseColorParams,
      ...oscTargets,
      levels: levelPoints,
      mixes: {
        ...(crushMix ? { crush: { wet: crushMix.wet.gain, dry: crushMix.dry.gain, mix: 1 } } : {}),
        ...(ringMix ? { ring: { wet: ringMix.wet.gain, dry: ringMix.dry.gain, mix: effectiveRingModMix } } : {}),
      },
    },
  });
  sources.push(...modulationNodes.sources);
  nodes.push(...modulationNodes.nodes);
  const ampMods = modulationNodes.ampNodes;
  const driveMods = modulationNodes.driveNodes;
  // Level routes sit in their source's connection into the mix.
  Object.entries(modulationNodes.levelStages).forEach(([id, stages]) => {
    const point = levelPoints[id];
    if (!point || stages.length === 0) return;
    point.from.disconnect(point.to);
    connectChain([point.from, ...stages, point.to]);
  });

  // --- Wiring: envelope -> (filter drive) -> filter stage(s) -> drive -> effects.
  connectChain([ampGain, ...ampMods, patchGain]);

  // Drive stage after the filter (plus a DC blocker for asymmetric curves).
  // Skipped when there is no drive and nothing modulates it: at 0 every
  // type is clean (the curves aren't neutral there, so they aren't run).
  const driveActive = driveOn && (drive > 0.02 || driveMods.length > 0);
  function addDrive(input) {
    connectChain([input, ...driveMods]);
    let output = driveMods.length > 0 ? driveMods[driveMods.length - 1] : input;
    if (!driveActive) return output;
    const driveNode = audioContext.createWaveShaper();
    driveNode.curve = createDriveCurve(drive, distortionType);
    driveNode.oversample = "4x";
    output.connect(driveNode);
    output = driveNode;
    nodes.push(driveNode);
    // DC blocker (asymmetric curves push the signal off centre).
    const dcBlocker = audioContext.createBiquadFilter();
    dcBlocker.type = "highpass";
    dcBlocker.frequency.setValueAtTime(12, now);
    dcBlocker.Q.setValueAtTime(0.707, now);
    output.connect(dcBlocker);
    output = dcBlocker;
    nodes.push(dcBlocker);
    return output;
  }
  let filterInput = patchGain;
  if (driveOn && (filterDrive || 0) > 0.001) {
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

  signal = addDrive(filterOut);
  const driveOut = signal;

  // dry + wet, summed into a new node, from the prepared gains.
  const blend = (dry, wetChainEnd, wetIn) => {
    const sum = audioContext.createGain();
    signal.connect(dry);
    dry.connect(sum);
    signal.connect(wetIn);
    wetChainEnd.connect(sum);
    signal = sum;
    nodes.push(sum);
  };

  if (crusher) {
    if (crushMix) {
      crusher.connect(crushMix.wet);
      blend(crushMix.dry, crushMix.wet, crusher);
    } else {
      stage(crusher);
    }
  }

  if (ringMix) {
    ringMix.multiply.connect(ringMix.wet);
    blend(ringMix.dry, ringMix.wet, ringMix.multiply);
  }

  if (toneFilter) stage(toneFilter);

  // The signal after drive, crush, ring and tone: the end of the note's own
  // processing, before the shared effects.
  const toneOut = signal;
  stage(voicePanner);
  voicePanner.connect(outputLeveler.input);

  // Everything that follows the note besides the oscillators: filter key
  // tracking, the comb's tuning, the key track source, the ring mod's
  // carrier and the bitcrusher's hold rate (both on the lowest oscillator's
  // pitch). Slides to `nextBaseFrequency` over `glide`, from wherever each
  // is, or from `fromFrequency` when given (a mono glide's last note).
  function moveNoteFollowers(nextBaseFrequency, time, glide, fromFrequency = null) {
    const end = time + Math.max(glide, 0.003);
    const lag = Math.max(glide, 0.003) / 3;
    const keytrackParams = [...filterStage1.keytrackParams, ...(filterStage2?.keytrackParams ?? [])];
    const octavesAt = (frequency) => Math.log2(frequency / keytrackReferenceHz);
    const ringAt = (frequency) => Math.max(1, clamp(ringModRatio ?? 0.5, 0.5, 8) * frequency * 2 ** lowestOctave);
    if (fromFrequency) {
      keytrackParams.forEach(({ param, centsPerOctave }) => param.setValueAtTime(centsPerOctave * octavesAt(fromFrequency), time));
      [filterStage1, filterStage2].forEach((stage) => stage?.combDelay?.delayTime.setValueAtTime(1 / getCombFrequency(filterCutoff, fromFrequency), time));
      modulationNodes.keytrack?.offset.setValueAtTime(getKeytrackValue(fromFrequency), time);
    }
    keytrackParams.forEach(({ param, centsPerOctave }) => param.setTargetAtTime(centsPerOctave * octavesAt(nextBaseFrequency), time, lag));
    [filterStage1, filterStage2].forEach((stage) => stage?.combDelay?.delayTime.setTargetAtTime(1 / getCombFrequency(filterCutoff, nextBaseFrequency), time, lag));
    modulationNodes.keytrack?.offset.setTargetAtTime(getKeytrackValue(nextBaseFrequency), time, lag);
    if (ringMix) {
      const carrier = ringMix.osc.frequency;
      carrier.cancelScheduledValues(time);
      carrier.setValueAtTime(fromFrequency ? ringAt(fromFrequency) : Math.max(1, carrier.value), time);
      carrier.exponentialRampToValueAtTime(ringAt(nextBaseFrequency), end);
    }
    crusher?.port?.postMessage({ holdRate: getKeytrackedHoldRate(audioContext.sampleRate, clamp(effectiveBitcrushAmount, 0, 1), nextBaseFrequency * 2 ** lowestOctave) });
  }

  // Slide this voice to a new note (legato, and mono notes coming back).
  function setPitch(nextBaseFrequency, time, glide) {
    const end = time + Math.max(glide, 0.003);
    pitchTargets.forEach(({ param, ratio }) => {
      if (ratio <= 0) return;
      param.cancelScheduledValues(time);
      param.setValueAtTime(Math.max(1, param.value), time);
      param.exponentialRampToValueAtTime(Math.max(1, nextBaseFrequency * ratio), end);
    });
    moveNoteFollowers(nextBaseFrequency, time, glide);
  }

  // A mono glide: the oscillators already slide from the last note (see
  // `gliding` above); everything else that follows the note slides with them.
  if (gliding) moveNoteFollowers(baseFrequency, now, glideTime, glideFrom);

  // A tape stop: every pitch slides down `octaves` over `seconds` from
  // wherever it is (for cutting a sound off when another replaces it).
  function pitchDrop(time, seconds, octaves = 3) {
    const factor = 2 ** -octaves;
    pitchTargets.forEach(({ param, ratio }) => {
      if (ratio <= 0) return;
      const current = Math.max(1, param.value);
      if (typeof param.cancelAndHoldAtTime === "function") param.cancelAndHoldAtTime(time);
      else param.cancelScheduledValues(time);
      param.setValueAtTime(current, time);
      param.exponentialRampToValueAtTime(Math.max(1, current * factor), time + seconds);
    });
  }

  // Envelope release, run alongside the amp release.
  function releaseFilter(time) {
    modulationNodes.release(time);
  }

  // Points along the chain the math panel listens to.
  const taps = { source: sourceBus, envelope: patchGain, filter: filterOut, drive: driveOut, tone: toneOut };
  return { sources, lfos, lfoGains, nodes: [...nodes, sourceBus], ampGain, outputNode: outputLeveler.output, setPitch, pitchDrop, releaseFilter, taps };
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
