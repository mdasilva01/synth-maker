// Offline rendering of a single note from any `sound`, for sample export and
// loudness calibration.
import {
  buildVoice,
  calibrationMidiNotes,
  createEffectsBus,
  createMasterBus,
  getCalibrationCorrectionDb,
  getEffectsSettings,
  loadBitcrusherModule,
  measureGatedRmsDb,
  measureLoudnessDb,
  releaseVoiceAt,
  voiceOutputGain,
} from "./engine.js";
import { normalizeAudioBuffer } from "./wav.js";

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function midiToFrequency(midi) {
  return 440 * 2 ** ((midi - 69) / 12);
}

// Measurement (`measure`) reads the raw voice level: no master bus, unity
// gain, the note held for the whole render, and no normalization.
// `noteOff`: when the key is let go, in seconds; null holds it to the end
// (for samples a sampler loops while the key is down).
export async function renderSound(sound, { baseFrequency, durationSeconds = 2.5, measure = false, master = {}, perVoiceCompressor = true, light = false, noteOff = 0.7 }) {
  const sampleRate = 44100;
  const audioContext = new OfflineAudioContext(2, Math.ceil(sampleRate * durationSeconds), sampleRate);
  await loadBitcrusherModule(audioContext).catch(() => {});

  // Same signal path as live notes: voice -> shared effects -> master.
  const output = measure ? audioContext.destination : createMasterBus(audioContext, audioContext.destination, master).input;
  const effects = createEffectsBus(audioContext, output, getEffectsSettings(sound), { leveler: perVoiceCompressor });
  // Notes play at their live output gain so the shared leveler sees the same
  // level it does live; measurements scale back to unity afterwards.
  const voice = buildVoice(audioContext, sound, {
    baseFrequency,
    now: 0,
    destination: effects.input,
    outputGain: voiceOutputGain,
    perVoiceCompressor,
    light,
    sharedEffects: true,
  });

  // Exports release at `noteOff` exactly as a live note does (amp, filter
  // and modulation envelopes together). Measurements hold the note.
  if (!measure && noteOff != null) releaseVoiceAt(voice, noteOff, clamp(sound.release, 0.045, 2.5));

  [...voice.sources, ...voice.lfos].forEach((source) => {
    try {
      source.stop(durationSeconds);
    } catch {
      // The percussion transient has already scheduled its own stop.
    }
  });

  const rendered = await audioContext.startRendering();
  return measure ? rendered : normalizeAudioBuffer(rendered);
}

// Per-pitch loudness corrections for a sound (see getCalibratedGain).
// `weighting: "k"` measures loudness as heard (see measureLoudnessDb);
// "rms" is the plain signal level.
export async function measureSoundCalibration(sound, { perVoiceCompressor = true, light = false, weighting = "rms" } = {}) {
  // Long enough to reach the sustain stage, short enough to stay cheap.
  const durationSeconds = clamp(Math.max(sound.attack, 0.006) + sound.decay + 0.35, 0.5, 1.6);
  const calibration = [];

  for (const midi of calibrationMidiNotes) {
    const rendered = await renderSound(sound, { baseFrequency: midiToFrequency(midi), durationSeconds, measure: true, perVoiceCompressor, light });
    const measured = weighting === "k" ? measureLoudnessDb(rendered) : measureGatedRmsDb(rendered);
    // Rendered at the live output gain; read as if at unity, as before.
    calibration.push({ midi, db: getCalibrationCorrectionDb(measured === null ? null : measured - 20 * Math.log10(voiceOutputGain)) });
  }

  return calibration;
}

// One note through the real engine with every stage recorded: one channel per
// tap (source mix, envelope, filter, drive, tone; see buildVoice's `taps`),
// each mixed to mono. For the math panel. The note is held until `noteOff`.
export const stageTapIds = ["source", "envelope", "filter", "drive", "tone"];

export async function renderStageTaps(sound, { baseFrequency, durationSeconds = 1.8, noteOff = 0.8, velocity = 1 }) {
  const sampleRate = 44100;
  const audioContext = new OfflineAudioContext(stageTapIds.length, Math.ceil(sampleRate * durationSeconds), sampleRate);
  await loadBitcrusherModule(audioContext).catch(() => {});

  // The voice's own output goes nowhere; only the taps are recorded.
  const sink = audioContext.createGain();
  const voice = buildVoice(audioContext, sound, { baseFrequency, now: 0, destination: sink, outputGain: 1, velocity, sharedEffects: true, perVoiceCompressor: false });
  const merger = audioContext.createChannelMerger(stageTapIds.length);
  stageTapIds.forEach((id, index) => {
    const mono = audioContext.createGain();
    mono.channelCount = 1;
    mono.channelCountMode = "explicit";
    mono.channelInterpretation = "speakers";
    voice.taps[id].connect(mono);
    mono.connect(merger, 0, index);
  });
  // One stage per channel, kept apart (no speaker up/down-mixing).
  audioContext.destination.channelInterpretation = "discrete";
  merger.connect(audioContext.destination);
  releaseVoiceAt(voice, noteOff, clamp(sound.release, 0.045, 2.5));

  const rendered = await audioContext.startRendering();
  return Object.fromEntries(stageTapIds.map((id, index) => [id, rendered.getChannelData(index)]));
}
