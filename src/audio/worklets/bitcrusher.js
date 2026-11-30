// Bit depth reduction plus sample-and-hold. The hold rate is chosen on the main
// thread (see getKeytrackedHoldRate) so its aliasing lands on the note's harmonics.
class FourierBitcrusher extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const { bits, holdRate } = options.processorOptions;
    this.step = Math.pow(0.5, bits);
    this.holdRate = holdRate;
    this.phase = 0;
    this.held = [];
    this.hasHadInput = false;
    // A legato slide moves the hold rate with the note (see setPitch).
    this.port.onmessage = ({ data }) => {
      if (Number.isFinite(data?.holdRate)) this.holdRate = data.holdRate;
    };
  }

  process(inputs, outputs) {
    const input = inputs[0];
    const output = outputs[0];
    // Upstream nodes can be inactive for the first render quantum. Returning
    // false then would let the browser stop calling process() and silence the
    // whole voice, so only go inactive once the voice's input has come and gone.
    if (!input || input.length === 0) return !this.hasHadInput;
    this.hasHadInput = true;

    for (let i = 0; i < output[0].length; i++) {
      this.phase += this.holdRate;
      const sampleNow = this.phase >= 1;
      if (sampleNow) this.phase -= 1;

      for (let channel = 0; channel < output.length; channel++) {
        const source = input[channel] || input[0];
        if (sampleNow) this.held[channel] = this.step * Math.floor(source[i] / this.step + 0.5);
        output[channel][i] = this.held[channel] || 0;
      }
    }

    return true;
  }
}

registerProcessor("fourier-bitcrusher", FourierBitcrusher);
