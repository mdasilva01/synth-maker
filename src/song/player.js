// Plays and renders songs. Live playback schedules notes on the audio clock a
// little ahead of time (sample-accurate, unlike browser timers); export uses
// the same event list in an OfflineAudioContext.
import { buildVoice, createMasterBus, getCalibratedGain, getSharedReverbImpulse, loadBitcrusherModule, measureGatedRmsDb, releaseVoiceAt, voiceOutputGain } from "../audio/engine.js";
import { playDrum } from "./drums.js";
import { TOTAL_STEPS } from "./generate.js";

const roleVolumeDb = { kick: 0, clap: -3, snare: -3, hat: -9, perc: -10, bass: -2, chords: -7, pad: -9, lead: -5, arp: -9 };
const rolePan = { kick: 0, clap: 0, snare: 0, hat: 0.2, perc: -0.3, bass: 0, chords: -0.1, pad: 0, lead: 0.05, arp: 0.25 };
// How loud each role's part plays in the mix (gated RMS dB through its bus,
// before the master; see measureTrackLevel). Every candidate is trimmed to
// its role's level, so how loud a part plays never depends on which
// instrument it drew.
const roleLevelDb = { kick: -15.5, clap: -23.5, snare: -21.5, hat: -30.5, perc: -30, bass: -18, chords: -21.5, pad: -23, lead: -20.5, arp: -23 };
const maxTrimDb = 12;

export function trimFor(role, measuredDb) {
  if (measuredDb === null) return 1;
  const db = Math.max(-maxTrimDb, Math.min(maxTrimDb, (roleLevelDb[role] ?? -20) - measuredDb));
  return 10 ** (db / 20);
}

// Sidechain pump: how much each role ducks on every kick (scaled by the song's pump).
const duckByRole = { bass: 1, pad: 0.8, chords: 0.55, arp: 0.4, lead: 0.25 };
const maxVoicesPerTrack = 16;
const lookaheadSeconds = 0.15;
const tailSeconds = 3;

function midiToFrequency(midi) {
  return 440 * 2 ** ((midi - 69) / 12);
}

export function stepSeconds(bpm) {
  return 60 / bpm / 4;
}

export function loopSeconds(bpm) {
  return stepSeconds(bpm) * TOTAL_STEPS;
}

// Every note of one pass, in time order, with swing, chord-stack gain, and
// bass glides resolved.
function buildEvents(song, entries) {
  const step = stepSeconds(song.bpm);
  const events = [];

  entries.forEach(({ track, sound }) => {
    // Notes that start together (chords) share their level.
    const stackKey = (note) => `${note.step}|${note.nudge || 0}`;
    const stackSize = {};
    track.pattern.notes.forEach((note) => {
      stackSize[stackKey(note)] = (stackSize[stackKey(note)] || 0) + 1;
    });

    let previous = null;
    [...track.pattern.notes]
      .sort((a, b) => a.step - b.step)
      .forEach((note) => {
        const swing = note.step % 2 === 1 ? song.swing * step : 0;
        const glide = track.role === "bass" && sound.glide > 0 && previous && previous.step + previous.length >= note.step ? midiToFrequency(previous.midi) : null;
        events.push({
          trackId: track.id,
          role: track.role,
          time: Math.max(0, (note.step + (note.nudge || 0)) * step + swing),
          duration: Math.max(0.03, note.length * step * 0.92),
          midi: note.midi,
          gain: note.velocity / Math.sqrt(stackSize[stackKey(note)]),
          glideFrom: glide,
          open: Boolean(note.open),
        });
        previous = note;
      });
  });

  return events.sort((a, b) => a.time - b.time);
}

function dbToGain(db) {
  return 10 ** (db / 20);
}

// Track buses: volume -> pan -> sidechain duck -> master. Tracks with reverb
// send to a shared song reverb (a single convolver) instead of each track or
// note running its own. Drums get their own short room, so hits stay tight
// instead of washing out in the pads' long tail.
function createSharedReverb(audioContext, tracks, destination, maxDecay) {
  if (tracks.length === 0) return null;
  const decay = tracks.reduce((sum, { sound }) => sum + sound.reverbDecay, 0) / tracks.length;
  const reverb = audioContext.createConvolver();
  reverb.buffer = getSharedReverbImpulse(audioContext, Math.min(maxDecay, decay));
  reverb.connect(destination);
  return reverb;
}

