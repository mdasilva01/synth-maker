// Wavetables: a stack of single-cycle frames that an oscillator scans
// through with its Position. Each table is stored at several band limits
// (half an octave apart) so the wavetable processor can pick the version
// whose harmonics all stay below Nyquist for the note it plays: high notes
// don't alias.
//
// A table is described by a spec:
//   { kind: "harmonics" | "pulse" | ... }        a built-in table
//   { kind: "pair", a: wave, b: wave, phase }    two waves (what Morph was),
//                                               wave = { type, wave? }
//   { kind: "custom", id }                       a table built elsewhere and
//                                               registered (the sampler's,
//                                               see lib/sampleTables.js)
import { fft } from "./spectrum.js";
import { createDefaultWave, getHarmonicAmplitude, shapeToHarmonics } from "./shapes.js";

export const tableSize = 2048;
export const maxHarmonic = tableSize / 2 - 1;
// Highest harmonic kept at each level, half an octave apart.
export const levelLimits = Array.from({ length: 17 }, (_, l) => Math.max(2, Math.round(1024 / 2 ** (l / 2))));
const builtInFrames = 16;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
// Vowel formants (Hz), as in the formant filter: A E I O U.
const vowelFormants = [
  [800, 1150, 2900],
  [400, 1600, 2700],
  [350, 2300, 3000],
  [450, 800, 2830],
  [325, 700, 2530],
];

function fold(x) {
  // Reflects anything past +-1 back inside, again and again.
  const y = (((x + 1) % 4) + 4) % 4;
  return y < 2 ? y - 1 : 3 - y;
}

// Each built-in frame is a function of the frame position t (0..1): either
// one cycle in time (`cycle`, theta in 0..2pi) or harmonic amplitudes
// (`harmonic`, sine series).
export const builtInTables = [
  {
    id: "harmonics",
    label: "Sine → Saw",
    note: "adds harmonics one by one: pure sine at 0, full saw at 1",
    harmonic: (t, n) => {
      const count = 1 + 63 * t * t;
      return n === 1 ? 1 : clamp(count - n + 1, 0, 1) / n;
    },
  },
  {
    id: "pulse",
    label: "Pulse width",
    note: "square at 0 narrowing to a thin, nasal pulse at 1",
    cycle: (t, theta) => {
      const duty = 0.5 - 0.46 * t;
      return (theta / (2 * Math.PI) < duty ? 1 : -1) - (2 * duty - 1);
    },
  },
  {
    id: "vowel",
    label: "Vowels",
    note: "sings A, E, I, O, U as Position moves",
    harmonic: (t, n) => {
      const position = t * 4;
      const lower = Math.floor(Math.min(position, 3.999));
      const f = position - lower;
      const formants = vowelFormants[lower].map((hz, i) => hz + (vowelFormants[lower + 1][i] - hz) * f);
      const hz = n * 110;
      const envelope = formants.reduce((sum, formant, i) => {
        const width = 70 + formant / 14;
        return sum + [1, 0.6, 0.35][i] / (1 + ((hz - formant) / width) ** 2);
      }, 0);
      return envelope / Math.sqrt(n);
    },
  },
  {
    id: "fm",
    label: "FM depth",
    note: "a sine frequency-modulated by itself, from clean to bright and clangy",
    cycle: (t, theta) => Math.sin(theta + 8 * t * Math.sin(theta)),
  },
  {
    id: "sync",
    label: "Sync sweep",
    note: "a hard-synced saw whose inner cycle speeds up: the tearing sync sound",
    cycle: (t, theta) => {
      const ratio = 1 + 5 * t;
      const p = ((theta / (2 * Math.PI)) * ratio) % 1;
      return 2 * p - 1;
    },
  },
  {
    id: "fold",
    label: "Wavefold",
    note: "a sine pushed harder and harder through a wavefolder",
    cycle: (t, theta) => fold((1 + 5 * t) * Math.sin(theta)),
  },
  {
    id: "oddEven",
    label: "Odd → Even",
    note: "hollow odd harmonics at 0 trading places with even ones at 1",
    harmonic: (t, n) => (n === 1 ? 1 : (n % 2 ? 1 - t : t) / n),
  },
];

// Sine and cosine coefficients (index = harmonic) of one frame.
function frameSpectrum(source, t) {
  const sin = new Float64Array(maxHarmonic + 1);
  const cos = new Float64Array(maxHarmonic + 1);
  if (source.harmonic) {
    for (let n = 1; n <= maxHarmonic; n++) sin[n] = source.harmonic(t, n);
    return { sin, cos };
  }
  const re = new Float32Array(tableSize);
  const im = new Float32Array(tableSize);
  for (let i = 0; i < tableSize; i++) re[i] = source.cycle(t, (2 * Math.PI * i) / tableSize);
  fft(re, im);
  for (let n = 1; n <= maxHarmonic; n++) {
    cos[n] = (2 * re[n]) / tableSize;
    sin[n] = (-2 * im[n]) / tableSize;
  }
  return { sin, cos };
}

// What a standard or drawn oscillator wave was as a PeriodicWave: 64
// harmonics, shifted by `phase` degrees (Web Audio: real = cos, imag = sin).
function waveSpectrum({ type, wave }, phase = 0) {
  const sin = new Float64Array(maxHarmonic + 1);
  const cos = new Float64Array(maxHarmonic + 1);
  if (type === "draw") {
    const { real, imag } = shapeToHarmonics(wave || createDefaultWave(), 64, phase);
    for (let n = 1; n <= 64; n++) {
      cos[n] = real[n];
      sin[n] = imag[n];
    }
    return { sin, cos };
  }
  const radians = (phase * Math.PI) / 180;
  for (let n = 1; n <= 64; n++) {
    const amp = getHarmonicAmplitude(type, n);
    cos[n] = amp * Math.sin(n * radians);
    sin[n] = amp * Math.cos(n * radians);
  }
  return { sin, cos };
}

