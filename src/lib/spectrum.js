// Analysis helpers for the math page: Web Audio's biquad response and a
// magnitude spectrum.
export const sampleRate = 44100;
export const windowSize = 4096;

// Magnitude of a Web Audio biquad at a frequency (Q in dB for low/highpass,
// linear for bandpass), for the filter curve overlay.
export function biquadMagnitude(type, cutoff, q, frequency) {
  const x = frequency / Math.max(cutoff, 1);
  const linearQ = type === "bandpass" ? Math.max(0.1, q) : Math.max(0.1, 10 ** (q / 20));
  const denominator = Math.sqrt((1 - x * x) ** 2 + (x / linearQ) ** 2);
  if (type === "highpass") return (x * x) / denominator;
  if (type === "bandpass") return x / linearQ / denominator;
  return 1 / denominator;
}

export function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let size = 2; size <= n; size <<= 1) {
    const angle = (-2 * Math.PI) / size;
    for (let start = 0; start < n; start += size) {
      for (let k = 0; k < size / 2; k++) {
        const wr = Math.cos(angle * k);
        const wi = Math.sin(angle * k);
        const a = start + k;
        const b = a + size / 2;
        const tr = re[b] * wr - im[b] * wi;
        const ti = re[b] * wi + im[b] * wr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
      }
    }
  }
}

// Magnitude spectrum in dB (Hann window), bins 0..N/2.
export function spectrumDb(signal) {
  const n = signal.length;
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  for (let i = 0; i < n; i++) re[i] = signal[i] * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (n - 1)));
  fft(re, im);
  const out = new Float32Array(n / 2);
  for (let k = 0; k < n / 2; k++) out[k] = 20 * Math.log10(Math.max(1e-7, (Math.hypot(re[k], im[k]) * 4) / n));
  return out;
}
