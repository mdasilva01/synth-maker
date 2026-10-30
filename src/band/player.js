// Plays and renders the band. Live playback schedules a little ahead on the
// audio clock (sample-accurate, unlike browser timers) and rereads the band's
// state for every loop, so changing a part, style or key takes effect at the
// next loop; export uses the same events in an OfflineAudioContext.
//
// Mix: bass and lead each go through their own shared effects bus (their
// chorus, delay and reverb), drums straight in, all into one master bus.
// Levels: bass and lead use their loudness calibration (lib: as heard), each
// drum is trimmed to its role's level, then the part volumes apply.
import { buildVoice, createEffectsBus, createMasterBus, getCalibratedGain, getEffectsSettings, loadWorklets, releaseVoiceAt, voiceOutputGain } from "../audio/engine.js";
import { upgradeSound } from "../lib/upgrade.js";
import { drumLevelDb, playDrum } from "./drums.js";
import { bandStyles, buildLoop, totalSteps } from "./patterns.js";
import { humanizeNote, swingBeats } from "../lib/melody.js";

const drumTargetDb = { kick: -14, snare: -18, clap: -18, hat: -27 };
// Leaves headroom so the master limiter only catches peaks.
const partOffsetDb = { drums: -4, bass: -7, lead: -10 };
const lookaheadSeconds = 0.12;
const tailSeconds = 3;

export function stepSeconds(bpm) {
  return 60 / bpm / 4;
}

export function loopSeconds(bpm) {
  return stepSeconds(bpm) * totalSteps;
}

function midiToFrequency(midi) {
  return 440 * 2 ** ((midi - 69) / 12);
}

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

// The first beat of a bar strongest, other beats a little softer, the rest
// softer still.
function accent(step) {
  return step % 16 === 0 ? 1 : step % 4 === 0 ? 0.88 : 0.75;
}

function partGain(band, part) {
  if (band.mutes[part]) return 0;
  const solos = band.solos ?? {};
  if (Object.values(solos).some(Boolean) && !solos[part]) return 0;
  return 10 ** (((band.volumes[part] ?? 0) + partOffsetDb[part]) / 20);
}

function createMix(audioContext, destination, band) {
  const master = createMasterBus(audioContext, destination, {});
  const effectsFor = (part) => createEffectsBus(audioContext, master.input, getEffectsSettings(upgradeSound(band.parts[part].sound)));
  const drumBus = audioContext.createGain();
  drumBus.connect(master.input);
  return { master, buses: { bass: effectsFor("bass"), lead: effectsFor("lead") }, drumBus, drumGains: new Map() };
}

// Keeps each part's effects in step with its current sound.
function updateMix(mix, band) {
  ["bass", "lead"].forEach((part) => mix.buses[part].update(getEffectsSettings(upgradeSound(band.parts[part].sound))));
}

function drumGain(audioContext, mix, spec, drum) {
  if (!mix.drumGains.has(spec)) {
    const level = drumLevelDb(audioContext, spec);
    mix.drumGains.set(spec, level === null ? 1 : 10 ** ((drumTargetDb[drum] - level) / 20));
  }
  return mix.drumGains.get(spec);
}

function loopFor(band) {
  const style = bandStyles.find((item) => item.id === band.styleId) ?? bandStyles[0];
  return buildLoop(style, { keyRoot: band.keyRoot, scale: band.scale, variation: band.variation ?? 0, octaves: band.octaves ?? {} });
}

// When an event starts, with the band's swing and humanize applied (steps
// are sixteenths, four to a beat).
function eventTime(band, event, loopStart) {
  const beat = event.step / 4;
  const feel = humanizeNote(band.humanize ?? 0);
  return { time: loopStart + (beat + swingBeats(beat, band.swing ?? 0)) * 4 * stepSeconds(band.bpm) + feel.offsetMs / 1000, velocity: feel.velocity };
}

// Starts one event at `time`; returns a voice to clean up later, if any.
// `feel` scales its loudness (humanize).
function playEvent(audioContext, mix, band, event, time, feel = 1) {
  const step = stepSeconds(band.bpm);
  if (event.part === "drums") {
    const spec = band.parts.drums.kit[event.drum];
    const gain = partGain(band, "drums");
    if (!spec || gain === 0) return null;
    return playDrum(audioContext, spec, { time, destination: mix.drumBus, gain: gain * drumGain(audioContext, mix, spec, event.drum) * accent(event.step) * (event.velocity ?? 1) * feel, open: event.open, midi: spec.midi ?? 60 });
  }

  const part = band.parts[event.part];
  const gain = partGain(band, event.part);
  if (!part?.sound || gain === 0) return null;
  const sound = upgradeSound(part.sound);
  const frequency = midiToFrequency(event.midi);
  const voice = buildVoice(audioContext, { ...sound, tempo: band.bpm }, {
    baseFrequency: frequency,
    now: time,
    destination: mix.buses[event.part].input,
    outputGain: voiceOutputGain * getCalibratedGain(part.calibration, frequency) * gain,
    sharedEffects: true,
    velocity: Math.min(1, accent(event.step) * (event.velocity ?? 1) * feel),
  });
  const stopTime = releaseVoiceAt(voice, time + event.length * step * 0.93, clamp(sound.release ?? 0.2, 0.045, 2.5));
  return { voice, stopTime };
}

