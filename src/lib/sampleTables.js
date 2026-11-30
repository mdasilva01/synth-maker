// The sampler: a recording (a file you load, or the synth resampled) turned
// into a wavetable. You pick a region and a number of frames; that many
// snapshots are taken evenly across the region and each becomes one
// single-cycle frame. Position then moves through the recording at any
// pitch, and everything that works on a Table oscillator works on it.
//
// Three ways to cut a snapshot into a frame:
//   pitch     find the sound's pitch and take exactly one cycle: clean, tonal
//   chunk     take the same number of samples every time: gritty, works on
//             anything (drums, noise)
//   spectral  keep only that moment's tone colour (its spectrum's shape):
//             smooth and vowel-like
//
// The audio itself lives here, in memory, by id: it is never put in the
// patch. Saving writes it beside the patch in a zip (see App).
import { hasTable, registerTable } from "./wavetables.js";
import { inRange, ranges } from "./ranges.js";
import { clamp } from "./helpers.js";

export const maxFileSeconds = 60;
export const maxRegionSeconds = 20;
export const minRegionSeconds = 0.02;
export const defaultFrames = 64;
export const maxFrames = 128;
export const minFrames = 2;

export const cutMethods = [
  ["pitch", "Pitch"],
  ["chunk", "Chunk"],
  ["spectral", "Spectral"],
];
export const channelModes = [
  ["mono", "Mono"],
  ["left", "Left"],
  ["right", "Right"],
  ["stereo", "Stereo"],
];

// The sampler's settings in a patch. `sampleId` names audio held in memory;
// `sampleName` and `sampleSeconds` describe it when it isn't loaded.
export function createDefaultSample() {
  return {
    enabled: false,
    sampleId: null,
    sampleName: "",
    sampleSeconds: 0,
    start: 0,
    end: 0,
    frames: defaultFrames,
    method: "pitch",
    channel: "mono",
    reverse: false,
    normalize: true,
    level: 0.7,
    position: 0,
    octave: 0,
  };
}

const finite = (value, fallback) => (Number.isFinite(Number(value)) ? Number(value) : fallback);

export function sanitizeSample(raw) {
  const base = createDefaultSample();
  if (!raw || typeof raw !== "object") return base;
  const seconds = Math.max(0, finite(raw.sampleSeconds, 0));
  const start = clamp(finite(raw.start, 0), 0, seconds);
  return {
    enabled: Boolean(raw.enabled),
    sampleId: typeof raw.sampleId === "string" ? raw.sampleId : null,
    sampleName: typeof raw.sampleName === "string" ? raw.sampleName.slice(0, 80) : "",
    sampleSeconds: seconds,
    start,
    end: clamp(finite(raw.end, seconds), start, Math.min(seconds, start + maxRegionSeconds)),
    frames: Math.round(clamp(finite(raw.frames, defaultFrames), minFrames, maxFrames)),
    method: cutMethods.some(([id]) => id === raw.method) ? raw.method : base.method,
    channel: channelModes.some(([id]) => id === raw.channel) ? raw.channel : base.channel,
    reverse: Boolean(raw.reverse),
    normalize: raw.normalize !== false,
    level: inRange(ranges.sample.level, raw.level, base.level),
    position: inRange(ranges.sample.position, raw.position, 0),
    octave: inRange(ranges.sample.octave, raw.octave, 0),
  };
}

// --- The audio ------------------------------------------------------------------

const samples = new Map();
let nextSampleNumber = 1;

// Keeps a recording ({ channels: Float32Array[], sampleRate }), cut to the
// maximum length, and returns its id. Mono or stereo; more channels keep
// the first two.
export function addSample({ channels, sampleRate, name = "Sample" }) {
  const length = Math.min(channels[0].length, Math.round(maxFileSeconds * sampleRate));
  const kept = channels.slice(0, 2).map((channel) => channel.slice(0, length));
  const id = `s${Date.now().toString(36)}${(nextSampleNumber++).toString(36)}`;
  samples.set(id, { id, name, sampleRate, channels: kept, seconds: length / sampleRate });
  return id;
}

export function getSample(id) {
  return id ? samples.get(id) ?? null : null;
}

// Decodes a file (anything the browser can play) into a kept recording.
export async function loadSampleFile(file, audioContext) {
  const buffer = await audioContext.decodeAudioData(await file.arrayBuffer());
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
  const name = file.name.replace(/\.[^.]+$/, "") || "Sample";
  return addSample({ channels, sampleRate: buffer.sampleRate, name });
}

// The audible part of a recording: from the first to the last moment above
// a quiet threshold (-50 dB of its peak), in seconds.
export function findAudibleRegion(sample) {
  const mono = mixDown(sample.channels);
  let peak = 0;
  for (let i = 0; i < mono.length; i++) peak = Math.max(peak, Math.abs(mono[i]));
  const threshold = Math.max(peak * 0.003, 1e-5);
  let first = 0;
  let last = mono.length - 1;
  while (first < mono.length && Math.abs(mono[first]) < threshold) first++;
  while (last > first && Math.abs(mono[last]) < threshold) last--;
  if (first >= last) return { start: 0, end: sample.seconds };
  return { start: first / sample.sampleRate, end: Math.min(sample.seconds, (last + 1) / sample.sampleRate) };
}

