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
    const blockStart = currentFrame;

    if (!table) {
      channel.fill(0);
    } else {
      const { frames, size, limits, data } = table;
      // The most detailed band limit whose top harmonic stays below Nyquist.
      // Chosen per sample when the pitch moves within the block (FM, glides),
      // otherwise once.
      const levelFor = (hz) => {
        const allowed = (0.5 * sampleRate) / Math.max(Math.abs(hz) * Math.max(1, sync), 1);
        for (let l = 0; l < limits.length; l++) if (limits[l] <= allowed) return l;
        return limits.length - 1;
      };
      const pitchMoves = frequency.length > 1 || detune.length > 1;
      let levelOffset = levelFor(frequency[0] * Math.pow(2, detune[0] / 1200)) * frames * size;

      for (let i = 0; i < channel.length; i++) {
        const time = (blockStart + i) / sampleRate;
        if (time < this.startTime || time >= this.stopTime) {
          channel[i] = 0;
          continue;
        }
        const hz = (frequency.length > 1 ? frequency[i] : frequency[0]) * Math.pow(2, (detune.length > 1 ? detune[i] : detune[0]) / 1200);
        if (pitchMoves) levelOffset = levelFor(hz) * frames * size;

        // Read at the current phase, then advance (like OscillatorNode,
        // whose first sample is at phase 0).
        const scan = Math.min(1, Math.max(0, position.length > 1 ? position[i] : position[0])) * (frames - 1);
        const f0 = Math.max(0, Math.min(frames - 2, Math.floor(scan)));
        const between = frames > 1 ? scan - f0 : 0;
        const x = this.phase * size;
        const a = levelOffset + f0 * size;
        const sampleA = readFrame(data, a, size, x);
        channel[i] = frames > 1 ? sampleA + (readFrame(data, a + size, size, x) - sampleA) * between : sampleA;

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
