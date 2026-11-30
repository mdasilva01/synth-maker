// A shape is a drawable curve over one cycle: points with x and y in [0, 1],
// sorted by x, always starting at x=0 and ending at x=1. "line" interpolates
// between points; "step" holds each point's value until the next one.
// In a "line" shape a point may carry a `bend` (-1 to 1) that curves the
// segment after it: 0 (or none) is straight, above 0 it starts slow and
// speeds up (ease in), below 0 it starts fast and settles (ease out).

import { clamp } from "./helpers.js";

export const MAX_SHAPE_POINTS = 32;

function fromFunction(fn, count = 17) {
  return Array.from({ length: count }, (_, i) => {
    const x = i / (count - 1);
    return { x, y: clamp(fn(x), 0, 1) };
  });
}

function fromSteps(levels) {
  return [
    ...levels.map((y, i) => ({ x: i / levels.length, y })),
    { x: 1, y: levels[levels.length - 1] },
  ];
}

export const shapePresets = {
  sine: { label: "Sine", build: () => ({ curve: "line", points: fromFunction((x) => 0.5 + 0.5 * Math.sin(2 * Math.PI * x)) }) },
  triangle: { label: "Tri", build: () => ({ curve: "line", points: [{ x: 0, y: 0.5 }, { x: 0.25, y: 1 }, { x: 0.75, y: 0 }, { x: 1, y: 0.5 }] }) },
  rampDown: { label: "Saw ↓", build: () => ({ curve: "line", points: [{ x: 0, y: 1 }, { x: 1, y: 0 }] }) },
  rampUp: { label: "Saw ↑", build: () => ({ curve: "line", points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] }) },
  square: { label: "Square", build: () => ({ curve: "step", points: fromSteps([1, 0]) }) },
  zap: { label: "Zap", build: () => ({ curve: "line", points: fromFunction((x) => 0.5 + 0.5 * Math.exp(-7 * x), 13) }) },
  gate: { label: "Gate", build: () => ({ curve: "step", points: fromSteps([1, 0, 1, 1, 0, 1, 0, 0]) }) },
  random: {
    label: "Random",
    build: () => ({ curve: "step", points: fromSteps(Array.from({ length: 8 }, () => Math.round(Math.random() * 8) / 8)) }),
  },
};

export function buildPreset(name) {
  return (shapePresets[name] || shapePresets.sine).build();
}

export function sanitizeShape(shape, fallback) {
  if (!shape || !Array.isArray(shape.points) || shape.points.length < 2) return fallback;

  const curve = shape.curve === "step" ? "step" : "line";
  const points = shape.points
    .slice(0, MAX_SHAPE_POINTS)
    .map((point) => {
      const bend = curve === "line" ? clamp(Number(point.bend) || 0, -1, 1) : 0;
      return { x: clamp(Number(point.x) || 0, 0, 1), y: clamp(Number(point.y) || 0, 0, 1), ...(bend ? { bend } : {}) };
    })
    .sort((a, b) => a.x - b.x);
  points[0].x = 0;
  const last = points[points.length - 1];
  last.x = 1;
  // The last point starts no segment, so it has nothing to bend.
  delete last.bend;

  return { curve, points };
}

// How steep a full bend is: at ±1 a segment's middle sits about 2 % of the
// way along (or 98 %).
const bendSteepness = 8;

// How far along a segment's rise `t` (0–1 across it) has got, given its bend.
export function bendFraction(t, bend = 0) {
  const k = bend * bendSteepness;
  if (Math.abs(k) < 1e-3) return t;
  return (Math.exp(k * t) - 1) / (Math.exp(k) - 1);
}

// The bend that puts a segment's middle `fraction` of the way from its start
// value to its end value (0.5 is straight).
export function bendForMiddle(fraction) {
  const f = clamp(fraction, 0.01, 0.99);
  return clamp((2 * Math.log(1 / f - 1)) / bendSteepness, -1, 1);
}