function createBuses(audioContext, song, entries, destination) {
  const sends = (entry) => entry.sound.reverbEnabled && entry.sound.reverbMix > 0.001;
  const songReverb = createSharedReverb(audioContext, entries.filter((entry) => sends(entry) && !entry.sound.drum), destination, 4);
  const drumRoom = createSharedReverb(audioContext, entries.filter((entry) => sends(entry) && entry.sound.drum), destination, 0.8);

  const buses = {};
  entries.forEach((entry) => {
    const { track, sound } = entry;
    const input = audioContext.createGain();
    const panner = audioContext.createStereoPanner();
    const duck = audioContext.createGain();
    input.gain.value = dbToGain(roleVolumeDb[track.role] ?? -6);
    panner.pan.value = rolePan[track.role] ?? 0;
    input.connect(panner);
    panner.connect(duck);
    duck.connect(destination);

    // The send follows the track's volume, so louder tracks send more.
    let reverbSend = null;
    if (sends(entry)) {
      reverbSend = audioContext.createGain();
      reverbSend.gain.value = input.gain.value;
      reverbSend.connect(sound.drum ? drumRoom : songReverb);
    }
    buses[track.id] = { input, panner, duck, reverbSend, volume: input.gain.value, muted: false, duckDepth: song.pump * (duckByRole[track.role] ?? 0) };
  });
  return buses;
}

function scheduleEvent(audioContext, event, startTime, entry, bus, buses) {
  const time = startTime + event.time;
  const sound = entry.sound;

  // Kicks duck the pumping tracks (a muted kick doesn't).
  if (event.role === "kick" && !bus.muted) {
    Object.values(buses).forEach((other) => {
      if (other.duckDepth <= 0) return;
      other.duck.gain.setTargetAtTime(1 - other.duckDepth, time, 0.003);
      other.duck.gain.setTargetAtTime(1, time + 0.03, stepSeconds(sound.tempo || 124) * 1.1);
    });
  }

  if (sound.drum) {
    return playDrum(audioContext, sound.drum, {
      time,
      destination: bus.input,
      gain: event.gain * (entry.trim ?? 1),
      midi: event.midi,
      open: event.open,
      reverbSend: bus.reverbSend,
      reverbMix: sound.reverbEnabled ? sound.reverbMix : 0,
    });
  }

  const frequency = midiToFrequency(event.midi);
  const voice = buildVoice(audioContext, sound, {
    baseFrequency: frequency,
    now: time,
    destination: bus.input,
    outputGain: voiceOutputGain * getCalibratedGain(entry.calibration, frequency) * event.gain * (entry.trim ?? 1),
    glideFrom: event.glideFrom,
    glideTime: event.glideFrom ? sound.glide : 0,
    reverbSend: bus.reverbSend,
    // Track levels come from calibration and the mix; no per-note compressor.
    perVoiceCompressor: false,
    light: true,
  });
  return { voice, stopTime: releaseVoiceAt(voice, time + event.duration, Math.max(sound.release, 0.03)) };
}

function withTempo(entries, song, epoch) {
  return entries.map((entry) => ({ ...entry, sound: { ...entry.sound, tempo: song.bpm, tempoEpoch: epoch } }));
}

export function masterSettingsFor(song) {
  // Gritty, energetic songs get the OTT squash on the whole mix.
  const grit = song.palette.traits.grit;
  return { ottEnabled: grit > 0.5 || song.energy === "peak", ottDepth: Math.min(0.85, 0.3 + grit * 0.5) };
}

export class SongPlayer {
  constructor() {
    this.audioContext = null;
    this.analyser = null;
    this.master = null;
    this.timer = null;
    this.endTimer = null;
    this.voices = new Set();
    this.buses = null;
    this.startTime = 0;
    this.loopLength = 0;
  }

  async init(song) {
    if (!this.audioContext) {
      this.audioContext = new AudioContext();
      this.analyser = this.audioContext.createAnalyser();
      this.analyser.fftSize = 8192;
      this.analyser.connect(this.audioContext.destination);
      await loadBitcrusherModule(this.audioContext).catch(() => {});
    }
    if (song) {
      this.master?.input.disconnect();
      this.master = createMasterBus(this.audioContext, this.analyser, masterSettingsFor(song));
    }
    await this.audioContext.resume();
  }