function mixDown(channels) {
  if (channels.length === 1) return channels[0];
  const mono = new Float32Array(channels[0].length);
  for (let i = 0; i < mono.length; i++) mono[i] = (channels[0][i] + channels[1][i]) / 2;
  return mono;
}

// The channels a setting plays: one table, or two for stereo.
function sourceChannels(sample, channel) {
  const [left, right = left] = sample.channels;
  if (channel === "left") return [left];
  if (channel === "right") return [right];
  if (channel === "stereo" && sample.channels.length > 1) return [left, right];
  return [mixDown(sample.channels)];
}

// A small peak overview of the recording for drawing: [min, max] pairs.
const overviewCache = new Map();
export function getSampleOverview(id, points = 400) {
  const sample = getSample(id);
  if (!sample) return null;
  const key = `${id}|${points}`;
  if (!overviewCache.has(key)) {
    const mono = mixDown(sample.channels);
    const per = mono.length / points;
    const mins = new Float32Array(points);
    const maxs = new Float32Array(points);
    for (let p = 0; p < points; p++) {
      let lo = 0;
      let hi = 0;
      const from = Math.floor(p * per);
      const to = Math.max(from + 1, Math.floor((p + 1) * per));
      for (let i = from; i < to && i < mono.length; i++) {
        lo = Math.min(lo, mono[i]);
        hi = Math.max(hi, mono[i]);
      }
      mins[p] = lo;
      maxs[p] = hi;
    }
    overviewCache.set(key, { mins, maxs });
  }
  return overviewCache.get(key);
}

// --- Building the tables -----------------------------------------------------------

function settingsKey(settings) {
  const { sampleId, start, end, frames, method, channel, reverse, normalize } = settings;
  return [sampleId, start.toFixed(4), end.toFixed(4), frames, method, channel, reverse ? 1 : 0, normalize ? 1 : 0].join("|");
}

// The table ids a sampler setting plays (one, or two for stereo), without
// building anything. Empty when its audio isn't loaded.
export function getSampleTableIds(settings) {
  const sample = getSample(settings?.sampleId);
  if (!sample) return [];
  const sides = settings.channel === "stereo" && sample.channels.length > 1 ? ["L", "R"] : ["M"];
  const key = settingsKey(settings);
  return sides.map((side) => `sample:${key}|${side}`);
}

// Builds (or reuses) the tables for a setting and registers them for the
// engine. Resolves to their ids, or [] when the audio isn't loaded. The
// work runs in a background worker (lib/sampleCut.worker.js) so the page
// keeps moving; only the region, with a margin, is sent to it.
const pending = new Map();
const detectedPitch = new Map();
let worker = null;
let nextJob = 1;
const jobs = new Map();

function getWorker() {
  if (worker === null) {
    try {
      worker = new Worker(new URL("./sampleCut.worker.js", import.meta.url), { type: "module" });
      worker.onmessage = ({ data }) => {
        const job = jobs.get(data.job);
        jobs.delete(data.job);
        if (data.error) job?.reject(new Error(data.error));
        else job?.resolve(data);
      };
    } catch {
      worker = false;
    }
  }
  return worker || null;
}

export function buildSampleTables(settings) {
  const sample = getSample(settings?.sampleId);
  if (!sample) return Promise.resolve([]);
  const ids = getSampleTableIds(settings);
  if (ids.every(hasTable)) return Promise.resolve(ids);
  const key = settingsKey(settings);
  if (pending.has(key)) return pending.get(key);

  const { sampleRate } = sample;
  const margin = 4200;
  const from = Math.floor(clamp(settings.start, 0, sample.seconds) * sampleRate);
  const to = Math.max(from + 1, Math.floor(clamp(settings.end, 0, sample.seconds) * sampleRate));
  const sliceFrom = Math.max(0, from - margin);
  const sliceTo = Math.min(sample.channels[0].length, to + margin);
  const request = {
    ids,
    channels: sourceChannels(sample, settings.channel).map((channel) => channel.slice(sliceFrom, sliceTo)),
    sampleRate,
    from: from - sliceFrom,
    to: to - sliceFrom,
    frames: Math.round(clamp(settings.frames, minFrames, maxFrames)),
    method: settings.method,
    reverse: settings.reverse,
    normalize: settings.normalize,
  };

  const finish = ({ tables, pitchHz }) => {
    tables.forEach(registerTable);
    detectedPitch.set(key, pitchHz);
    pending.delete(key);
    return ids;
  };
  const target = getWorker();
  const promise = target
    ? new Promise((resolve, reject) => {
        const job = nextJob++;
        jobs.set(job, { resolve, reject });
        target.postMessage({ job, ...request }, request.channels.map((channel) => channel.buffer));
      }).then(finish)
    : import("./sampleCut.js").then(({ cutTables }) => finish(cutTables(request)));
  pending.set(key, promise.catch((error) => {
    pending.delete(key);
    throw error;
  }));
  return pending.get(key);
}

// The pitch the Pitch cut found for a built setting: Hz, 0 for none, or
// null when it isn't a pitch cut or hasn't been built yet.
export function getDetectedPitch(settings) {
  if (settings?.method !== "pitch") return null;
  return detectedPitch.has(settingsKey(settings)) ? detectedPitch.get(settingsKey(settings)) : null;
}

// A recording as channels and rate, for saving it as a wav.
export function getSampleAudio(id) {
  const sample = getSample(id);
  return sample ? { channels: sample.channels, sampleRate: sample.sampleRate, name: sample.name } : null;
}
