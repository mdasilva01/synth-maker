// Offline rendering of a single note from any `sound`, for sample export and
// loudness calibration.
import {
  buildVoice,
  createEffectsBus,
  createMasterBus,
  getEffectsSettings,
  releaseVoiceAt,
  voiceOutputGain,
} from "./engine.js";
import { loadWorklets } from "./worklets.js";
import { calibrationMidiNotes, getCalibrationCorrectionDb, measureGatedRmsDb, measureMomentaryLoudnessDb } from "./loudness.js";
import { normalizeAudioBuffer } from "./wav.js";
import { clamp } from "../lib/helpers.js";
import { midiToFrequency } from "../lib/notes.js";

// Measurement (`measure`) reads the raw voice level: no master bus, unity
// gain, the note held for the whole render, and no normalization.
// `noteOff`: when the key is let go, in seconds; null holds it to the end
// (for samples a sampler loops while the key is down).
export async function renderSound(sound, { baseFrequency, durationSeconds = 2.5, measure = false, master = {}, leveler = true, noteOff = 0.7 }) {
  const sampleRate = 44100;
  const audioContext = new OfflineAudioContext(2, Math.ceil(sampleRate * durationSeconds), sampleRate);
  await loadWorklets(audioContext).catch(() => {});

  // Same signal path as live notes: voice -> shared effects -> master.
  const output = measure ? audioContext.destination : createMasterBus(audioContext, audioContext.destination, master).input;
  const effects = createEffectsBus(audioContext, output, getEffectsSettings(sound), { leveler });
  // Notes play at their live output gain so the shared leveler sees the same
  // level it does live; measurements scale back to unity afterwards.
  const voice = buildVoice(audioContext, sound, {
    baseFrequency,
    now: 0,
    destination: effects.input,
    outputGain: voiceOutputGain,
  });

  // Exports release at `noteOff` exactly as a live note does (amp, filter
  // and modulation envelopes together). Measurements hold the note.
  if (!measure && noteOff != null) releaseVoiceAt(voice, noteOff, clamp(sound.release, 0.045, 2.5));

  voice.sources.forEach((source) => {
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
// `weighting: "k"` measures loudness as heard (see measureMomentaryLoudnessDb);
// "rms" is the plain signal level. All four pitches render together in one
// offline context, each through its own effects bus into its own pair of
// channels: every offline context starts a worklet thread whose memory the
// browser is slow to give back, so one per sound instead of four. Recent
// results are kept by sound, so going back to a sound measures nothing.
const calibrationCache = new Map();
const maxCachedCalibrations = 48;

export async function measureSoundCalibration(sound, { leveler = true, weighting = "rms" } = {}) {
  const key = `${leveler}|${weighting}|${JSON.stringify(sound)}`;
  const cached = calibrationCache.get(key);
  if (cached) return cached;

  // Long enough to reach the sustain stage, short enough to stay cheap.
  const durationSeconds = clamp(Math.max(sound.attack, 0.006) + sound.decay + 0.35, 0.5, 1.6);
  const sampleRate = 44100;
  const length = Math.ceil(sampleRate * durationSeconds);
  const channels = calibrationMidiNotes.length * 2;
  const audioContext = new OfflineAudioContext(channels, length, sampleRate);
  await loadWorklets(audioContext).catch(() => {});
  audioContext.destination.channelCount = channels;
  audioContext.destination.channelCountMode = "explicit";
  audioContext.destination.channelInterpretation = "discrete";
  const merger = audioContext.createChannelMerger(channels);
  merger.connect(audioContext.destination);

  // Same path as renderSound's measurement: voice -> effects, no master,
  // the note held to the end.
  calibrationMidiNotes.forEach((midi, index) => {
    const out = audioContext.createGain();
    const splitter = audioContext.createChannelSplitter(2);
    out.channelCount = 2;
    out.channelCountMode = "explicit";
    out.connect(splitter);
    splitter.connect(merger, 0, index * 2);
    splitter.connect(merger, 1, index * 2 + 1);
    const effects = createEffectsBus(audioContext, out, getEffectsSettings(sound), { leveler });
    const voice = buildVoice(audioContext, sound, {
      baseFrequency: midiToFrequency(midi),
      now: 0,
      destination: effects.input,
      outputGain: voiceOutputGain,
    });
    voice.sources.forEach((source) => {
      try {
        source.stop(durationSeconds);
      } catch {
        // The percussion transient has already scheduled its own stop.
      }
    });
  });

  const rendered = await audioContext.startRendering();
  const calibration = calibrationMidiNotes.map((midi, index) => {
    const pitch = new AudioBuffer({ length, numberOfChannels: 2, sampleRate });
    pitch.copyToChannel(rendered.getChannelData(index * 2), 0);
    pitch.copyToChannel(rendered.getChannelData(index * 2 + 1), 1);
    const measured = weighting === "k" ? measureMomentaryLoudnessDb(pitch) : measureGatedRmsDb(pitch);
    // Rendered at the live output gain; read as if at unity, as before.
    return { midi, db: getCalibrationCorrectionDb(measured === null ? null : measured - 20 * Math.log10(voiceOutputGain)) };
  });

  if (calibrationCache.size >= maxCachedCalibrations) calibrationCache.delete(calibrationCache.keys().next().value);
  calibrationCache.set(key, calibration);
  return calibration;
}

// One note through the real engine with every stage recorded: one channel per
// tap (source mix, envelope, filter, drive, tone; see buildVoice's `taps`),
// each mixed to mono. For the math panel. The note is held until `noteOff`.
const stageTapIds = ["source", "envelope", "filter", "drive", "tone"];

export async function renderStageTaps(sound, { baseFrequency, durationSeconds = 1.8, noteOff = 0.8, velocity = 1 }) {
  const sampleRate = 44100;
  const audioContext = new OfflineAudioContext(stageTapIds.length, Math.ceil(sampleRate * durationSeconds), sampleRate);
  await loadWorklets(audioContext).catch(() => {});

  // The voice's own output goes nowhere; only the taps are recorded.
  const sink = audioContext.createGain();
  const voice = buildVoice(audioContext, sound, { baseFrequency, now: 0, destination: sink, outputGain: 1, velocity });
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
