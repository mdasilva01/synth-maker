// A sound turned into a multisampled instrument: one recording every third
// key across the piano (A0 to C8, 30 in all), each covering its own key and
// the ones either side. The whole MIDI range plays: the lowest and highest
// recordings stretch to the ends.
//
// Sounds that hold (amp sustain above zero) are recorded with the key held,
// past the attack and decay, and given a seamless loop, so in a sampler the
// note lasts as long as the key is down; the sampler's own release ends it.
// Sounds that die away by themselves (drums, plucks) are recorded whole,
// tails and all, and play once.

import { clamp } from "../lib/helpers.js";
import { divisionSeconds } from "../lib/modulation.js";
import { midiToFrequency } from "../lib/notes.js";

export const exportRootNotes = Array.from({ length: 30 }, (_, i) => 21 + i * 3);

// Each recording's key range: its own key and one either side; the ends
// reach to MIDI 0 and 127.
export function zoneKeyRange(root) {
  const first = exportRootNotes[0];
  const last = exportRootNotes[exportRootNotes.length - 1];
  return { lo: root === first ? 0 : root - 1, hi: root === last ? 127 : root + 1 };
}

// Whether the sound holds while the key is down.
export function sustains(sound) {
  return sound.sustain > 0.02 && !fixedSeconds(sound);
}

const loopSeconds = 1.2;
const crossfadeSeconds = 0.12;
// Samples kept after the loop's end (copies of those after its start), so a
// sampler interpolating across the jump reads the right values. The
// SoundFont spec asks for at least 8.
export const loopGuard = 32;

// A loop length (in samples) close to `loopSeconds` that holds a whole
// number of cycles of the note as nearly as whole samples allow, so the
// pitch doesn't wobble at the jump.
function loopLength(frequency, sampleRate) {
  const period = sampleRate / frequency;
  let best = Math.round(loopSeconds * sampleRate);
  let bestError = Infinity;
  for (let cycles = Math.max(1, Math.round(loopSeconds * frequency * 0.8)); cycles <= Math.round(loopSeconds * frequency * 1.2) + 1; cycles++) {
    const exact = cycles * period;
    const error = Math.abs(exact - Math.round(exact)) / cycles;
    if (error < bestError) {
      bestError = error;
      best = Math.round(exact);
    }
  }
  return best;
}

// A fixed note length (see noteLengths), in seconds at the sound's tempo;
// 0 when the note follows the key.
function fixedSeconds(sound) {
  return sound.noteLength && sound.noteLength !== "key" ? divisionSeconds(sound.noteLength, sound.tempo) : 0;
}

// How long a sound that plays once needs: attack and decay, then any reverb
// or delay tail.
function oneShotSeconds(sound) {
  let tail = 0.3;
  // A note with a Length is recorded as a tap: its length, then its release.
  const fixed = fixedSeconds(sound);
  if (fixed) tail += clamp(sound.release, 0.045, 2.5);
  if (sound.effectsEnabled !== false) {
    if (sound.reverbEnabled && sound.reverbMix > 0) tail = Math.max(tail, sound.reverbDecay * 1.2);
    if (sound.delayEnabled && sound.delayMix > 0) tail = Math.max(tail, 0.5 + sound.delayFeedback * 4);
  }
  const body = fixed || Math.max(sound.attack, 0.001) + sound.decay;
  return clamp(body + tail, 0.3, fixed ? 24 : 8);
}

// Where the held part of a sustaining sound starts: once the attack and
// decay are over and things have settled.
function loopStartSeconds(sound) {
  return clamp(Math.max(sound.attack, 0.001) + sound.decay + 0.35, crossfadeSeconds + 0.1, 3);
}

// Blends the end of the loop into what comes just before its start, so the
// jump from end back to start lands on matching sound, then copies what
// follows the start to after the end (`loopGuard`).
export function makeLoop(channels, start, end, sampleRate = 44100) {
  const fade = Math.min(Math.round(crossfadeSeconds * sampleRate), Math.floor((end - start) / 3), start);
  channels.forEach((data) => {
    for (let i = 0; i < fade; i++) {
      const t = (i + 1) / fade;
      // Equal power: the two sides are only partly alike (chorus, LFOs).
      const into = Math.sin((t * Math.PI) / 2);
      const out = Math.cos((t * Math.PI) / 2);
      data[end - fade + i] = data[end - fade + i] * out + data[start - fade + i] * into;
    }
    for (let i = 0; i < loopGuard; i++) data[end + i] = data[start + i];
  });
}

// Silence at the end of a one-shot recording is cut (with a 10 ms fade).
function trimSilence(channels, sampleRate) {
  const floor = 10 ** (-70 / 20);
  let last = 0;
  channels.forEach((data) => {
    for (let i = data.length - 1; i > last; i--) {
      if (Math.abs(data[i]) > floor) {
        last = i;
        break;
      }
    }
  });
  const length = Math.min(channels[0].length, last + Math.round(0.01 * sampleRate));
  const fade = Math.min(length, Math.round(0.01 * sampleRate));
  return channels.map((data) => {
    const kept = data.slice(0, Math.max(1, length));
    for (let i = 0; i < fade; i++) kept[kept.length - 1 - i] *= i / fade;
    return kept;
  });
}

// Records one zone. `render(frequency, seconds, noteOff)` plays the sound
// offline and returns an AudioBuffer. The result: `channels` (Float32Arrays,
// one or two), the sample rate, and for a looped zone `loop` = { start, end }
// in samples (end: the first sample after the loop).
export async function recordZone(sound, root, render) {
  const frequency = midiToFrequency(root);
  if (!sustains(sound)) {
    const buffer = await render(frequency, oneShotSeconds(sound), fixedSeconds(sound) || null);
    const raw = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
    return { root, sampleRate: buffer.sampleRate, channels: trimSilence(raw, buffer.sampleRate), loop: null };
  }

  const sampleRate = 44100;
  const start = Math.round(loopStartSeconds(sound) * sampleRate);
  const end = start + loopLength(frequency, sampleRate);
  const buffer = await render(frequency, (end + loopGuard + 64) / sampleRate, null);
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c).slice(0, end + loopGuard));
  makeLoop(channels, start, end, buffer.sampleRate);
  return { root, sampleRate: buffer.sampleRate, channels, loop: { start, end } };
}