export function evaluateShape(shape, x) {
  const { points } = shape;
  if (x <= points[0].x) return points[0].y;

  for (let i = 1; i < points.length; i++) {
    const right = points[i];
    if (x <= right.x) {
      const left = points[i - 1];
      if (x === right.x) return right.y;
      if (shape.curve === "step") return left.y;
      return left.y + bendFraction((x - left.x) / (right.x - left.x), left.bend) * (right.y - left.y);
    }
  }

  return points[points.length - 1].y;
}

// Samples y values in [0, 1]. Loops sample x in [0, 1) so the buffer can wrap
// seamlessly; one-shots include x=1 so the curve lands on its final value.
export function sampleShape(shape, count, { inclusive = false } = {}) {
  const values = new Float32Array(count);
  const divisor = inclusive ? count - 1 : count;

  for (let i = 0; i < count; i++) values[i] = evaluateShape(shape, i / divisor);

  return values;
}

// Fourier series of a drawn single-cycle wave, with the DC offset removed and
// the oscillator's phase applied, for audioContext.createPeriodicWave.
// Sine-series amplitude of harmonic n for the standard waves (the
// oscillators' PeriodicWaves and the wavetable builder use these).
export function getHarmonicAmplitude(type, n) {
  if (type === "sine") return n === 1 ? 1 : 0;
  if (type === "saw") return -(2 / Math.PI) * (1 / n);

  if (type === "square") {
    if (n % 2 === 0) return 0;
    return (4 / Math.PI) * (1 / n);
  }

  if (type === "triangle") {
    if (n % 2 === 0) return 0;
    const k = (n - 1) / 2;
    return (8 / (Math.PI * Math.PI)) * ((-1) ** k) * (1 / (n * n));
  }

  return 0;
}

export function shapeToHarmonics(shape, harmonicCount, phaseDegrees) {
  return samplesToHarmonics(sampleShape(shape, 1024), harmonicCount, phaseDegrees);
}

// Fourier coefficients of one sampled cycle (values 0..1), for a PeriodicWave.
export function samplesToHarmonics(samples, harmonicCount, phaseDegrees = 0) {
  const sampleCount = samples.length;
  const real = new Float32Array(harmonicCount + 1);
  const imag = new Float32Array(harmonicCount + 1);
  const phaseRadians = (phaseDegrees * Math.PI) / 180;

  for (let n = 1; n <= harmonicCount; n++) {
    let cosSum = 0;
    let sinSum = 0;

    for (let k = 0; k < sampleCount; k++) {
      const value = samples[k] * 2 - 1;
      const angle = (2 * Math.PI * n * k) / sampleCount;
      cosSum += value * Math.cos(angle);
      sinSum += value * Math.sin(angle);
    }

    const a = (2 / sampleCount) * cosSum;
    const b = (2 / sampleCount) * sinSum;
    const shift = n * phaseRadians;
    real[n] = a * Math.cos(shift) + b * Math.sin(shift);
    imag[n] = b * Math.cos(shift) - a * Math.sin(shift);
  }

  return { real, imag };
}

// Shape (skew, -0.9..0.9) moves the half-cycle point to (1 + skew) / 2,
// stretching the first half of the cycle and squeezing the second: pulse
// width on a square, a triangle leaning toward a saw, a bent sine.
export function skewPhase(t, skew = 0) {
  if (!skew) return t;
  const middle = (1 + Math.max(-0.9, Math.min(0.9, skew))) / 2;
  return t < middle ? (0.5 * t) / middle : 0.5 + (0.5 * (t - middle)) / (1 - middle);
}

// Value (0..1) of a built-in or drawn oscillator wave at cycle position t.
export function waveValueAt(type, drawnShape, t) {
  if (type === "draw" && drawnShape) return evaluateShape(drawnShape, t);
  if (type === "saw") return 1 - t;
  if (type === "square") return t < 0.5 ? 1 : 0;
  if (type === "triangle") return t < 0.25 ? 0.5 + 2 * t : t < 0.75 ? 1.5 - 2 * t : 2 * t - 1.5;
  return 0.5 + 0.5 * Math.sin(2 * Math.PI * t);
}

