// Hard-sync oscillator: a hidden master cycle at "frequency" resets a slave
// running "ratio" times faster, which gives the classic tearing sync timbre.
// Params mirror OscillatorNode so glide, vibrato and pitch shapers apply.
class FourierSyncOscillator extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      { name: "frequency", defaultValue: 220, minValue: 0, maxValue: 20000, automationRate: "a-rate" },
      { name: "detune", defaultValue: 0, minValue: -9600, maxValue: 9600, automationRate: "a-rate" },
      { name: "ratio", defaultValue: 2, minValue: 1, maxValue: 16, automationRate: "a-rate" },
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
    this.port.onmessage = (event) => {
      if (typeof event.data?.stop === "number") this.stopTime = event.data.stop;
    };
  }

  process(inputs, outputs, parameters) {
    const output = outputs[0];
    const frequency = parameters.frequency;
    const detune = parameters.detune;
    const ratio = parameters.ratio;

    for (let i = 0; i < output[0].length; i++) {
      const time = currentTime + i / sampleRate;
      if (time < this.startTime || time >= this.stopTime) {
        for (let channel = 0; channel < output.length; channel++) output[channel][i] = 0;
        continue;
      }
      const hz = (frequency.length > 1 ? frequency[i] : frequency[0]) * Math.pow(2, (detune.length > 1 ? detune[i] : detune[0]) / 1200);
      const r = ratio.length > 1 ? ratio[i] : ratio[0];
      const step = hz / sampleRate;
      this.master += step;
      this.slave += step * r;
      if (this.master >= 1) {
        this.master -= 1;
        this.slave = this.master * r;
      }
      this.slave -= Math.floor(this.slave);

      const p = this.slave;
      let y;
      if (this.wave === "square") y = p < 0.5 ? 1 : -1;
      else if (this.wave === "sine") y = Math.sin(2 * Math.PI * p);
      else if (this.wave === "triangle") y = p < 0.5 ? 4 * p - 1 : 3 - 4 * p;
      else y = 2 * p - 1;

      for (let channel = 0; channel < output.length; channel++) output[channel][i] = y * 0.8;
    }

    return currentTime < this.stopTime;
  }
}

registerProcessor("fourier-sync-osc", FourierSyncOscillator);
