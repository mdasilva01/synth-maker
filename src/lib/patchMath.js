// The math behind a sound, read from the same `sound` object the engine
// plays: formulas (as TeX) with this patch's numbers, and the modulation
// values at a moment of the note. The graphs come from the engine itself
// (renderStageTaps); this file only explains them.
import { resonanceToNative } from "./resonance.js";
import { getActiveRoutes, getCurveLength, getLfoRate, getModTarget, getModulatorLabel, getSourceInfo, sampleLfo } from "../lib/modulation.js";
import { getModalSpectrum, modalMaterials, modalShapes } from "../lib/modal.js";
import { sampleShape } from "./shapes.js";
import { builtInTables } from "./wavetables.js";
import { clamp } from "./helpers.js";

export const noteOffTime = 0.8;
export const timelineEnd = 1.8;
const referenceHz = 261.63;

const n = (value, decimals = 2) => {
  const text = Number(value).toFixed(decimals);
  return decimals > 0 ? text.replace(/\.?0+$/, "") : text;
};
const tex = (text) => text.replace(/%/g, "\\%");

// --- Values over time ----------------------------------------------------------

function adsrAt(t, { attack, decay, sustain, release }, { minAttack, tau }) {
  const end = Math.max(attack, minAttack);
  const held = (x) => (x < end ? x / end : x < end + decay ? 1 + (sustain - 1) * ((x - end) / Math.max(decay, 0.001)) : sustain);
  if (t <= noteOffTime) return held(t);
  return held(noteOffTime) * Math.exp(-(t - noteOffTime) / tau(release));
}

export function ampAt(t, sound) {
  return adsrAt(t, sound, { minAttack: 0.006, tau: (release) => Math.max(clamp(release, 0.045, 2.5) / 5, 0.012) });
}

// A route source's value at time t (0..1, or -1..1 for bipolar sources).
// LFOs are shown starting at phase 0; in the synth they follow the tempo clock.
export function sourceAt(id, t, sound, { velocity, baseFrequency }) {
  const modulator = sound.modulation.modulators.find((item) => item.id === id);
  if (modulator) {
    const map = modulator.polarity === "bipolar" ? (y) => y * 2 - 1 : (y) => y;
    if (modulator.kind === "lfo") {
      const rate = getLfoRate(modulator, sound.tempo || 120);
      const values = sampleLfo(modulator, 512);
      return map(values[Math.floor((((rate * t) % 1) + 1) % 1 * 512) % 512]);
    }
    if (modulator.style === "curve") {
      const values = sampleShape(modulator.shape, 256, { inclusive: true });
      const x = clamp(t / getCurveLength(modulator, sound.tempo || 120), 0, 1);
      return map(values[Math.round(x * 255)]);
    }
    return map(adsrAt(t, modulator, { minAttack: 0.002, tau: (release) => Math.max(release, 0.01) / 4 }));
  }
  if (id === "velocity") return velocity;
  if (id === "keytrack") return clamp(Math.log2(baseFrequency / referenceHz) / 4, -1, 1);
  return 0; // random is new for every note, so it rests at zero here
}

function routesTo(sound, target) {
  return getActiveRoutes(sound.modulation).filter((route) => route.target === target);
}

function sourceLabel(id, sound) {
  return getSourceInfo(id, sound.modulation.modulators)?.label ?? id;
}

// The amp-route factor (tremolo, velocity...) at time t, as the engine
// applies it: each route multiplies by (base + scale x source).
export function ampRoutesAt(t, sound, context) {
  return routesTo(sound, "amp").reduce((product, route) => {
    const source = getSourceInfo(route.source, sound.modulation.modulators);
    const strength = Math.min(1, Math.abs(route.amount) / 100);
    const half = source?.bipolar ? strength / 2 : 0;
    const scale = (source?.bipolar ? strength / 2 : strength) * Math.sign(route.amount);
    const base = route.amount >= 0 ? 1 - strength + half : 1 - half;
    return product * (base + scale * sourceAt(route.source, t, sound, context));
  }, 1);
}

// Filter 1's cutoff at time t: Hz routes add, octave routes and key tracking
// multiply (the biquad's frequency and detune).
export function cutoffAt(t, sound, context) {
  const hz = routesTo(sound, "filterHz").reduce((sum, route) => sum + route.amount * sourceAt(route.source, t, sound, context), sound.filterCutoff);
  const octaves = routesTo(sound, "filter").reduce((sum, route) => sum + route.amount * sourceAt(route.source, t, sound, context), 0);
  return Math.max(0, hz) * 2 ** (0.5 * Math.log2(context.baseFrequency / referenceHz) + octaves);
}