export function samplesToPoints(values, width, height, padding = 0) {
  const usableHeight = height - padding * 2;
  return Array.from(values, (y, i) => ({ x: (i / (values.length - 1)) * width, y: padding + (1 - y) * usableHeight }));
}

export function pointsToPath(points) {
  return points.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
}

// A smooth curve through the points (Catmull-Rom, as cubic Béziers), for
// traces that should not show the corners between straight segments.
export function smoothPointsToPath(points) {
  if (points.length < 3) return pointsToPath(points);
  const f = (n) => n.toFixed(1);
  const parts = [`M${f(points[0].x)} ${f(points[0].y)}`];
  for (let i = 0; i < points.length - 1; i++) {
    const p0 = points[i - 1] ?? points[i];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[i + 2] ?? p2;
    parts.push(
      `C${f(p1.x + (p2.x - p0.x) / 6)} ${f(p1.y + (p2.y - p0.y) / 6)} ${f(p2.x - (p3.x - p1.x) / 6)} ${f(p2.y - (p3.y - p1.y) / 6)} ${f(p2.x)} ${f(p2.y)}`,
    );
  }
  return parts.join(" ");
}

export function samplesToPath(values, width, height, padding = 0) {
  return pointsToPath(samplesToPoints(values, width, height, padding));
}


// Modulation shapers: what each target means and how a curve value maps to it.
export const shaperTargets = {
  pitch: { label: "Pitch", unit: "st", maxDepth: 24, step: 0.5, bipolar: true },
  filter: { label: "Filter", unit: "oct", maxDepth: 5, step: 0.1, bipolar: true },
  amp: { label: "Volume", unit: "%", maxDepth: 100, step: 1, bipolar: false },
  drive: { label: "Drive", unit: "dB", maxDepth: 18, step: 0.5, bipolar: false },
  pan: { label: "Pan", unit: "%", maxDepth: 100, step: 1, bipolar: true },
  morph: { label: "Morph", unit: "%", maxDepth: 100, step: 1, bipolar: false },
};

// Tempo-synced shaper lengths, in beats (quarter notes) per cycle.
// Every rate and time in the synth is one of these, so all of it follows the
// BPM. The long ones are for slow drifts and sweeps.
export const shaperDivisions = {
  "8/1": { label: "8 bars", beats: 32 },
  "4/1": { label: "4 bars", beats: 16 },
  "2/1": { label: "2 bars", beats: 8 },
  "1/1": { label: "1 bar", beats: 4 },
  "1/2": { label: "1/2", beats: 2 },
  "1/4": { label: "1/4", beats: 1 },
  "1/4D": { label: "1/4 dotted", beats: 1.5 },
  "1/4T": { label: "1/4 triplet", beats: 2 / 3 },
  "1/8": { label: "1/8", beats: 0.5 },
  "1/8D": { label: "1/8 dotted", beats: 0.75 },
  "1/8T": { label: "1/8 triplet", beats: 1 / 3 },
  "1/16": { label: "1/16", beats: 0.25 },
  "1/16T": { label: "1/16 triplet", beats: 1 / 6 },
  "1/32": { label: "1/32", beats: 0.125 },
  // Very short: drum pitch drops and clicks (16 ms at 120 BPM), fast growls.
  "1/64": { label: "1/64", beats: 0.0625 },
  "1/128": { label: "1/128", beats: 0.03125 },
};

// The delay's choices: up to a half note (1 s at 120 BPM). Longer gaps stop
// sounding like an echo of the note and start sounding like a second note.
export const delayDivisions = ["1/32", "1/16T", "1/16", "1/8T", "1/8", "1/8D", "1/4T", "1/4", "1/4D", "1/2"];

