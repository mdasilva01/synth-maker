// Modal resonator: a bank of two-pole resonators, one per vibration mode,
// struck once by a raised-cosine mallet pulse at the start time. The mode
// table (ratio, decay, amp) comes from src/lib/modal.js. "frequency" and
// "detune" mirror OscillatorNode so glide, vibrato and pitch bend apply;
// coefficients are refreshed once per render block when the pitch moves.
class FourierModalResonator extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: "frequency", defaultValue: 220, minValue: 1, maxValue: 20000, automationRate: "k-rate" },
      { name: "detune", defaultValue: 0, minValue: -9600, maxValue: 9600, automationRate: "k-rate" },
    ];
  }

  constructor(options) {
    super();
    const { modes = [], malletSeconds = 0.002, startTime = 0 } = options.processorOptions;
    const count = modes.length;
    this.count = count;
    this.ratios = Float64Array.from(modes, (mode) => mode.ratio);
    this.amps = Float64Array.from(modes, (mode) => mode.amp);
    // Per-sample pole radius for a 60 dB decay over `decay` seconds.
    this.r = Float64Array.from(modes, (mode) => Math.pow(10, -3 / (Math.max(mode.decay, 0.005) * sampleRate)));
    this.a1 = new Float64Array(count);
    this.gain = new Float64Array(count);
    this.y1 = new Float64Array(count);
    this.y2 = new Float64Array(count);
    this.lastHz = -1;
    this.longestDecay = modes.reduce((longest, mode) => Math.max(longest, mode.decay), 0);

    // Unit-area raised cosine: low modes see a unit impulse, while modes
    // faster than the contact time are smoothed away (a softer mallet).
    const length = Math.max(1, Math.round(malletSeconds * sampleRate));
    this.pulse = new Float32Array(length);
    for (let i = 0; i < length; i++) this.pulse[i] = (1 - Math.cos((2 * Math.PI * (i + 0.5)) / length)) / length;

    this.startTime = startTime;
    // The frame the mallet actually lands on. A live node can start
    // processing a little after its scheduled start time; striking on the
    // first frame at or after it keeps the hit from being skipped.
    this.strikeFrame = null;
    this.stopTime = Infinity;
    this.port.onmessage = (event) => {
      if (typeof event.data?.stop === "number") this.stopTime = event.data.stop;
    };
  }

  updateCoefficients(hz) {
    const nyquistGuard = sampleRate * 0.45;
    for (let k = 0; k < this.count; k++) {
      const f = hz * this.ratios[k];
      if (f >= nyquistGuard) {
        this.gain[k] = 0;
        this.a1[k] = 0;
        continue;
      }
      const w = (2 * Math.PI * f) / sampleRate;
      this.a1[k] = 2 * this.r[k] * Math.cos(w);
      // An impulse rings at amplitude 1 / sin(w); scaling by sin(w) keeps
      // every mode at its table amplitude whatever its pitch.
      this.gain[k] = this.amps[k] * Math.sin(w);
    }
    this.lastHz = hz;
  }

  process(inputs, outputs, parameters) {
    const output = outputs[0];
    const channel = output[0];
    const hz = parameters.frequency[0] * Math.pow(2, parameters.detune[0] / 1200);
    if (hz !== this.lastHz) this.updateCoefficients(hz);

    const startSample = Math.round(this.startTime * sampleRate);
    const blockStart = currentFrame;
    const { count, a1, gain, y1, y2, r, pulse } = this;

    for (let i = 0; i < channel.length; i++) {
      const frame = blockStart + i;
      const time = frame / sampleRate;
      if (frame < startSample || time >= this.stopTime) {
        channel[i] = 0;
        continue;
      }
      if (this.strikeFrame === null) this.strikeFrame = frame;
      const pulseIndex = frame - this.strikeFrame;
      const x = pulseIndex < pulse.length ? pulse[pulseIndex] : 0;
      let sum = 0;
      for (let k = 0; k < count; k++) {
        const y = a1[k] * y1[k] - r[k] * r[k] * y2[k] + x;
        y2[k] = y1[k];
        y1[k] = y;
        sum += gain[k] * y;
      }
      channel[i] = sum;
    }

    for (let c = 1; c < output.length; c++) output[c].set(channel);

    // Done once stopped, or once every mode has rung out.
    const now = currentFrame / sampleRate;
    const struckAt = this.strikeFrame === null ? this.startTime : this.strikeFrame / sampleRate;
    return now < this.stopTime && now < struckAt + this.longestDecay * 1.2 + 0.05;
  }
}

registerProcessor("fourier-modal", FourierModalResonator);
