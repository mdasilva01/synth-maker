// Wavetable oscillator: scans a stack of single-cycle frames with
// "position" (0..1), blending neighbouring frames and neighbouring samples.
// Tables come from src/lib/wavetables.js at several band limits; each block
// uses the most detailed one whose harmonics all stay below Nyquist for the
// pitch being played. "frequency" and "detune" mirror OscillatorNode, so
// glide, vibrato, pitch bend and FM apply. With a "sync" ratio above 1, a
// hidden master cycle at the note's frequency restarts the table read,
// which runs that many times faster (hard sync).
//
// A table is sent once per audio context (processorOptions.table) and kept
// here; later nodes name it by id.
const tables = new Map();

// 4-point (cubic Hermite) read of one frame at fractional index x: much
// closer to the true band-limited wave than a straight line between samples.
function readFrame(data, offset, size, x) {
  const i1 = Math.floor(x);
  const t = x - i1;
  const y0 = data[offset + ((i1 - 1 + size) % size)];
  const y1 = data[offset + (i1 % size)];
  const y2 = data[offset + ((i1 + 1) % size)];
  const y3 = data[offset + ((i1 + 2) % size)];
  const c1 = 0.5 * (y2 - y0);
  const c2 = y0 - 2.5 * y1 + 2 * y2 - 0.5 * y3;
  const c3 = 0.5 * (y3 - y0) + 1.5 * (y1 - y2);
  return ((c3 * t + c2) * t + c1) * t + y1;
}

class FourierWavetable extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      // Negative while deep FM swings the pitch below zero; the wave then
      // runs backwards, as OscillatorNode's does.
      { name: "frequency", defaultValue: 220, minValue: -24000, maxValue: 24000, automationRate: "a-rate" },
      { name: "detune", defaultValue: 0, minValue: -9600, maxValue: 9600, automationRate: "a-rate" },
      { name: "position", defaultValue: 0, automationRate: "a-rate" },
      { name: "sync", defaultValue: 1, minValue: 1, maxValue: 16, automationRate: "k-rate" },
      // The oscillator's Shape: moves the middle of the cycle (see shapes.js).
      { name: "skew", defaultValue: 0, minValue: -0.9, maxValue: 0.9, automationRate: "k-rate" },
    ];
  }

  constructor(options) {
    const { table, tableId, startTime = 0, phase = 0 } = options.processorOptions;
    super();
    if (table) tables.set(table.id, table);
    this.table = tables.get(table?.id ?? tableId) ?? null;
    this.startTime = startTime;
    this.stopTime = Infinity;
    this.phase = phase;
    this.master = 0;
    this.port.onmessage = (event) => {
      if (typeof event.data?.stop === "number") this.stopTime = event.data.stop;
    };
  }

  process(inputs, outputs, parameters) {
    const output = outputs[0];
    const channel = output[0];
    const table = this.table;
    const { frequency, detune, position } = parameters;
    const sync = parameters.sync[0];
    const middle = (1 + Math.max(-0.9, Math.min(0.9, parameters.skew[0]))) / 2;
    // Shape squeezes half the cycle into less time, raising its harmonics
    // by up to this much; the band limit allows for it.
    const squeeze = 0.5 / Math.min(middle, 1 - middle);
    const blockStart = currentFrame;

    if (!table) {
      channel.fill(0);
    } else {
      const { frames, size, limits, data } = table;
      // Band limit: levels are half an octave apart (limit = 1024 / 2^(l/2)),
      // so the level that just stays below Nyquist is a = 2 log2(1024 /
      // allowed harmonics). Blending levels floor(a)+1 and floor(a)+2 by
      // a's fraction keeps every harmonic below Nyquist and changes
      // smoothly as the pitch moves; switching levels outright made the
      // wave jump (clicks) during glides, vibrato and FM. Worked out per
      // sample when the pitch moves within the block, otherwise once.
      const lastLevel = limits.length - 1;
      let l0 = 0;
      let l1 = 0;
      let blend = 0;
      const setLevels = (hz) => {
        const allowed = (0.5 * sampleRate) / Math.max(Math.abs(hz) * Math.max(1, sync) * squeeze, 1);
        const a = Math.max(-1, 2 * Math.log2(limits[0] / Math.max(allowed, 1e-6)));
        const floor = Math.floor(a);
        l0 = Math.min(lastLevel, Math.max(0, floor + 1));
        l1 = Math.min(lastLevel, l0 + 1);
        blend = l0 === l1 || floor + 1 < 0 ? 0 : a - floor;
      };
      const pitchMoves = frequency.length > 1 || detune.length > 1;
      setLevels(frequency[0] * Math.pow(2, detune[0] / 1200));

      for (let i = 0; i < channel.length; i++) {
        const time = (blockStart + i) / sampleRate;
        if (time < this.startTime || time >= this.stopTime) {
          channel[i] = 0;
          continue;
        }
        const hz = (frequency.length > 1 ? frequency[i] : frequency[0]) * Math.pow(2, (detune.length > 1 ? detune[i] : detune[0]) / 1200);
        if (pitchMoves) setLevels(hz);

        // Read at the current phase, then advance (like OscillatorNode,
        // whose first sample is at phase 0).
        const scan = Math.min(1, Math.max(0, position.length > 1 ? position[i] : position[0])) * (frames - 1);
        const f0 = Math.max(0, Math.min(frames - 2, Math.floor(scan)));
        const between = frames > 1 ? scan - f0 : 0;
        const warped = middle === 0.5 ? this.phase : this.phase < middle ? (0.5 * this.phase) / middle : 0.5 + (0.5 * (this.phase - middle)) / (1 - middle);
        const x = warped * size;
        const atLevel = (level) => {
          const a = (level * frames + f0) * size;
          const sampleA = readFrame(data, a, size, x);
          return frames > 1 ? sampleA + (readFrame(data, a + size, size, x) - sampleA) * between : sampleA;
        };
        const rich = atLevel(l0);
        channel[i] = blend > 0 ? rich + (atLevel(l1) - rich) * blend : rich;

        const step = hz / sampleRate;
        if (sync > 1) {
          this.master += step;
          this.phase += step * sync;
          if (this.master >= 1) {
            this.master -= Math.floor(this.master);
            this.phase = this.master * sync;
          }
        } else {
          this.phase += step;
        }
        this.phase -= Math.floor(this.phase);
      }
    }

    for (let c = 1; c < output.length; c++) output[c].set(channel);
    return currentTime < this.stopTime;
  }
}

registerProcessor("fourier-wavetable", FourierWavetable);