// The division nearest (on a log scale) to a length in seconds at a tempo:
// how older patches' Hz and seconds settings become synced ones.
export function nearestDivision(seconds, tempo = 120, choices = Object.keys(shaperDivisions)) {
  const beats = Math.max(1e-6, Number(seconds) || 0.5) / (60 / (tempo || 120));
  let best = "1/8";
  let bestDistance = Infinity;
  choices.forEach((id) => {
    const distance = Math.abs(Math.log(shaperDivisions[id].beats / beats));
    if (distance < bestDistance) {
      best = id;
      bestDistance = distance;
    }
  });
  return best;
}

// A shaper's loop rate (Hz) and one-shot length (s), from Hz/seconds or from
// the tempo when it is synced.
export function getShaperTiming(shaper, tempo) {
  if (!shaper.sync) return { rate: shaper.rate, length: shaper.length };
  const beats = (shaperDivisions[shaper.division] || shaperDivisions["1/8"]).beats;
  const beatSeconds = 60 / tempo;
  return { rate: 1 / (beats * beatSeconds), length: beats * beatSeconds };
}

// Converts curve values (0..1) into the value added to the target AudioParam.
// Pitch and filter are in cents (oscillator.detune / filter.detune); volume
// and drive feed a dedicated gain node whose own value is set to 0.
export function mapShaperValues(target, depth, values) {
  const mapped = new Float32Array(values.length);
  const driveGain = 10 ** (depth / 20) - 1;

  for (let i = 0; i < values.length; i++) {
    const y = values[i];
    if (target === "pitch") mapped[i] = (y * 2 - 1) * depth * 100;
    else if (target === "filter") mapped[i] = (y * 2 - 1) * depth * 1200;
    else if (target === "amp") mapped[i] = 1 - (depth / 100) * (1 - y);
    else if (target === "drive") mapped[i] = 1 + driveGain * y;
    else if (target === "morph") mapped[i] = (depth / 100) * y;
    else mapped[i] = (y * 2 - 1) * (depth / 100);
  }

  return mapped;
}

export function createDefaultWave() {
  return { curve: "line", points: [{ x: 0, y: 0.5 }, { x: 0.12, y: 1 }, { x: 0.45, y: 0.3 }, { x: 0.7, y: 0.85 }, { x: 0.88, y: 0 }, { x: 1, y: 0.5 }] };
}

export function createDefaultShapers() {
  return [
    { id: "A", enabled: false, target: "pitch", mode: "once", rate: 4, length: 0.18, sync: false, division: "1/8", depth: 12, shape: buildPreset("zap") },
    { id: "B", enabled: false, target: "amp", mode: "loop", rate: 8, length: 0.5, sync: true, division: "1/16", depth: 100, shape: buildPreset("gate") },
    { id: "C", enabled: false, target: "filter", mode: "loop", rate: 2, length: 0.5, sync: false, division: "1/4", depth: 2, shape: buildPreset("sine") },
  ];
}

export function sanitizeShapers(imported, fallback) {
  if (!Array.isArray(imported)) return fallback;

  return fallback.map((slot, index) => {
    const source = imported[index] || {};
    const target = shaperTargets[source.target] ? source.target : slot.target;

    return {
      ...slot,
      enabled: Boolean(source.enabled ?? slot.enabled),
      target,
      mode: source.mode === "once" || source.mode === "loop" ? source.mode : slot.mode,
      rate: clamp(Number(source.rate ?? slot.rate), 0.1, 80),
      length: clamp(Number(source.length ?? slot.length), 0.02, 4),
      sync: Boolean(source.sync ?? slot.sync),
      division: shaperDivisions[source.division] ? source.division : slot.division,
      depth: clamp(Number(source.depth ?? slot.depth), 0, shaperTargets[target].maxDepth),
      shape: sanitizeShape(source.shape, slot.shape),
    };
  });
}