  // Position in the loop (0..1) while playing, else null.
  getPosition() {
    if (!this.timer || !this.audioContext) return null;
    const elapsed = this.audioContext.currentTime - this.startTime;
    if (elapsed < 0) return 0;
    return (elapsed / this.loopLength) % 1;
  }

  isPlaying() {
    return Boolean(this.timer);
  }

  stop() {
    clearInterval(this.timer);
    clearTimeout(this.endTimer);
    this.timer = null;
    this.endTimer = null;
    if (!this.audioContext) return;

    const now = this.audioContext.currentTime;
    this.voices.forEach(({ voice }) => {
      try {
        releaseVoiceAt(voice, now, 0.05);
      } catch {
        // Already released.
      }
    });
    this.voices.clear();
    const buses = this.buses;
    this.buses = null;
    setTimeout(() => Object.values(buses || {}).forEach((bus) => bus.duck.disconnect()), 500);
  }

  // One note of a sound on its own, for auditioning a candidate.
  async preview(song, entry, { midi, seconds = 0.9 }) {
    await this.init(song);
    this.stop();
    const [ready] = withTempo([entry], song, this.audioContext.currentTime);
    this.buses = createBuses(this.audioContext, song, [ready], this.master.input);
    const event = { trackId: ready.track.id, role: "preview", time: 0, duration: seconds, midi, gain: 1, glideFrom: null };
    this.startTime = this.audioContext.currentTime + 0.03;
    this.loopLength = seconds;
    this.voices.add(scheduleEvent(this.audioContext, event, this.startTime, ready, this.buses[ready.track.id], this.buses));
  }

  // Mutes or unmutes one track while it plays (listening only).
  setMuted(trackId, muted) {
    const bus = this.buses?.[trackId];
    if (!bus) return;
    bus.muted = muted;
    const now = this.audioContext.currentTime;
    bus.input.gain.setTargetAtTime(muted ? 0 : bus.volume, now, 0.02);
    bus.reverbSend?.gain.setTargetAtTime(muted ? 0 : bus.volume, now, 0.02);
  }

  // Plays the given tracks together, once or looping, with `muted` track ids
  // silent. `onEnd` fires after a single pass finishes.
  async play(song, entries, { loop = false, onEnd, muted = [] } = {}) {
    await this.init(song);
    this.stop();

    const audioContext = this.audioContext;
    this.startTime = audioContext.currentTime + 0.12;
    this.loopLength = loopSeconds(song.bpm);
    const ready = withTempo(entries, song, this.startTime);
    const byId = Object.fromEntries(ready.map((entry) => [entry.track.id, entry]));
    const events = buildEvents(song, ready);
    this.buses = createBuses(audioContext, song, ready, this.master.input);
    const buses = this.buses;
    muted.forEach((trackId) => this.setMuted(trackId, true));

    let passStart = this.startTime;
    let index = 0;

    const tick = () => {
      const horizon = audioContext.currentTime + lookaheadSeconds;
      while (events.length > 0 && passStart + events[index].time < horizon) {
        const event = events[index];
        const scheduled = scheduleEvent(audioContext, event, passStart, byId[event.trackId], buses[event.trackId], buses);
        scheduled.trackId = event.trackId;
        this.voices.add(scheduled);
        this.capVoices(event.trackId);
        setTimeout(() => this.cleanup(scheduled), (scheduled.stopTime - audioContext.currentTime + tailSeconds) * 1000);

        index++;
        if (index >= events.length) {
          if (!loop) {
            clearInterval(this.timer);
            this.timer = null;
            this.endTimer = setTimeout(() => onEnd?.(), (passStart + this.loopLength - audioContext.currentTime) * 1000);
            return;
          }
          index = 0;
          passStart += this.loopLength;
        }
      }
    };

    tick();
    this.timer = setInterval(tick, 25);
  }

  capVoices(trackId) {
    const trackVoices = [...this.voices].filter((item) => item.trackId === trackId);
    if (trackVoices.length <= maxVoicesPerTrack) return;
    const oldest = trackVoices[0];
    releaseVoiceAt(oldest.voice, this.audioContext.currentTime, 0.03);
    this.voices.delete(oldest);
  }