// One cycle from a spectrum, keeping harmonics up to `limit`.
function synthesize({ sin, cos }, limit) {
  const re = new Float32Array(tableSize);
  const im = new Float32Array(tableSize);
  for (let n = 1; n <= Math.min(limit, maxHarmonic); n++) {
    // x = sum cos_n cos(n theta) + sin_n sin(n theta), via a forward FFT of
    // the conjugate spectrum (real output).
    re[n] = cos[n] / 2;
    im[n] = sin[n] / 2;
    re[tableSize - n] = cos[n] / 2;
    im[tableSize - n] = -sin[n] / 2;
  }
  fft(re, im);
  return re;
}

// Sine and cosine coefficients of one cycle given as tableSize samples.
export function cycleSpectrum(cycle) {
  const re = Float32Array.from(cycle);
  const im = new Float32Array(tableSize);
  fft(re, im);
  const sin = new Float64Array(maxHarmonic + 1);
  const cos = new Float64Array(maxHarmonic + 1);
  for (let n = 1; n <= maxHarmonic; n++) {
    cos[n] = (2 * re[n]) / tableSize;
    sin[n] = (-2 * im[n]) / tableSize;
  }
  return { sin, cos };
}

// `normalize`: "frame" scales each frame so its full-band cycle peaks at 1,
// the way a PeriodicWave is normalized; "table" scales the whole table by
// its loudest frame, so quiet frames stay quiet. Near-silent frames stay
// silent either way.
export function buildFromSpectra(id, spectra, { normalize = "frame" } = {}) {
  const frames = spectra.length;
  const data = new Float32Array(levelLimits.length * frames * tableSize);
  const peaks = spectra.map((spectrum) => {
    const full = synthesize(spectrum, maxHarmonic);
    let peak = 0;
    for (let i = 0; i < tableSize; i++) peak = Math.max(peak, Math.abs(full[i]));
    return peak;
  });
  const loudest = Math.max(1e-9, ...peaks);
  spectra.forEach((spectrum, f) => {
    const silent = peaks[f] < loudest * 1e-3;
    const scale = silent ? 0 : 1 / (normalize === "table" ? loudest : Math.max(peaks[f], 1e-9));
    levelLimits.forEach((limit, l) => {
      if (!scale) return;
      const cycle = synthesize(spectrum, limit);
      const offset = (l * frames + f) * tableSize;
      for (let i = 0; i < tableSize; i++) data[offset + i] = cycle[i] * scale;
    });
  });
  return { id, frames, size: tableSize, limits: levelLimits, data };
}

// Tables built elsewhere (the sampler's), looked up by id. Only the most
// recent few are kept; a sound naming one that is gone plays without it.
const customTables = new Map();
const maxCustomTables = 8;

export function registerTable(table) {
  customTables.delete(table.id);
  customTables.set(table.id, table);
  while (customTables.size > maxCustomTables) customTables.delete(customTables.keys().next().value);
}

export function hasTable(id) {
  return customTables.has(id);
}

// The table an oscillator plays: one of the built-ins, or its own pair of
// waves (from Morph in older patches).
export function getOscillatorTableSpec(osc) {
  if (typeof osc.table === "string" && osc.table.startsWith("sample:")) return { kind: "custom", id: osc.table };
  if (osc.table === "pair" && osc.tablePair) return { kind: "pair", a: osc.tablePair.a, b: osc.tablePair.b, phase: osc.phase ?? 0 };
  return { kind: builtInTables.some((table) => table.id === osc.table) ? osc.table : "harmonics" };
}

export function getTableId(spec) {
  if (spec.kind === "custom") return spec.id;
  if (spec.kind !== "pair") return spec.kind;
  const describe = (wave) => (wave.type === "draw" ? `draw:${JSON.stringify(wave.wave || null)}` : wave.type);
  return `pair|${describe(spec.a)}|${describe(spec.b)}|${spec.phase || 0}`;
}

const tableCache = new Map();

// The built table for a spec (cached; built-ins take a few ms the first time).
export function getTable(spec) {
  if (spec.kind === "custom") return customTables.get(spec.id) ?? null;
  const id = getTableId(spec);
  if (!tableCache.has(id)) {
    if (tableCache.size > 40) tableCache.clear();
    const builtIn = builtInTables.find((table) => table.id === spec.kind);
    const spectra = builtIn
      ? Array.from({ length: builtInFrames }, (_, f) => frameSpectrum(builtIn, f / (builtInFrames - 1)))
      : [waveSpectrum(spec.a, spec.phase), waveSpectrum(spec.b, spec.phase)];
    tableCache.set(id, buildFromSpectra(id, spectra));
  }
  return tableCache.get(id);
}

// Every frame of a table at full band, downsampled, for drawing. Cached, so
// views can compare it by identity.
const previewCache = new Map();
export function getTablePreview(spec, points = 128) {
  const table = getTable(spec);
  if (!table) return [];
  const key = `${table.id}|${points}`;
  if (!previewCache.has(key)) {
    if (previewCache.size > 40) previewCache.clear();
    previewCache.set(
      key,
      Array.from({ length: table.frames }, (_, f) => Float32Array.from({ length: points }, (_, i) => table.data[f * tableSize + Math.floor((i / points) * tableSize)]))
    );
  }
  return previewCache.get(key);
}