// Display samples (0..1) of an ADSR envelope, with the sustain held for a
// share of the total so every stage stays visible.
export function envelopeDisplaySamples(attack, decay, sustain, release, count = 64) {
  const hold = Math.max(0.15, (attack + decay + release) * 0.35);
  const total = attack + decay + hold + release;
  const values = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    const t = (i / (count - 1)) * total;
    if (t < attack) values[i] = t / attack;
    else if (t < attack + decay) values[i] = 1 - ((t - attack) / decay) * (1 - sustain);
    else if (t < attack + decay + hold) values[i] = sustain;
    else values[i] = sustain * Math.max(0, 1 - (t - attack - decay - hold) / release);
  }

  return values;
}

// ---------------------------------------------------------------------------
// Randomizer support: drawn waves and shaper slots that follow the patch's
// categories instead of being independent noise.

function randomBetween(min, max) {
  return min + Math.random() * (max - min);
}

function pickOne(items) {
  return items[Math.floor(Math.random() * items.length)];
}

function roundTo(value, step) {
  return Math.round(value / step) * step;
}

// A single-cycle wave: smooth with few points, or jagged/stepped with more.
// A random shape. With `bends`, about half of a line shape's segments
// get a random bend (any amount either way).
export function randomWaveShape({ jagged = false, bends = false } = {}) {
  const count = jagged ? 6 + Math.floor(Math.random() * 7) : 3 + Math.floor(Math.random() * 4);
  const interior = Array.from({ length: count }, () => ({
    x: randomBetween(0.04, 0.96),
    y: jagged ? randomBetween(0, 1) : randomBetween(0.12, 0.88),
  })).sort((a, b) => a.x - b.x);
  const curve = jagged && Math.random() < 0.5 ? "step" : "line";
  const points = [{ x: 0, y: 0.5 }, ...interior, { x: 1, y: 0.5 }];

  return {
    curve,
    points:
      bends && curve === "line"
        ? points.map((point, i) => {
            const bend = i < points.length - 1 && Math.random() < 0.5 ? Number(randomBetween(-1, 1).toFixed(2)) : 0;
            // A bend of 0 is straight, stored as no bend.
            return bend ? { ...point, bend } : point;
          })
        : points,
  };
}

const percussiveTypes = ["kick", "snare", "clap", "hat", "cymbal", "tom", "rim", "perc"];

// What each synth type tends to want from a shaper, as weighted options.
const shaperIdeasByType = {
  kick: [{ target: "pitch", mode: "once", weight: 5 }, { target: "drive", mode: "once", weight: 1 }],
  tom: [{ target: "pitch", mode: "once", weight: 5 }, { target: "filter", mode: "once", weight: 1 }],
  perc: [{ target: "pitch", mode: "once", weight: 3 }, { target: "filter", mode: "once", weight: 2 }, { target: "amp", mode: "loop", weight: 1 }],
  rim: [{ target: "pitch", mode: "once", weight: 2 }, { target: "filter", mode: "once", weight: 2 }],
  snare: [{ target: "amp", mode: "loop", weight: 2 }, { target: "pitch", mode: "once", weight: 2 }, { target: "filter", mode: "once", weight: 2 }],
  clap: [{ target: "amp", mode: "loop", weight: 3 }, { target: "filter", mode: "once", weight: 2 }],
  hat: [{ target: "amp", mode: "loop", weight: 3 }, { target: "pan", mode: "loop", weight: 1 }, { target: "filter", mode: "once", weight: 1 }],
  cymbal: [{ target: "filter", mode: "loop", weight: 2 }, { target: "pan", mode: "loop", weight: 2 }, { target: "amp", mode: "loop", weight: 1 }],
  pad: [{ target: "filter", mode: "loop", weight: 3 }, { target: "pan", mode: "loop", weight: 2 }, { target: "morph", mode: "loop", weight: 2 }, { target: "amp", mode: "loop", weight: 1 }],
  bass: [{ target: "filter", mode: "loop", weight: 3 }, { target: "drive", mode: "loop", weight: 2 }, { target: "pitch", mode: "once", weight: 1 }],
  pluck: [{ target: "filter", mode: "once", weight: 2 }, { target: "pitch", mode: "once", weight: 2 }, { target: "amp", mode: "loop", weight: 1 }],
  lead: [{ target: "pitch", mode: "once", weight: 2 }, { target: "filter", mode: "loop", weight: 2 }, { target: "morph", mode: "loop", weight: 1 }, { target: "amp", mode: "loop", weight: 1 }, { target: "drive", mode: "loop", weight: 1 }],
};

