// The math behind a sound, read from the same `sound` object the engine
// plays: formulas (as TeX) with this patch's numbers, and the modulation
// values at a moment of the note. The graphs come from the engine itself
// (renderStageTaps); this file only explains them.
import { getActiveRoutes, getCurveLength, getLfoRate, getModulatorLabel, getSourceInfo, modTargets, sampleLfo } from "../lib/modulation.js";
import { getModalSpectrum, modalMaterials, modalShapes } from "../lib/modal.js";
import { sampleShape } from "./shapes.js";
import { builtInTables } from "./wavetables.js";

export const noteOffTime = 0.8;
export const timelineEnd = 1.8;
const referenceHz = 261.63;

const n = (value, decimals = 2) => {
  const text = Number(value).toFixed(decimals);
  return decimals > 0 ? text.replace(/\.?0+$/, "") : text;
};
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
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
  return 0; // mod wheel, aftertouch and random rest at zero here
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
  const octaves = sound.oscillators.filter((osc) => osc.enabled).map((osc) => osc.octave);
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
  foldback: (a) => String.raw`y = \operatorname{fold}(${n(a * 0.16, 2)}\,x)\ \text{(peaks reflect back)}`,
  asymmetric: (a, drive) => String.raw`y = \frac{\tanh\big(${n(a, 1)}(x + ${n((0.6 * drive) / a, 3)})\big)}{\tanh ${n(a, 1)}}`,
  fuzz: (a, drive) => String.raw`y = \operatorname{sign}(x)\big(1 - e^{-${n(1 + drive * 80, 1)}|x|}\big)`,
};

function filterFormula(type, cutoff, resonance) {
  if (type === "formant") return String.raw`H = \sum_{i=1}^{3} \ell_i\,\text{BP}(F_i, Q = ${n(4 + resonance * 1.4, 1)})`;
  if (type === "comb") return String.raw`y(t) = 0.6\big(x(t) + y_d\big),\ y_d = x(t - D) + ${n(clamp(resonance / 19, 0, 0.95))}\,y_d(t - D)`;
  const q = type === "bandpass" ? n(resonance, 2) : n(10 ** (resonance / 20), 2);
  const core = String.raw`\sqrt{(1-x^2)^2 + (x/${q})^2}`;
  const top = type === "highpass" ? "x^2" : type === "bandpass" ? `x/${q}` : type === "notch" ? "|1-x^2|" : "1";
  return String.raw`|H(f)| = \frac{${top}}{${core}},\ \ x = \frac{f}{c}`;
}

function routeTerm(route, sound) {
  const target = modTargets.find((item) => item.id === route.target);
  return String.raw`${n(route.amount, target?.decimals ?? 2)}\,\text{${tex(sourceLabel(route.source, sound))}}`;
}