// Seconds per repeat of the lowest oscillator, so frames can start on a
// whole period and the waveform holds still.
export function lowestPeriod(sound, baseFrequency) {
  const octaves = sound.oscillators.filter((osc) => osc.enabled).map((osc) => osc.octave + (osc.semi ?? 0) / 12);
  if (sound.sample?.enabled && sound.sample.tables?.length) octaves.push(sound.sample.octave ?? 0);
  return 1 / (baseFrequency * 2 ** (octaves.length ? Math.min(...octaves) : 0));
}

// --- Formulas ---------------------------------------------------------------------

function tableName(osc) {
  if (osc.table === "pair") return "pair";
  return builtInTables.find((table) => table.id === osc.table)?.label.replace(/→/g, "to") ?? "table";
}

const waveSeries = {
  sine: String.raw`\sin\theta`,
  saw: String.raw`-\tfrac{2}{\pi}\sum_{n=1}^{64} \tfrac{\sin n\theta}{n}`,
  square: String.raw`\tfrac{4}{\pi}\sum_{n\ \text{odd}} \tfrac{\sin n\theta}{n}`,
  triangle: String.raw`\tfrac{8}{\pi^2}\sum_{n\ \text{odd}} (-1)^{\frac{n-1}{2}} \tfrac{\sin n\theta}{n^2}`,
  draw: String.raw`\sum_{n=1}^{64} a_n \sin(n\theta + \varphi_n)\ \text{(your drawn cycle)}`,
};

const distortionCurves = {
  softClip: (a) => String.raw`y = \frac{\tanh(${n(a, 1)}\,x)}{\tanh ${n(a, 1)}}`,
  hardClip: (a) => String.raw`y = \operatorname{clip}_{[-1,1]}(${n(a * 0.25, 2)}\,x)`,
  foldback: (a, drive) => String.raw`y = \operatorname{fold}_{${n(0.35 + (1 - drive) * 0.55, 2)}}(${n(a * 0.16, 2)}\,x)\ \text{(peaks reflect back)}`,
  asymmetric: (a, drive) => String.raw`y = \frac{\tanh\big(${n(a, 1)}(x + ${n((0.6 * drive) / a, 3)})\big)}{\tanh ${n(a, 1)}}`,
  fuzz: (a, drive) => String.raw`y = \operatorname{sign}(x)\big(1 - e^{-${n(1 + drive * 80, 1)}|x|}\big)`,
};

// `resonance` is 0–100 % (lib/resonance.js); the formulas show its units.
function filterFormula(type, cutoff, resonance) {
  const native = resonanceToNative(type, resonance);
  if (type === "formant") return String.raw`H = \sum_{i=1}^{3} \ell_i\,\text{BP}(F_i, Q = ${n(4 + native * 1.4, 1)})`;
  if (type === "comb") return String.raw`y(t) = 0.6\big(x(t) + y_d\big),\ y_d = x(t - D) + ${n(clamp(native / 19, 0, 0.95))}\,y_d(t - D)`;
  const q = type === "bandpass" || type === "notch" ? n(native, 2) : n(10 ** (native / 20), 2);
  const core = String.raw`\sqrt{(1-x^2)^2 + (x/Q)^2}`;
  const top = type === "highpass" ? "x^2" : type === "bandpass" ? "x/Q" : type === "notch" ? "|1-x^2|" : "1";
  return String.raw`|H(f)| = \frac{${top}}{${core}},\ \ x = \frac{f}{c},\ Q = ${q}`;
}

// One line per route to these targets, for the stage they change: source,
// target and amount, with the amount it adds at time t. Random is a new
// value for every note, so it is shown at 0.
function routeNodes(sound, targets, context, t, idPrefix) {
  return getActiveRoutes(sound.modulation)
    .filter((route) => targets.includes(route.target))
    .map((route, i) => {
      const target = getModTarget(route.target);
      const decimals = target?.decimals ?? 2;
      const now = route.amount * sourceAt(route.source, t, sound, context);
      const sign = route.amount >= 0 ? "+" : "";
      return {
        id: `${idPrefix}-route${i}`,
        title: "route",
        note: route.source === "random" ? "random: a new value each note, shown at 0" : undefined,
        tex: String.raw`\text{${tex(sourceLabel(route.source, sound))}} \to \text{${tex(target?.label ?? route.target)}}\ \ ${sign}${n(route.amount, decimals)}\,\text{${tex(target?.unit ?? "")}}`,
        value: `${now >= 0 ? "+" : ""}${n(now, decimals)} ${target?.unit ?? ""}`.trim(),
      };
    });
}