function pickWeighted(options) {
  let roll = Math.random() * options.reduce((sum, option) => sum + option.weight, 0);
  for (const option of options) {
    roll -= option.weight;
    if (roll <= 0) return option;
  }
  return options[options.length - 1];
}

function shapePresetFor(target, mode, quality) {
  const wild = quality === "industrial";
  if (mode === "once") return pickOne(target === "pitch" ? ["zap", "zap", "rampDown"] : ["zap", "rampDown", wild ? "random" : "zap"]);
  if (target === "amp") return pickOne(wild ? ["gate", "square", "random"] : ["gate", "square", "sine"]);
  if (target === "pan" || target === "morph") return pickOne(["sine", "triangle"]);
  if (target === "drive") return pickOne(["rampDown", "square", wild ? "random" : "zap"]);
  return pickOne(wild ? ["sine", "triangle", "rampDown", "random"] : ["sine", "triangle", "rampDown"]);
}

function depthFor(target, mode, type, quality) {
  const intensity = { clean: 0.55, balanced: 0.8, industrial: 1.1 }[quality] ?? 0.8;
  const ranges = {
    // Pitch loops stay shallow so chords don't clash; one-shots can dive.
    pitch: mode === "once" ? (type === "kick" ? [12, 24] : [3, 14]) : [0.2, 1],
    filter: [0.6, 3],
    amp: [45, 100],
    drive: [3, 12],
    pan: [30, 90],
    morph: [40, 100],
  }[target];
  const { maxDepth, step } = shaperTargets[target];
  return Math.min(maxDepth, roundTo(randomBetween(ranges[0], ranges[1]) * intensity, step));
}

// Rolls one shaper slot from the patch's categories. `motion` provides a rate
// range ([min, max] Hz) and `transientScale` stretches one-shot lengths.
export function rollShaper(slot, { type, quality, motionId, motionRate, transientScale, activeChance }) {
  if (Math.random() >= activeChance) return { ...slot, enabled: false };

  const idea = pickWeighted(shaperIdeasByType[type] || shaperIdeasByType.lead);
  const gateRate = idea.target === "amp" ? 2 : 1;
  const growl = quality === "industrial" && motionId === "chaotic" && Math.random() < 0.3;
  const rate = growl ? randomBetween(16, 40) : randomBetween(motionRate[0], motionRate[1]) * gateRate;
  const baseLength = percussiveTypes.includes(type) ? randomBetween(0.04, 0.18) : randomBetween(0.08, 0.45);

  // Rhythmic loops (gates, drive pulses) lock to the tempo most of the time;
  // slower sweeps sometimes do.
  const rhythmic = idea.target === "amp" || idea.target === "drive";
  const sync = idea.mode === "loop" && !growl && Math.random() < (rhythmic ? 0.85 : 0.5);
  const division = rhythmic ? pickOne(["1/16", "1/8", "1/8T", "1/16T", "1/8"]) : pickOne(["1/4", "1/2", "1/1", "1/8", "1/4D"]);

  return {
    ...slot,
    enabled: true,
    target: idea.target,
    mode: idea.mode,
    sync,
    division,
    rate: Number(Math.min(80, Math.max(0.1, rate)).toFixed(2)),
    length: Number(Math.min(4, Math.max(0.02, baseLength * transientScale)).toFixed(3)),
    depth: depthFor(idea.target, idea.mode, type, quality),
    shape: buildPreset(shapePresetFor(idea.target, idea.mode, quality)),
  };
}
