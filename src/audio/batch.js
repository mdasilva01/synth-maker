// Renders patches offline, silently, through the real engine: the batch
// renderer for anything that hears sounds with no one at the keys (the
// sound check-up, judges, a search over candidates).
//
// Each patch plays a phrase (lib/phrases.js) at a level evened out like a
// live note (its loudness calibration), with the same signal path as live
// playing: voice -> shared effects -> master (OTT).

import { buildVoice, createEffectsBus, createMasterBus, getEffectsSettings, releaseVoiceAt, voiceOutputGain } from "./engine.js";
import { loadWorklets } from "./worklets.js";
import { measureSoundCalibration } from "./render.js";
import { getCalibratedGain } from "./loudness.js";
import { clamp } from "../lib/helpers.js";
import { divisionSeconds } from "../lib/modulation.js";
import { patchPlayback, patchToSound } from "../lib/patchSound.js";
import { phraseNotes, typePhrase } from "../lib/phrases.js";

export const batchSampleRate = 44100;
const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

/**
 * One patch, rendered.
 *
 * @param patch A patch (the app's fields; lib/patchFile.js readPatch gives one from a file).
 * @param options.phrase What it plays (default: its Type's phrase).
 * @param options.tempo The BPM, for synced settings.
 * @param options.calibrate Level it like a live note (default true). Off is
 *   faster; levels then differ from sound to sound as the patch makes them.
 * @param options.maxSeconds The longest a render runs (tails are cut there).
 * @returns { buffer, notes, phraseEnd, releaseSeconds, duration, ms: { calibration, render } }
 *   notes: each note's { at, hold, frequency, velocity, chord }.
 */
export async function renderPatch(patch, { phrase = typePhrase(patch.synthType), tempo = 120, calibrate = true, maxSeconds = 12 } = {}) {
  const sound = { ...patchToSound(patch, { tempo }), tempoEpoch: 0 };
  const playback = patchPlayback(patch);

  const started = now();
  const calibration = calibrate ? await measureSoundCalibration(sound, { weighting: "k" }) : null;
  const calibrated = now();

  // A note set to a length (not "key") plays at least that long.
  const minHold = sound.noteLength && sound.noteLength !== "key" ? divisionSeconds(sound.noteLength, tempo) : 0;
  const notes = phraseNotes(phrase).map((note) => ({ ...note, hold: Math.max(note.length, minHold) }));
  const releaseSeconds = playback.releaseSeconds;
  const phraseEnd = Math.max(...notes.map((note) => note.at + note.hold));
  // Long enough for the release, the reverb and the echoes to ring out.
  let tail = 0.4;
  if (sound.reverbEnabled && sound.reverbMix > 0.001) tail = Math.max(tail, clamp(sound.reverbDecay, 0.2, 6) + 0.2);
  if (sound.delayEnabled && sound.delayMix > 0.001) tail = Math.max(tail, 1.5);
  const duration = clamp(phraseEnd + releaseSeconds + tail, 1, maxSeconds);

  const context = new OfflineAudioContext(2, Math.ceil(duration * batchSampleRate), batchSampleRate);
  await loadWorklets(context).catch(() => {});
  const master = createMasterBus(context, context.destination, playback.master);
  const effects = createEffectsBus(context, master.input, getEffectsSettings(sound));
  // Mono and legato: each note releases the last and glides from it (as a
  // played run does; overlapping legato slides aren't rendered).
  const mono = playback.voiceMode !== "poly" && sound.noteLength === "key";
  let last = null;
  for (const note of notes) {
    const glideFrom = mono && last && playback.glideTime > 0 ? last.frequency : null;
    const voice = buildVoice(context, sound, {
      baseFrequency: note.frequency,
      now: note.at,
      destination: effects.input,
      outputGain: (voiceOutputGain * (calibration ? getCalibratedGain(calibration, note.frequency) : 1)) / Math.sqrt(note.chord),
      glideFrom,
      glideTime: glideFrom ? playback.glideTime : 0,
      velocity: note.velocity,
    });
    releaseVoiceAt(voice, note.at + note.hold, releaseSeconds);
    last = note;
  }
  const buffer = await context.startRendering();
  const done = now();
  return { buffer, notes, phraseEnd, releaseSeconds, duration, ms: { calibration: calibrated - started, render: done - calibrated } };
}

/**
 * Many patches, a few at a time. Running several at once barely helps (the
 * browser renders offline contexts one after another: about 150 ms for a
 * one-note audition, December 2026), but keeps the next render ready while
 * one is measured; more only hold memory.
 *
 * @param patches Patches, or { patch, phrase } items for a phrase per patch.
 * @param options.concurrency How many render at once.
 * @param options.onResult (result, index) as each finishes, e.g. to measure
 *   it and let the audio go, so a big batch doesn't keep every buffer.
 * @param options.onProgress (done, total).
 * Other options pass to renderPatch.
 * @returns The results in order (whatever onResult returns, if given).
 */
export async function renderBatch(patches, { concurrency = 3, onResult, onProgress, ...options } = {}) {
  const results = new Array(patches.length);
  let next = 0;
  let done = 0;
  async function worker() {
    while (next < patches.length) {
      const index = next++;
      const item = patches[index];
      const { patch, phrase } = item.patch ? item : { patch: item };
      const result = await renderPatch(patch, { ...options, ...(phrase ? { phrase } : {}) });
      results[index] = onResult ? await onResult(result, index) : result;
      onProgress?.(++done, patches.length);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, patches.length) }, worker));
  return results;
}