function disconnect(voice) {
  try {
    [...voice.sources, ...voice.lfos, ...(voice.lfoGains ?? []), ...voice.nodes].forEach((node) => node.disconnect());
  } catch {
    // Best-effort cleanup of finished voices.
  }
}

// Live playback into `destination`. `getBand` returns the current band:
// { parts: { drums: { kit }, bass: { sound, calibration }, lead: {...} },
//   styleId, keyRoot (0..11), scale, bpm, volumes, mutes }.
export class BandPlayer {
  constructor(audioContext, destination, getBand) {
    this.audioContext = audioContext;
    this.destination = destination;
    this.getBand = getBand;
    this.timer = null;
    this.active = new Set();
  }

  start() {
    const band = this.getBand();
    this.mix = createMix(this.audioContext, this.destination, band);
    this.loopStart = this.audioContext.currentTime + 0.08;
    this.events = this.loopEvents(band);
    this.nextIndex = 0;
    this.timer = setInterval(() => this.schedule(), 25);
    this.schedule();
  }

  loopEvents(band) {
    return loopFor(band);
  }

  schedule() {
    const horizon = this.audioContext.currentTime + lookaheadSeconds;
    for (;;) {
      const band = this.getBand();
      const step = stepSeconds(band.bpm);
      if (this.nextIndex >= this.events.length) {
        // Next loop, with whatever the band is now.
        this.loopStart += totalSteps * step;
        this.events = this.loopEvents(band);
        this.nextIndex = 0;
        updateMix(this.mix, band);
      }
      const event = this.events[this.nextIndex];
      // Swing and humanize only ever move a note later than this or a few
      // ms earlier, inside the lookahead.
      if (this.loopStart + event.step * step > horizon) break;
      this.nextIndex++;
      const { time, velocity } = eventTime(band, event, this.loopStart);
      const played = playEvent(this.audioContext, this.mix, band, event, Math.max(time, this.audioContext.currentTime), velocity);
      if (played) {
        this.active.add(played);
        setTimeout(() => {
          disconnect(played.voice);
          this.active.delete(played);
        }, (played.stopTime - this.audioContext.currentTime + 0.5) * 1000);
      }
    }
  }

  // Where playback is in the loop (0..1), for a playhead.
  progress() {
    if (!this.timer) return null;
    const band = this.getBand();
    const elapsed = this.audioContext.currentTime - this.loopStart;
    return ((elapsed / loopSeconds(band.bpm)) % 1 + 1) % 1;
  }

  stop() {
    clearInterval(this.timer);
    this.timer = null;
    const now = this.audioContext.currentTime;
    this.active.forEach(({ voice }) => {
      try {
        if (voice.ampGain) {
          voice.ampGain.gain.cancelScheduledValues(now);
          voice.ampGain.gain.setTargetAtTime(0, now, 0.02);
        }
        [...voice.sources, ...voice.lfos].forEach((source) => source.stop(now + 0.15));
      } catch {
        // Some sources have already stopped.
      }
    });
    const mix = this.mix;
    setTimeout(() => {
      this.active.forEach(({ voice }) => disconnect(voice));
      this.active.clear();
      mix?.master.input.disconnect();
    }, 400);
  }
}

// The band rendered offline: `loops` passes of the loop plus the effects tails.
export async function renderBand(band, { loops = 2 } = {}) {
  const sampleRate = 44100;
  const duration = loops * loopSeconds(band.bpm) + tailSeconds;
  const audioContext = new OfflineAudioContext(2, Math.ceil(sampleRate * duration), sampleRate);
  await loadWorklets(audioContext).catch(() => {});
  const mix = createMix(audioContext, audioContext.destination, band);
  const events = loopFor(band);
  const step = stepSeconds(band.bpm);
  for (let loop = 0; loop < loops; loop++) {
    events.forEach((event) => {
      const { time, velocity } = eventTime(band, event, loop * totalSteps * step);
      playEvent(audioContext, mix, band, event, Math.max(0, time), velocity);
    });
  }
  return audioContext.startRendering();
}