  cleanup(scheduled) {
    this.voices.delete(scheduled);
    const { voice } = scheduled;
    try {
      voice.sources.forEach((source) => source.disconnect());
      voice.lfos.forEach((lfo) => lfo.disconnect());
      voice.lfoGains.forEach((gain) => gain.disconnect());
      voice.nodes.forEach((node) => node.disconnect());
    } catch {
      // Best-effort cleanup.
    }
  }
}

// Renders `passes` loops of the song offline. With `soloTrackId`, only that
// track plays (for stems), still through the same master stage and pump.
// Like live playback, notes are built just before they play and torn down
// after: the render pauses every `chunk` seconds to do that, because building
// every note up front leaves hundreds of idle voice chains running for the
// whole render.
// `measure` renders a cheap version for level matching: half sample rate, no
// tail and no master stage.
export async function renderSongOffline(song, entries, { passes = 2, soloTrackId = null, measure = false } = {}) {
  const sampleRate = measure ? 22050 : 44100;
  const loopLength = loopSeconds(song.bpm);
  const duration = loopLength * passes + (measure ? 0.3 : tailSeconds);
  const audioContext = new OfflineAudioContext(2, Math.ceil(duration * sampleRate), sampleRate);
  await loadBitcrusherModule(audioContext).catch(() => {});

  // Measuring skips the master stage: its compression would push back on trims.
  const output = measure ? audioContext.destination : createMasterBus(audioContext, audioContext.destination, masterSettingsFor(song)).input;
  const ready = withTempo(entries, song, 0);
  const playing = soloTrackId ? ready.filter((entry) => entry.track.id === soloTrackId) : ready;
  const buses = createBuses(audioContext, song, playing, output);
  const byId = Object.fromEntries(ready.map((entry) => [entry.track.id, entry]));
  const audible = (event) => !soloTrackId || event.trackId === soloTrackId;

  const passEvents = buildEvents(song, ready);
  const events = [];
  for (let pass = 0; pass < passes; pass++) {
    passEvents.forEach((event) => events.push({ ...event, absolute: pass * loopLength + event.time }));
  }

  const chunk = 0.25;
  const live = [];
  let next = 0;

  function scheduleUntil(horizon) {
    while (next < events.length && events[next].absolute < horizon) {
      const event = events[next++];
      if (audible(event)) {
        live.push(scheduleEvent(audioContext, event, event.absolute - event.time, byId[event.trackId], buses[event.trackId], buses));
      } else if (event.role === "kick") {
        // The kick still drives the pump in stems, so each stem matches the mix.
        Object.values(buses).forEach((bus) => {
          if (bus.duckDepth <= 0) return;
          bus.duck.gain.setTargetAtTime(1 - bus.duckDepth, event.absolute, 0.003);
          bus.duck.gain.setTargetAtTime(1, event.absolute + 0.03, stepSeconds(song.bpm) * 1.1);
        });
      }
    }
  }

  function retireFinished(time) {
    for (let i = live.length - 1; i >= 0; i--) {
      if (live[i].stopTime + 2 < time) {
        const { voice } = live[i];
        [...voice.sources, ...voice.lfos, ...voice.lfoGains, ...voice.nodes].forEach((node) => node.disconnect());
        live.splice(i, 1);
      }
    }
  }

  scheduleUntil(chunk * 2);
  for (let time = chunk; time < duration; time += chunk) {
    audioContext.suspend(time).then(() => {
      try {
        scheduleUntil(time + chunk * 2);
        retireFinished(time);
      } catch (error) {
        console.error("Song render: scheduling failed", error);
      } finally {
        // Always resume, or the render would wait forever.
        audioContext.resume();
      }
    });
  }

  return audioContext.startRendering();
}

// How loud a track plays in the song (gated RMS dB over one loop of its
// part, through its bus, before the master), or null if it is silent.
export async function measureTrackLevel(song, entry) {
  return measureGatedRmsDb(await renderSongOffline(song, [{ ...entry, trim: 1 }], { passes: 1, measure: true }));
}

// The page keeps one SongPlayer for its whole life, so a hot update of this
// module would leave it running old code. Reload the page instead.
if (import.meta.hot) import.meta.hot.decline();