// The formula tree for a sound. Each node: { id, stage?, title, tex, value?, children? }.
export function buildFormulaTree(sound, context, t) {
  const { baseFrequency: f0 } = context;
  const enabledOscillators = sound.oscillators.filter((osc) => osc.enabled);
  const modal = sound.modal?.enabled ? sound.modal : null;
  // The oscillators as one sum over the N that are on (k numbers them in
  // order; each row names its slot), then noise and the object.
  const oscillatorCount = enabledOscillators.length;
  const sourceTerms = [
    ...(oscillatorCount === 1 ? [String.raw`\text{osc}_1(t)`] : oscillatorCount > 1 ? [String.raw`\sum_{k=1}^{${oscillatorCount}} \text{osc}_k(t)`] : []),
    ...(sound.noiseEnabled && sound.noiseLevel > 0 ? [String.raw`\text{noise}(t)`] : []),
    ...(modal ? [String.raw`\text{object}(t)`] : []),
  ];

  const oscillatorNodes = enabledOscillators.map((osc, index) => {
    const frequency = f0 * 2 ** osc.octave * 2 ** (osc.detune / 1200);
    const unison = Math.max(1, Math.round(osc.unison || 1));
    const isTable = osc.type === "table";
    const wave = isTable ? String.raw`T_\text{${tableName(osc)}}` : String.raw`w_\text{${osc.type}}`;
    const phase = osc.mod === "fm" && osc.modAmount > 0 ? String.raw`2\pi \!\int\! \big(f + ${n(osc.modAmount)} f_m \sin 2\pi f_m t\big)dt` : String.raw`2\pi\,${n(frequency, 2)}\,t`;
    const children = [
      { id: `osc${osc.id}-f`, title: "f", tex: String.raw`${n(f0, 2)} \cdot 2^{${osc.octave}} \cdot 2^{${osc.detune}/1200} = ${n(frequency, 2)}\ \text{Hz}` },
      isTable
        ? {
            id: `osc${osc.id}-w`,
            title: "table",
            tex: String.raw`T(\theta) = (1-\beta)F_k(\theta) + \beta F_{k+1}(\theta),\ k + \beta = ${n(osc.tablePosition ?? 0)}\,(N-1)`,
          }
        : { id: `osc${osc.id}-w`, title: `w_${osc.type}`, tex: String.raw`w(\theta) = ${waveSeries[osc.type] ?? waveSeries.saw}` },
    ];
    if (unison > 1) children.push({ id: `osc${osc.id}-u`, title: "unison", tex: String.raw`${unison}\ \text{copies},\ f_i = f \cdot 2^{${n(osc.unisonSpread ?? 20, 0)}(i/${unison - 1} - 1/2)/1200}` });
    if (osc.mod === "fm") children.push({ id: `osc${osc.id}-fm`, title: "FM", tex: String.raw`f_m = ${n(osc.modRatio || 1)} f,\ \ \text{index } I = ${n(osc.modAmount)}` });
    if (osc.mod === "sync") children.push({ id: `osc${osc.id}-sync`, title: "sync", tex: String.raw`\text{runs at } ${n(Math.max(1, osc.modAmount))} f,\ \text{restarts every } 1/f` });
    if (Math.abs(osc.pan || 0) > 0.01) children.push({ id: `osc${osc.id}-pan`, title: "pan", tex: String.raw`p = ${n(osc.pan)}` });
    return { id: `osc${osc.id}`, title: `osc${index + 1}(t)`, note: `Osc ${osc.id}`, tex: String.raw`${n(osc.gain)} \cdot ${wave}\big(${phase}\big)`, children };
  });

  const sourceChildren = [...oscillatorNodes];
  if (sound.noiseEnabled && sound.noiseLevel > 0) {
    sourceChildren.push({
      id: "noise",
      title: "noise(t)",
      tex: String.raw`${n(sound.noiseLevel, 3)} \cdot \text{${sound.noiseFilterType}}_{${n(sound.noiseColor, 0)}\,\text{Hz},\ Q=${n(sound.noiseResonance, 1)}} * \text{white}`,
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
      children: modes.slice(0, 6).map((mode, i) => ({
        id: `mode${i}`,
        title: `mode ${i + 1}`,
        tex: String.raw`r = ${n(mode.ratio, 3)},\ a = ${n(mode.amp, 3)},\ \tau = ${n(mode.decay, 2)}\,\text{s}`,
      })),
      note: `${material} ${shape.toLowerCase()}`,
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
    ],
  };

  const toneChildren = [];
  if (sound.bitcrushEnabled && sound.bitcrushAmount > 0.001) {
    toneChildren.push({ id: "crush", title: "crush", tex: String.raw`y = \frac{\operatorname{round}(x\,2^{${sound.bitcrushBits - 1}})}{2^{${sound.bitcrushBits - 1}}},\ \ \text{held at} \approx ${n((1 - sound.bitcrushAmount * 0.92) * 100, 0)}\%\ f_s` });
  }
  if (sound.ringModEnabled && sound.ringModMix > 0.001) {
    toneChildren.push({ id: "ring", title: "ring", tex: String.raw`y = ${n(1 - sound.ringModMix)}\,x + ${n(sound.ringModMix)}\,x \sin(2\pi \cdot ${n(sound.ringModRatio)} f_\text{low} t)` });
  }
  const toneOn = driveOn && (sound.toneCutoff < 15500 || sound.toneResonance > 1);
  if (toneOn) toneChildren.push({ id: "tonef", title: "tone", tex: filterFormula("lowpass", sound.toneCutoff, sound.toneResonance), value: `${n(sound.toneCutoff, 0)} Hz` });
  const toneNode = {
    id: "tone",
    stage: "tone",
    title: "Crush · ring · tone",
    tex: toneChildren.length ? String.raw`\text{${[sound.bitcrushEnabled && sound.bitcrushAmount > 0.001 ? "crush" : "", sound.ringModEnabled && sound.ringModMix > 0.001 ? "ring" : "", toneOn ? "tone" : ""].filter(Boolean).join(" → ")}}` : String.raw`y = x\ \text{(nothing here)}`,
    children: toneChildren,
  };

  const shared = [
    sound.chorusEnabled && sound.chorusMix > 0.001 ? `chorus ${n(sound.chorusMix)}` : "",
    sound.delayEnabled && sound.delayMix > 0.001 ? `delay ${n(sound.delayMix)}` : "",
    sound.reverbEnabled && sound.reverbMix > 0.001 ? `reverb ${n(sound.reverbMix)}` : "",
  ].filter(Boolean);

  return {
    top: String.raw`\text{out}(t) = \text{Tone}\Big(\text{Drive}\big(\text{Filter}_{c(t)}\big(\text{Env}(t) \cdot (${sourceTerms.join(" + ") || "0"})\big)\big)\Big)`,
    nodes: [{ id: "source", stage: "source", title: "Sources", tex: String.raw`x(t) = ${sourceTerms.join(" + ") || "0"}`, children: sourceChildren }, envelopeNode, filterNode, driveNode, toneNode],
    shared,
    modulators: sound.modulation.modulators.map((item) => getModulatorLabel(item.id)),
  };
}
