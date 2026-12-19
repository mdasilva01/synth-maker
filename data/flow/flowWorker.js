// The listening page's walks: fresh Chaos rolls walked toward a mix of words by
// a flat run's flow (weights from export.py), right here in the browser, the
// same walk as paths.py: Euler steps of 1/40, kept at each stop. A mix (one word,
// or a sentence's weights over every anchor word) is composable guidance by axis:
// each axis's words blend into one condition (their embeddings, weighted), and
// each axis pulls away from the free velocity by its total weight,
// v = free + g * sum_axis W (axis - free). One word is plain guidance. The judge
// (also in the weights) scores every kept stop as sum w * P(word).
//   in:  { id, model, mix: [{ axis, word, weight }], guidance, type, stops, search?, rolls: [{ seed, x?, from?, best? }] }
//        (a roll with x and from carries on from step `from`, x its positions there; search: more stops
//        to score, keeping the roll's best-scoring one of those as `best`)
//   out: { id, rolls: [{ seed, points: { [stop]: patch text }, scores: { [stop]: p }, best: { t, score, patch }, x, from }] }
import { initialPatchState } from "/src/lib/patchDefaults.js";
import { writePatch } from "/src/lib/patchFile.js";
import { rollChaos } from "/src/lib/randomizer/rollChaos.js";
import { seededRandom } from "/src/lib/randomizer/rollKit.js";
import { compact } from "/src/lib/walk/positions.js";

const models = new Map();
async function load(model) {
  const dir = `./out/runs/${model}/`;
  const [info, buffer] = await Promise.all([fetch(dir + "weights.json").then((r) => r.json()), fetch(dir + "weights.bin").then((r) => r.arrayBuffer())]);
  const half = new Uint16Array(buffer);
  const f16 = (h) => {
    const e = (h >> 10) & 31, m = h & 1023, s = h & 32768 ? -1 : 1;
    return e === 0 ? s * m * 2 ** -24 : e === 31 ? (m ? NaN : s * Infinity) : s * (1 + m / 1024) * 2 ** (e - 15);
  };
  const w = {};
  for (const { name, shape, offset } of info.tensors) {
    const size = shape.reduce((a, b) => a * b, 1), a = new Float32Array(size);
    for (let i = 0; i < size; i++) a[i] = f16(half[offset + i]);
    w[name] = { a, shape };
  }
  const layer = (name) => [w[`${name}.weight`], w[`${name}.bias`].a];
  const layers = Object.keys(w).filter((k) => /^net\.\d+\.weight$/.test(k)).map((k) => layer(k.slice(0, -7)));
  const judge = { body: [layer("judge.body.0"), layer("judge.body.2")], heads: info.axes.map((_, i) => layer(`judge.heads.${i}`)) };
  return { ...info, w, layers, judge };
}

// One linear layer for several inputs, reading the weights once per two inputs.
function linear([{ a: W, shape: [rows, cols] }, bias], xs, silu) {
  const ys = xs.map(() => new Float32Array(rows));
  for (let j = 0; j < xs.length; j += 2) {
    const x1 = xs[j], x2 = xs[j + 1] ?? xs[j], y1 = ys[j], y2 = ys[j + 1];
    for (let r = 0; r < rows; r++) {
      let s1 = bias[r], s2 = bias[r];
      for (let c = 0, o = r * cols; c < cols; c++, o++) { s1 += W[o] * x1[c]; s2 += W[o] * x2[c]; }
      y1[r] = silu ? s1 / (1 + Math.exp(-s1)) : s1;
      if (y2) y2[r] = silu ? s2 / (1 + Math.exp(-s2)) : s2;
    }
  }
  return ys;
}

// The flow's input: positions, time features (model.py's tfeat), one embedding per axis (each an embedding vector).
function input(m, x, t, words) {
  const v = new Float32Array(m.layers[0][0].shape[1]);
  v.set(x);
  for (let f = 0; f < 16; f++) {
    const a = (t * 2 ** f * Math.PI) / 8;
    v[x.length + f] = Math.sin(a); v[x.length + 16 + f] = Math.cos(a);
  }
  words.forEach((e, i) => v.set(e, x.length + 32 + i * 64));
  return v;
}

// The judge's score for a mix: sum over its words of weight * P(word).
function judged(m, x, mix) {
  let [z] = linear(m.judge.body[0], [x], true);
  [z] = linear(m.judge.body[1], [z], true);
  return mix.reduce((sum, { axis, word, weight }) => {
    const [logits] = linear(m.judge.heads[m.axes.indexOf(axis)], [z], false);
    const top = Math.max(...logits), e = logits.map((v) => Math.exp(v - top));
    return sum + (weight * e[m.options[axis].indexOf(word)]) / e.reduce((a, b) => a + b, 0);
  }, 0);
}

self.onmessage = async ({ data: { id, model, mix, guidance, type, stops, search = [], rolls } }) => {
  if (!models.has(model)) models.set(model, load(model));
  const m = await models.get(model);
  // Type set, every other word left free (its last index); then one condition per axis of the mix,
  // that axis's words blended by weight.
  const emb = (i, k) => m.w[`emb.${i}.weight`].a.subarray(k * 64, k * 64 + 64);
  const free = m.axes.map((a, i) => emb(i, a === "type" ? m.options.type.indexOf(type) : m.options[a].length));
  const axes = [...new Set(mix.map(({ axis }) => axis))].map((axis) => {
    const words = mix.filter((w) => w.axis === axis), total = words.reduce((s, w) => s + w.weight, 0), i = m.axes.indexOf(axis);
    const blend = new Float32Array(64);
    for (const { word, weight } of words) emb(i, m.options[axis].indexOf(word)).forEach((v, j) => (blend[j] += (v * weight) / total));
    return { total, cond: free.map((e, j) => (j === i ? blend : e)) };
  });
  const conds = [free, ...axes.map((a) => a.cond)];
  const keep = new Set(stops.map((t) => Math.round(t * 40)));
  const look = new Set(search.map((t) => Math.round(t * 40)));
  const last = Math.round(Math.max(...stops, ...search) * 40);
  const out = rolls.map(({ seed, x: start, from = 0, best = null }) => {
    const base = { ...initialPatchState, ...rollChaos(initialPatchState, { random: seededRandom(seed) }), synthType: type };
    let x = Float32Array.from(start ?? compact.toPositions(base));
    const points = {}, scores = {};
    const save = (k) => {
      const p = keep.has(k) || look.has(k) ? judged(m, x, mix) : null;
      if (keep.has(k)) { points[k / 40] = writePatch(compact.fromPositions(base, x)); scores[k / 40] = p; }
      if (look.has(k) && !(best?.score >= p)) best = { t: k / 40, score: p, patch: points[k / 40] ?? writePatch(compact.fromPositions(base, x)) };
    };
    if (!start) save(from);
    for (let k = from; k < last; k++) {
      let vs = conds.map((words) => input(m, x, k / 40, words));
      m.layers.forEach((layer, i) => (vs = linear(layer, vs, i < m.layers.length - 1)));
      const [f, ...cs] = vs;
      x = x.map((v, i) => v + (f[i] + guidance * cs.reduce((sum, c, j) => sum + axes[j].total * (c[i] - f[i]), 0)) / 40);
      save(k + 1);
    }
    return { seed, points, scores, best, x: Array.from(x), from: last };
  });
  self.postMessage({ id, rolls: out });
};
