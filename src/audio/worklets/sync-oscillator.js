// Hard-sync oscillator: a hidden master cycle at "frequency" resets a slave
// running "ratio" times faster, which gives the classic tearing sync timbre.
// Params mirror OscillatorNode so glide, vibrato and pitch shapers apply.
//
// Band-limited with polyBLEP: every jump in the wave (the saw's wrap, the
// square's two edges, and each sync reset, wherever the slave was) gets a
// small two-sample correction placed at the jump's exact sub-sample time,
// which removes most of the aliasing a naive jump makes. The correction
// reaches one sample back, so the output runs one sample late.
//
// "skew" is the oscillator's Shape: it moves the middle of the slave's cycle
// (pulse width on the square).
class FourierSyncOscillator extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: "frequency", defaultValue: 220, minValue: 0, maxValue: 20000, automationRate: "a-rate" },
      { name: "detune", defaultValue: 0, minValue: -9600, maxValue: 9600, automationRate: "a-rate" },
      { name: "ratio", defaultValue: 2, minValue: 1, maxValue: 16, automationRate: "a-rate" },
      { name: "skew", defaultValue: 0, minValue: -0.9, maxValue: 0.9, automationRate: "k-rate" },
    ];
  }

  // Silent before its start time and after its stop time, like a scheduled
  // OscillatorNode (notes are built ahead of when they play).
  constructor(options) {
    super();
    this.wave = options.processorOptions.wave || "saw";
    this.startTime = options.processorOptions.startTime || 0;
    this.stopTime = Infinity;
    this.master = 0;
    this.slave = 0;
    this.previous = 0;
    this.port.onmessage = (event) => {
      if (typeof event.data?.stop === "number") this.stopTime = event.data.stop;
    };
  }

  // The wave at slave phase p (0..1), through the Shape warp.
  valueAt(p, middle) {
    const u = p < middle ? (0.5 * p) / middle : 0.5 + (0.5 * (p - middle)) / (1 - middle);
    if (this.wave === "square") return u < 0.5 ? 1 : -1;
    if (this.wave === "sine") return Math.sin(2 * Math.PI * u);
    if (this.wave === "triangle") return u < 0.5 ? 4 * u - 1 : 3 - 4 * u;
    return 2 * u - 1;
  }

  // Jumps the slave makes moving from phase `from` to `to` (to may pass 1),
  // as [height, samples before now]. `after` is how long before now the move
  // ended; dt is the slave's phase step per sample.
  edges(from, to, dt, after, middle, jumps) {
    if (dt <= 0) return;
    const at = (edge, height) => {
      if (edge > from && edge <= to) jumps.push([height, (to - edge) / dt + after]);
    };
    if (this.wave === "saw") {
      at(1, -2);
      at(2, -2);
    } else if (this.wave === "square") {
      at(middle, -2);
      at(1, 2);
      at(1 + middle, -2);
    }
  }

  process(inputs, outputs, parameters) {
    const output = outputs[0];
    const frequency = parameters.frequency;
    const detune = parameters.detune;
    const ratio = parameters.ratio;
    const middle = (1 + Math.max(-0.9, Math.min(0.9, parameters.skew[0]))) / 2;
    const jumps = [];

    for (let i = 0; i < output[0].length; i++) {
      const time = currentTime + i / sampleRate;
      if (time < this.startTime || time >= this.stopTime) {
        for (let channel = 0; channel < output.length; channel++) output[channel][i] = 0;
        continue;
      }
      const hz = (frequency.length > 1 ? frequency[i] : frequency[0]) * Math.pow(2, (detune.length > 1 ? detune[i] : detune[0]) / 1200);
      const r = ratio.length > 1 ? ratio[i] : ratio[0];
      const step = Math.max(0, hz / sampleRate);
      const dt = step * r;
      jumps.length = 0;

      this.master += step;
      if (this.master >= 1) {
        // The reset happened `since` samples ago; until then the slave ran on.
        this.master -= 1;
        const since = step > 0 ? this.master / step : 0;
        const before = this.slave + dt * (1 - since);
        this.edges(this.slave, before, dt, since, middle, jumps);
        const restarted = this.master * r;
        jumps.push([this.valueAt(restarted - Math.floor(restarted), middle) - this.valueAt(before - Math.floor(before), middle), since]);
        // Edges crossed since the reset (the slave can run far in one sample
        // at high ratios).
        this.edges(0, restarted, dt, 0, middle, jumps);
        this.slave = restarted;
      } else {
        const next = this.slave + dt;
        this.edges(this.slave, next, dt, 0, middle, jumps);
        this.slave = next;
      }
      this.slave -= Math.floor(this.slave);

      let value = this.valueAt(this.slave, middle);
      for (const [height, ago] of jumps) {
        const d = Math.min(1, Math.max(0, ago));
        this.previous += (height / 2) * d * d;
        value -= (height / 2) * (1 - d) * (1 - d);
      }
      const out = this.previous * 0.8;
      this.previous = value;
      for (let channel = 0; channel < output.length; channel++) output[channel][i] = out;
    }

    return currentTime < this.stopTime;
  }
}

registerProcessor("fourier-sync-osc", FourierSyncOscillator);
