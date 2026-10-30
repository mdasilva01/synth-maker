// Offline rendering of a single note from any `sound`, for sample export and
// loudness calibration.
import {
  buildVoice,
  calibrationMidiNotes,
  createMasterBus,
  getCalibrationCorrectionDb,
  loadBitcrusherModule,
  measureGatedRmsDb,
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
export async function renderSound(sound, { baseFrequency, durationSeconds = 2.5, measure = false, master = {}, perVoiceCompressor = true, light = false }) {
  const sampleRate = 44100;
  const audioContext = new OfflineAudioContext(2, Math.ceil(sampleRate * durationSeconds), sampleRate);
  await loadBitcrusherModule(audioContext).catch(() => {});

  const voice = buildVoice(audioContext, sound, {
    baseFrequency,
    now: 0,
    destination: measure ? audioContext.destination : createMasterBus(audioContext, audioContext.destination, master).input,
    outputGain: measure ? 1 : voiceOutputGain,
    perVoiceCompressor,
    light,
  });

  // Exports release after 0.7 s exactly as a live note does (amp, filter
  // and modulation envelopes together). Measurements hold the note.
  if (!measure) releaseVoiceAt(voice, 0.7, clamp(sound.release, 0.045, 2.5));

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
export async function measureSoundCalibration(sound, { perVoiceCompressor = true, light = false } = {}) {
  // Long enough to reach the sustain stage, short enough to stay cheap.
  const durationSeconds = clamp(Math.max(sound.attack, 0.006) + sound.decay + 0.35, 0.5, 1.6);
  const calibration = [];

  for (const midi of calibrationMidiNotes) {
    const rendered = await renderSound(sound, { baseFrequency: midiToFrequency(midi), durationSeconds, measure: true, perVoiceCompressor, light });
    calibration.push({ midi, db: getCalibrationCorrectionDb(measureGatedRmsDb(rendered)) });
  }

  return calibration;
}