function routeTerm(route, sound) {
  const target = getModTarget(route.target);
  return String.raw`${n(route.amount, target?.decimals ?? 2)}\,\text{${tex(sourceLabel(route.source, sound))}}`;
}

// The formula tree for a sound. Each node: { id, stage?, title, tex, value?, children? }.
// Every symbol and function the formulas can use, with its definition. The
// panel lists the ones the current sound's formulas actually contain
// (`test` looks for the symbol in their TeX).
const glossary = [
  { test: /\\text\{out\}/, sym: String.raw`\text{out}(t)`, def: String.raw`\text{one note's output at time } t \text{ seconds after it starts, before the shared effects}` },
  { test: /x\(t\)/, sym: String.raw`x(t)`, def: String.raw`\text{the raw sound: every source added together}` },
  { test: /\\text\{Env\}/, sym: String.raw`\text{Env}(t)`, def: String.raw`\text{the volume curve: } \text{Env}(t) = a(t)\cdot\textstyle\prod_r(b_r + s_r\,\text{src}_r(t))\cdot G` },
  { test: /\\text\{Filter\}/, sym: String.raw`\text{Filter}_{c}(y)`, def: String.raw`Y(f)\,H_1(f)\ \text{: each frequency } f \text{ of } y \text{ scaled by the filter's response at cutoff } c` },
  { test: /\\text\{Drive\}/, sym: String.raw`\text{Drive}(y)`, def: String.raw`\text{the curve under Drive applied to every sample: } y \mapsto \text{curve}(y) \text{ (} y \text{ itself when off)}` },
  { test: /\\text\{Tone\}/, sym: String.raw`\text{Tone}(y)`, def: String.raw`\text{crush, then ring, then the tone low-pass, each only if on (} y \text{ itself when all off)}` },
  { test: /osc_k|osc\}_k|osc\}_1|osc\d/, sym: String.raw`\text{osc}_k(t)`, def: String.raw`\text{oscillator } k\text{, numbered in list order: } g_k\,w_k(\theta_k(t))\text{, its gain times its wave at its phase}` },
  { test: /\\text\{noise\}/, sym: String.raw`\text{noise}(t)`, def: String.raw`\text{white noise passed through the noise filter, times its level}` },
  { test: /\\text\{white\}/, sym: String.raw`\text{white}`, def: String.raw`\text{a new random value in } [-1, 1] \text{ every sample (all frequencies equally loud)}` },
  { test: / \* /, sym: String.raw`h * x`, def: String.raw`\text{convolution: } x \text{ filtered by } h,\ (h*x)(t) = \textstyle\int h(\tau)\,x(t-\tau)\,d\tau` },
  { test: /\\text\{object\}/, sym: String.raw`\text{object}(t)`, def: String.raw`\text{the struck object: a sum of ringing modes, each a decaying sine}` },
  { test: /\\theta/, sym: String.raw`\theta`, def: String.raw`\text{phase in radians; } 2\pi \text{ is one full cycle, so } \theta = 2\pi f t` },
  { test: /w_\\text|w\(\\theta\)|w_\{?[a-z]/, sym: String.raw`w(\theta)`, def: String.raw`\text{one cycle of the wave shape, repeating every } 2\pi\text{, between } -1 \text{ and } 1` },
  { test: /\\sin/, sym: String.raw`\sin`, def: String.raw`\text{sine, the pure tone: one frequency, no overtones}` },
  { test: /\\sum/, sym: String.raw`\textstyle\sum_{n}`, def: String.raw`\text{add up the term for every } n \text{ in the range shown}` },
  { test: /\\prod/, sym: String.raw`\textstyle\prod_r`, def: String.raw`\text{multiply the term for every route } r` },
  { test: /n\\ \\text\{odd\}/, sym: String.raw`n\ \text{odd}`, def: String.raw`n = 1, 3, 5, \dots \text{ (up to the highest that fits under half the sample rate)}` },
  { test: /a_n/, sym: String.raw`a_n,\ \varphi_n`, def: String.raw`\text{the strength and phase offset of harmonic } n \text{ of your drawn cycle}` },
  { test: /T_\\text|T\(\\theta\)/, sym: String.raw`T(\theta)`, def: String.raw`\text{the wavetable's wave at the current Position, blended from two neighbouring frames}` },
  { test: /F_k/, sym: String.raw`F_k,\ N`, def: String.raw`\text{frame } k \text{ of the table (one cycle each), } k = 0 \dots N-1;\ N \text{ frames in all}` },
  { test: /\\phi\(/, sym: String.raw`\phi(\theta),\ w\circ\phi`, def: String.raw`\text{Shape: the phase warped so the half-cycle comes earlier or later; } w\circ\phi \text{ means } w(\phi(\theta))` },
  { test: /\\beta/, sym: String.raw`\beta`, def: String.raw`\text{how far Position sits between frame } k \text{ and } k+1 \text{ (0 to 1)}` },
  { test: /(^|[^_a-z])f(?![_a-z])/, sym: String.raw`f`, def: String.raw`\text{the oscillator's frequency in hertz (cycles per second)}` },
  { test: /f_m/, sym: String.raw`f_m,\ I`, def: String.raw`\text{FM: the modulator's frequency and the index, how far it swings the phase}` },
  { test: /f_\\text\{low\}/, sym: String.raw`f_\text{low}`, def: String.raw`\text{the lowest oscillator's frequency}` },
  { test: /f_s/, sym: String.raw`f_s`, def: String.raw`\text{the sample rate, samples per second (usually } 44100 \text{ or } 48000\text{)}` },
  { test: /\\int/, sym: String.raw`\textstyle\int \dots dt`, def: String.raw`\text{the running total over time: phase adds up the frequency at every instant}` },
  { test: /f_i/, sym: String.raw`f_i`, def: String.raw`\text{the frequency of unison copy } i,\ i = 0 \dots \text{copies} - 1` },
  { test: /p = /, sym: String.raw`p`, def: String.raw`\text{pan: } -1 \text{ fully left, } 0 \text{ centre, } 1 \text{ fully right}` },
  { test: /a_m e/, sym: String.raw`a_m,\ r_m,\ \tau_m`, def: String.raw`\text{mode } m\text{: its strength, its frequency as a multiple of } f\text{, and its decay time (falls to } 1/e \approx 37\%\text{)}` },
  { test: /a\(t\)/, sym: String.raw`a(t)`, def: String.raw`\text{ADSR: rises to 1 over A, falls to S over D, holds, then decays to 0 over R after release}` },
  { test: /\\Delta t/, sym: String.raw`\Delta t`, def: String.raw`\text{time since the key was released}` },
  { test: /b_r/, sym: String.raw`b_r,\ s_r,\ \text{src}_r(t)`, def: String.raw`\text{route } r\text{: its resting value, its amount, and its source (an LFO or envelope, } -1 \dots 1 \text{ or } 0 \dots 1\text{)}` },
  { test: /(^|[^a-z\\])G\b/, sym: String.raw`G`, def: String.raw`\text{a fixed gain that brings the level into the filter to about } 0.45` },
  { test: /c\(t\)/, sym: String.raw`c(t)`, def: String.raw`\text{the cutoff in hertz at time } t\text{, following the note's pitch by half an octave per octave}` },
  { test: /\\log_2/, sym: String.raw`\log_2`, def: String.raw`\text{how many doublings: } \log_2 x = y \iff 2^y = x` },
  { test: /H(_\d)?[ =(]|\|H/, sym: String.raw`H(f),\ |H(f)|`, def: String.raw`\text{the filter's response: how much it scales frequency } f \text{ (1 passes, 0 removes)}` },
  { test: /x = \\frac\{f\}\{c\}/, sym: String.raw`x = f/c`, def: String.raw`\text{inside a filter's formula: the frequency as a multiple of the cutoff (1 at the cutoff), not the sound } x(t)` },
  { test: /Q/, sym: String.raw`Q`, def: String.raw`\text{resonance: how sharp the peak at the cutoff is; } Q = 0.707 \text{ is flat}` },
  { test: /\\text\{BP\}/, sym: String.raw`\text{BP}(F, Q)`, def: String.raw`\text{a band-pass: passes a band around } F\text{, narrower as } Q \text{ rises}` },
  { test: /\\ell_i|F_i/, sym: String.raw`F_i,\ \ell_i`, def: String.raw`\text{formant } i\text{: the vowel's resonant frequency and its level}` },
  { test: /D = |x\(t - D\)/, sym: String.raw`D,\ y_d`, def: String.raw`\text{comb: the delay in seconds and the delayed, fed-back signal}` },
  { test: /\\tanh/, sym: String.raw`\tanh u`, def: String.raw`\frac{e^u - e^{-u}}{e^u + e^{-u}}\text{: follows } u \text{ near 0, flattens smoothly toward } \pm 1` },
  { test: /clip/, sym: String.raw`\operatorname{clip}_{[-1,1]}(u)`, def: String.raw`\max(-1, \min(1, u))\text{: cut flat at } \pm 1` },
  { test: /fold/, sym: String.raw`\operatorname{fold}_h(u)`, def: String.raw`\tfrac{u}{h} \text{ if } |u| \le h\text{, else } \tfrac{1}{h}\Big(\big|\,|(u-h) \bmod 4h| - 2h\big| - h\Big)\text{: past } \pm h \text{ the wave reflects back}` },
  { test: /sign/, sym: String.raw`\operatorname{sign}(u)`, def: String.raw`1 \text{ if } u > 0,\ -1 \text{ if } u < 0,\ 0 \text{ at } 0` },
  { test: /round/, sym: String.raw`\operatorname{round}(u)`, def: String.raw`\text{the nearest whole number}` },
  { test: /e\^|e_\{|e\^\{/, sym: String.raw`e`, def: String.raw`\text{Euler's number} \approx 2.718\text{; } e^{-t/\tau} \text{ is a decay that loses 63\% every } \tau` },
  { test: /(^|[^a-z])A = /, sym: String.raw`A`, def: String.raw`\text{the drive amount turned into the curve's input gain}` },
];

export function buildFormulaTree(sound, context, t, { ottDepth = 0 } = {}) {
  const { baseFrequency: f0 } = context;
  const enabledOscillators = sound.oscillators.filter((osc) => osc.enabled);
  const modal = sound.modal?.enabled ? sound.modal : null;
  const sampler = sound.sample?.enabled && sound.sample.tables?.length ? sound.sample : null;
  // The oscillators as one sum over the N that are on (k numbers them in
  // order; each row names its slot), then noise and the object.
  const oscillatorCount = enabledOscillators.length;
  const sourceTerms = [
    ...(oscillatorCount === 1 ? [String.raw`\text{osc}_1(t)`] : oscillatorCount > 1 ? [String.raw`\sum_{k=1}^{${oscillatorCount}} \text{osc}_k(t)`] : []),
    ...(sound.noiseEnabled && sound.noiseLevel > 0 ? [String.raw`\text{noise}(t)`] : []),
    ...(modal ? [String.raw`\text{object}(t)`] : []),
    ...(sampler ? [String.raw`\text{sample}(t)`] : []),
  ];

  const oscillatorNodes = enabledOscillators.map((osc, index) => {
    const semi = osc.semi ?? 0;
    const frequency = f0 * 2 ** osc.octave * 2 ** (semi / 12) * 2 ** (osc.detune / 1200);
    const unison = Math.max(1, Math.round(osc.unison || 1));
    const isTable = osc.type === "table";
    const skewed = Math.abs(osc.skew ?? 0) > 0.001;
    const wave = String.raw`${isTable ? String.raw`T_\text{${tableName(osc)}}` : String.raw`w_\text{${osc.type}}`}${skewed ? String.raw`\circ\phi` : ""}`;
    const phase = osc.mod === "fm" && osc.fmIndex > 0 ? String.raw`2\pi \!\int\! \big(f + ${n(osc.fmIndex)} f_m \sin 2\pi f_m t\big)dt` : String.raw`2\pi\,${n(frequency, 2)}\,t`;
    const children = [
      { id: `osc${osc.id}-f`, title: "f", tex: String.raw`${n(f0, 2)} \cdot 2^{${osc.octave}}${semi ? String.raw` \cdot 2^{${semi}/12}` : ""} \cdot 2^{${osc.detune}/1200} = ${n(frequency, 2)}\ \text{Hz}` },
      isTable
        ? {
            id: `osc${osc.id}-w`,
            title: "table",
            tex: String.raw`T(\theta) = (1-\beta)F_k(\theta) + \beta F_{k+1}(\theta),\ k + \beta = ${n(osc.tablePosition ?? 0)}\,(N-1)`,
          }
        : { id: `osc${osc.id}-w`, title: `w_${osc.type}`, tex: String.raw`w(\theta) = ${waveSeries[osc.type] ?? waveSeries.saw}` },
    ];
    if (skewed) {
      const middle = n((1 + osc.skew) / 2, 2);
      children.push({ id: `osc${osc.id}-skew`, title: "shape", tex: String.raw`\theta \to \phi(\theta) = \begin{cases} \pi\theta / (2\pi \cdot ${middle}) & \theta < 2\pi \cdot ${middle} \\ \pi + \pi(\theta - 2\pi \cdot ${middle}) / (2\pi(1 - ${middle})) & \text{otherwise} \end{cases}` });
    }
    if (unison > 1) children.push({ id: `osc${osc.id}-u`, title: "unison", tex: String.raw`${unison}\ \text{copies},\ f_i = f \cdot 2^{${n(osc.unisonSpread ?? 20, 0)}(i/${unison - 1} - 1/2)/1200}` });
    if (osc.mod === "fm") children.push({ id: `osc${osc.id}-fm`, title: "FM", tex: String.raw`f_m = ${n(osc.modRatio || 1)} f,\ \ \text{index } I = ${n(osc.fmIndex)}` });
    if (osc.mod === "sync") children.push({ id: `osc${osc.id}-sync`, title: "sync", tex: String.raw`\text{runs at } ${n(osc.syncRatio)} f,\ \text{restarts every } 1/f` });
    if (Math.abs(osc.pan || 0) > 0.01) children.push({ id: `osc${osc.id}-pan`, title: "pan", tex: String.raw`p = ${n(osc.pan)}` });
    return { id: `osc${osc.id}`, title: `osc${index + 1}(t)`, note: `Osc ${osc.id}`, tex: String.raw`${n(osc.gain)} \cdot ${wave}\big(${phase}\big)`, children };
  });

  const sourceChildren = [...oscillatorNodes, ...routeNodes(sound, ["pitch", "position"], context, t, "src")];
  if (sound.noiseEnabled && sound.noiseLevel > 0) {
    sourceChildren.push({
      id: "noise",
      title: "noise(t)",
      tex: String.raw`${n(sound.noiseLevel, 3)}${sound.noiseDecay > 0 ? String.raw` e^{-4.6t/${n(sound.noiseDecay, 3)}}` : ""} \cdot \text{${sound.noiseFilterType}}_{${n(sound.noiseColor, 0)}\,\text{Hz},\ Q=${n(sound.noiseResonance, 1)}} * \text{white}`,
    });
  }
  if (modal) {
    const modes = getModalSpectrum(modal);
    const shape = modalShapes.find((item) => item.id === modal.shape)?.label ?? modal.shape;
    const material = modalMaterials.find((item) => item.id === modal.material)?.label ?? modal.material;
    sourceChildren.push({
      id: "object",
      title: "object(t)",
      tex: String.raw`${n(modal.level)} \sum_{m=1}^{${modes.length}} a_m e^{-t/\tau_m} \sin(2\pi r_m f t)`,
      children: [
        ...modes.slice(0, 6).map((mode, i) => ({
          id: `mode${i}`,
          title: `mode ${i + 1}`,
          tex: String.raw`r = ${n(mode.ratio, 3)},\ a = ${n(mode.amp, 3)},\ \tau = ${n(mode.decay, 2)}\,\text{s}`,
        })),
        {
          id: "mallet",
          title: "mallet",
          note: "playing harder makes the mallet harder (brighter)",
          tex: String.raw`\text{hardness } ${n(modal.hardness)} \times (0.6 + 0.4 \cdot \text{velocity } ${n(context.velocity)})`,
        },
      ],
      note: `${material} ${shape.toLowerCase()}`,
    });
  }

  if (sampler) {
    const stereo = sampler.tables.length > 1;
    const frequency = f0 * 2 ** (sampler.octave ?? 0);
    const cut = { pitch: "one cycle at its pitch", chunk: "fixed chunks", spectral: "its tone colour" }[sampler.method] ?? sampler.method;
    sourceChildren.push({
      id: "sample",
      title: "sample(t)",
      note: `"${sampler.sampleName}", ${n(sampler.start, 2)}–${n(sampler.end, 2)} s cut into ${sampler.frames} frames (${cut})${sampler.reverse ? ", reversed" : ""}${stereo ? ", left and right tables panned apart" : ""}`,
      tex: String.raw`${n(sampler.level)} \cdot T_\text{sample}\big(2\pi\,${n(frequency, 2)}\,t\big),\ \text{Position } ${n(sampler.position)}`,
      children: [
        {
          id: "sample-table",
          title: "table",
          tex: String.raw`T(\theta) = (1-\beta)F_k(\theta) + \beta F_{k+1}(\theta),\ k + \beta = ${n(sampler.position)}\,(N-1),\ N = ${sampler.frames}`,
        },
      ],
    });
  }

  // Envelope and level routes.
  const a = ampAt(t, sound);
  const ampFactor = ampRoutesAt(t, sound, context);
  const ampRoutes = routesTo(sound, "amp");
  const envelopeNode = {
    id: "env",
    stage: "envelope",
    title: "Env(t)",
    tex: String.raw`a(t)${ampRoutes.length ? String.raw` \cdot \prod_r \big(b_r + s_r\,\text{src}_r(t)\big)` : ""} \cdot G`,
    value: n(a * ampFactor, 3),
    children: [
      {
        id: "adsr",
        title: "a(t)",
        tex: String.raw`\text{A } ${n(Math.max(sound.attack, 0.006), 3)}\text{s} \nearrow 1,\ \text{D } ${n(sound.decay, 3)}\text{s} \searrow ${n(sound.sustain)},\ \text{R } e^{-5\Delta t/${n(clamp(sound.release, 0.045, 2.5))}}`,
        value: n(a, 3),
      },
      ...ampRoutes.map((route, i) => ({ id: `amp${i}`, title: "route", tex: String.raw`\text{${tex(sourceLabel(route.source, sound))}} \to \text{Volume}\ ${n(route.amount, 0)}\%` })),
      ...(sound.noiseSnap && sound.noiseSnap !== "off"
        ? [{ id: "snap", title: "snap", note: `a short ${sound.noiseSnap} burst added at the start of the note`, tex: String.raw`+\ \text{${sound.noiseSnap} burst},\ e^{-t/\tau} \text{ noise, high-passed}` }]
        : []),
      { id: "gain", title: "G", tex: String.raw`\text{input gain: brings the filtered level to } \approx 0.45` },
    ],
  };

  // Filter 1 (and 2).
  const filterOn = sound.filterEnabled !== false;
  const hzRoutes = routesTo(sound, "filterHz");
  const octRoutes = routesTo(sound, "filter");
  const c = cutoffAt(t, sound, context);
  const cutoffTex = String.raw`c(t) = \big(${n(sound.filterCutoff, 0)}${hzRoutes.map((route) => ` + ${routeTerm(route, sound)}(t)`).join("")}\big) \cdot 2^{\frac{1}{2}\log_2(f/261.6)${octRoutes.map((route) => ` + ${routeTerm(route, sound)}(t)`).join("")}}`;
  const filterChildren = filterOn
    ? [
        ...(sound.filterType === "formant" || sound.filterType === "comb" ? [] : [{ id: "cutoff", title: "c(t)", tex: cutoffTex, value: `${n(c, 0)} Hz` }]),
        ...(sound.filterType === "formant" ? [{ id: "vowel", title: "vowel", tex: String.raw`\text{position } ${n(sound.filterVowel)} \text{ along A E I O U}` }] : []),
        ...(sound.filterType === "comb" ? [{ id: "tune", title: "D", tex: String.raw`D = 1 / \big(${n(sound.filterCutoff, 0)} \cdot f / 261.6\big)` }] : []),
      ]
    : [];
  if (sound.filter2Enabled) {
    filterChildren.push({
      id: "filter2",
      title: `Filter 2 (${sound.filter2Routing === "parallel" ? "parallel" : "series"})`,
      tex: `${sound.filter2Routing === "parallel" ? "H = 0.7(H_1 + H_2),\\ " : "H = H_1 H_2,\\ "}${filterFormula(sound.filter2Type, sound.filter2Cutoff, sound.filter2Resonance)}`,
      value: `${n(sound.filter2Cutoff, 0)} Hz`,
    });
    filterChildren.push(...routeNodes(sound, ["filter2"], context, t, "f2"));
  }
  const filterNode = {
    id: "filter",
    stage: "filter",
    title: filterOn ? `Filter (${sound.filterType})` : "Filter 1 (off)",
    tex: filterOn ? filterFormula(sound.filterType, c, sound.filterResonance) : String.raw`H_1 = 1`,
    children: filterChildren,
  };

  // Drive and the stages after it.
  const driveOn = sound.driveEnabled !== false;
  const amount = 1 + sound.drive * 64;
  const driveActive = driveOn && (sound.drive > 0.02 || sound.distortionType !== "softClip");
  const driveNode = {
    id: "drive",
    stage: "drive",
    title: driveOn ? `Drive (${sound.distortionType})` : "Drive (off)",
    tex: driveActive ? distortionCurves[sound.distortionType]?.(amount, sound.drive) ?? "" : String.raw`y = x`,
    children: [
      ...(driveOn && sound.filterDrive > 0.001 ? [{ id: "pre", title: "pre-filter", tex: String.raw`\text{before the filter: } \frac{\tanh(${n(1 + sound.filterDrive * 32, 1)}x)}{\tanh ${n(1 + sound.filterDrive * 32, 1)}}` }] : []),
      ...(driveActive ? [{ id: "amount", title: "A", tex: String.raw`A = 1 + 64 \cdot ${n(sound.drive)} = ${n(amount, 1)}` }] : []),
      ...(driveOn ? routeNodes(sound, ["drive"], context, t, "drive") : []),
    ],
  };

  const toneChildren = [];
  if (sound.bitcrushEnabled && sound.bitcrushAmount > 0.001) {
    toneChildren.push({ id: "crush", title: "crush", tex: String.raw`y = \frac{\operatorname{round}(x\,2^{${sound.bitcrushBits - 1}})}{2^{${sound.bitcrushBits - 1}}},\ \ \text{held at} \approx ${n((1 - sound.bitcrushAmount * 0.92) * 100, 0)}\%\ f_s` });
  }
  if (sound.ringModEnabled && sound.ringModMix > 0.001) {
    toneChildren.push({ id: "ring", title: "ring", tex: String.raw`y = ${n(1 - sound.ringModMix)}\,x + ${n(sound.ringModMix)}\,x \sin(2\pi \cdot ${n(sound.ringModRatio)} f_\text{low} t)` });
  }
  const toneOn = driveOn && (sound.toneCutoff < 20000 || sound.toneResonance > 0);
  if (toneOn) toneChildren.push({ id: "tonef", title: "tone", tex: filterFormula("lowpass", sound.toneCutoff, sound.toneResonance), value: `${n(sound.toneCutoff, 0)} Hz` });
  const toneNode = {
    id: "tone",
    stage: "tone",
    title: "Crush · ring · tone",
    tex: toneChildren.length ? String.raw`\text{${[sound.bitcrushEnabled && sound.bitcrushAmount > 0.001 ? "crush" : "", sound.ringModEnabled && sound.ringModMix > 0.001 ? "ring" : "", toneOn ? "tone" : ""].filter(Boolean).join(" → ")}}` : String.raw`y = x\ \text{(nothing here)}`,
    children: toneChildren,
  };

  const shared = [
    ottDepth > 0.001 ? `dynamics ${n(ottDepth)}` : "",
    sound.chorusEnabled && sound.chorusMix > 0.001 ? `chorus ${n(sound.chorusMix)}` : "",
    sound.delayEnabled && sound.delayMix > 0.001 ? `delay ${n(sound.delayMix)}` : "",
    sound.reverbEnabled && sound.reverbMix > 0.001 ? `reverb ${n(sound.reverbMix)}` : "",
  ].filter(Boolean);

  const top = String.raw`\text{out}(t) = \text{Tone}\Big(\text{Drive}\big(\text{Filter}_{c(t)}\big(\text{Env}(t) \cdot x(t)\big)\big)\Big)`;
  const nodes = [{ id: "source", stage: "source", title: "Sources", tex: String.raw`x(t) = ${sourceTerms.join(" + ") || "0"}`, children: sourceChildren }, envelopeNode, filterNode, driveNode, toneNode];
  const allTex = [top];
  const collect = (node) => {
    allTex.push(node.tex ?? "", node.title ?? "");
    node.children?.forEach(collect);
  };
  nodes.forEach(collect);
  const used = allTex.join(" ");

  return {
    glossary: glossary.filter((entry) => entry.test.test(used)).map(({ sym, def }) => ({ sym, def })),
    top,
    nodes,
    shared,
    // Each routed modulator and what it moves (unrouted ones do nothing).
    // Pan routes move the note left or right, which the mono graphs don't show.
    modulators: sound.modulation.modulators
      .map((item) => {
        const targets = [...new Set(getActiveRoutes(sound.modulation).filter((route) => route.source === item.id).map((route) => getModTarget(route.target)?.label ?? route.target))];
        return targets.length ? `${getModulatorLabel(item.id)} → ${targets.join(", ")}` : null;
      })
      .filter(Boolean),
    panRouted: getActiveRoutes(sound.modulation).some((route) => route.target === "pan"),
  };
}
