import assert from "node:assert/strict";
import test from "node:test";

import { initialPatchState } from "../patchDefaults.js";
import { readPatch, writePatch } from "../patchFile.js";
import { rollChaos } from "../randomizer/rollChaos.js";
import { seededRandom } from "../randomizer/rollKit.js";
import { rollPatch } from "../randomizer/rollPatch.js";
import { coordinates, fromPositions, offStretch, partsOn, settingsOf, toPositions } from "./positions.js";

const types = ["lead", "pad", "bass", "pluck", "riser", "downlifter", "drone"];
const sounds = [
  ...types.flatMap((type) => Array.from({ length: 30 }, (_, s) => ({ ...initialPatchState, ...rollPatch(initialPatchState, { categories: { type }, random: seededRandom(s + 1) }) }))),
  ...Array.from({ length: 60 }, (_, s) => ({ ...initialPatchState, ...rollChaos(initialPatchState, { random: seededRandom(s + 5000) }) })),
];
const index = (name) => coordinates.findIndex((c) => c.name === name);
// How far a number may read back from the value: half a shown step, or up
// to the floor of a log range that starts at 0 (below it reads back as 0).
const slack = ({ range, log }) => Math.max(0.5 * 10 ** -(range.decimals ?? 3), log && range.min === 0 ? range.max / 1000 : 0) + 1e-9;
const close = (c, was, now) => (c.switchOnly || c.range.options ? was === now : Math.abs(now - Math.min(c.range.max, Math.max(c.range.min, was))) <= slack(c));
// Drawn shapes keep 4 decimals.
const sameShape = (a, b, label) => {
  assert.equal(a?.curve, b?.curve, label);
  assert.equal(a?.points.length, b?.points.length, label);
  a?.points.forEach((p, i) => ["x", "y", "bend"].forEach((key) => assert.ok(Math.abs((p[key] ?? 0) - (b.points[i][key] ?? 0)) <= 5e-5, `${label} point ${i} ${key}`)));
};
const sameSettings = (a, b, label) => {
  const [x, y] = [settingsOf(a), settingsOf(b)];
  coordinates.forEach((c, k) => assert.ok(close(c, x[k], y[k]), `${label} ${c.name}: ${x[k]} → ${y[k]}`));
};

test("every patch is the same number of positions, inside the box", () => {
  for (const patch of sounds) {
    const u = toPositions(patch);
    const on = partsOn(patch);
    assert.equal(u.length, coordinates.length);
    coordinates.forEach((c, k) => {
      assert.ok(u[k] >= (c.part ? -1 : 0) && u[k] <= 1, `${c.name} ${u[k]}`);
      if (c.part) assert.equal(u[k] > 0, on[c.part[0]], c.name);
    });
  }
});

test("a patch read back from its positions is the patch", () => {
  for (const patch of sounds) {
    const back = fromPositions(patch, toPositions(patch));
    assert.deepEqual(partsOn(back), partsOn(patch));
    sameSettings(patch, back, "read back");
    // Modulation keeps its modulators and routes, in order.
    assert.deepEqual(back.modulation.modulators.map((m) => m.id), patch.modulation.modulators.map((m) => m.id));
    back.modulation.routes.forEach((route, k) => {
      const was = patch.modulation.routes[k];
      assert.deepEqual([route.source, route.target, route.via, route.enabled], [was.source, was.target, was.via, was.enabled]);
      assert.ok(Math.abs(route.amount - was.amount) < 1e-3, `route ${k + 1} amount ${was.amount} → ${route.amount}`);
    });
    back.modulation.modulators.forEach((m, i) => sameShape(m.shape, patch.modulation.modulators[i].shape, m.id));
    back.oscillators.forEach((osc, i) => sameShape(osc.wave, patch.oscillators[i].wave, `osc${i + 1} wave`));
    // Labels and section switches are left alone.
    for (const key of ["synthType", "synthCharacter", "patchName", "effectsEnabled"]) assert.deepEqual(back[key], patch[key]);
    // Reading out is stable: a second trip changes nothing.
    assert.deepEqual(fromPositions(back, toPositions(back)), back);
  }
});

test("a part is on exactly when its presence is above 0", () => {
  const patch = sounds[0];
  const u = toPositions(patch);
  u[index("chorusMix")] = -0.05;
  const off = fromPositions(patch, u);
  assert.equal(off.chorusEnabled, false);
  assert.equal(off.chorusMix, patch.chorusMix);
  u[index("chorusMix")] = 0.5;
  assert.equal(fromPositions(patch, u).chorusEnabled, true);
  assert.equal(fromPositions(patch, u).chorusMix, 0.5);
  // An oscillator slot comes into the list when it comes on.
  u[index("osc8.gain")] = 0.9;
  const osc = fromPositions(patch, u).oscillators[7];
  assert.ok(osc.added && osc.enabled && osc.gain > 0);
});

test("modulators and routes come and go through their slots", () => {
  const patch = { ...sounds[0], modulation: { modulators: [], routes: [] } };
  const u = toPositions(patch);
  u[index("lfo5")] = 0.3;
  u[index("lfo5.wave")] = 0.95; // the last option: drawn
  u[index("route3.source")] = 8.5 / 18; // lfo5 (after 3 built-ins, filterEnv, lfo1–4)
  u[index("route3.target")] = 0.5 / 79; // pitch
  u[index("route3.sign")] = 0.75; // down
  u[index("route3.depth")] = 0.25; // a quarter of pitch's 24 semitones
  const { modulators, routes } = fromPositions(patch, u).modulation;
  assert.deepEqual(modulators.map((m) => [m.id, m.wave]), [["lfo5", "custom"]]);
  assert.deepEqual(routes, [{ source: "lfo5", target: "pitch", amount: -6, enabled: true }]);
  // Change the target and the depth keeps its share of the new range.
  u[index("route3.target")] = 1.5 / 79; // amp, 0–100 %
  assert.equal(fromPositions(patch, u).modulation.routes[0].amount, -25);
  // Off again: the route switches off, the LFO with it.
  u[index("route3.depth")] = -0.1;
  u[index("lfo5")] = -0.1;
  assert.deepEqual(fromPositions(patch, u).modulation, { modulators: [], routes: [] });
});

test("a drawn shape's points come and go, read out in order of x", () => {
  const patch = sounds[0];
  const u = toPositions(patch);
  u[index("osc1.type")] = 0.99; // draw
  for (let k = 1; k <= 30; k++) u[index(`osc1.wave.p${k}`)] = -0.5;
  u[index("osc1.wave.startY")] = 0;
  u[index("osc1.wave.endY")] = 1;
  u[index("osc1.wave.p7")] = 0.2;
  u[index("osc1.wave.p7.x")] = 0.6;
  u[index("osc1.wave.p7.y")] = 0.9;
  u[index("osc1.wave.p2")] = 0.2;
  u[index("osc1.wave.p2.x")] = 0.3;
  u[index("osc1.wave.p2.y")] = 0.1;
  u[index("osc1.wave.p2.bend")] = 0.5; // a bend of 0
  const wave = fromPositions(patch, u).oscillators[0].wave;
  assert.deepEqual(wave.points.map(({ x, y }) => [x, y]), [[0, 0], [0.3, 0.1], [0.6, 0.9], [1, 1]]);
});

test("a choice reads out as the option whose slice it's in", () => {
  const patch = sounds[0];
  const u = toPositions(patch);
  const k = index("distortionType");
  const read = (x) => ((u[k] = x), fromPositions(patch, u).distortionType);
  assert.deepEqual([0, 0.19, 0.21, 0.5, 0.79, 0.81, 1].map(read), ["softClip", "softClip", "asymmetric", "fuzz", "hardClip", "foldback", "foldback"]);
});

test("off stretches: rarer parts sit deeper, unused ones at -1", () => {
  assert.equal(offStretch(0), 1);
  assert.ok(offStretch(0.05) > offStretch(0.5));
  assert.equal(offStretch(1), 0);
  assert.ok(Math.abs(offStretch(0.5) - 0.0581) < 1e-3);
});

test("any point in the box is a patch that saves and loads as it is", () => {
  const random = seededRandom(42);
  for (let n = 0; n < 150; n++) {
    const base = sounds[n % sounds.length];
    const u = Float64Array.from(coordinates, (c) => (c.part ? random() * 1.4 - 0.4 : random()));
    const patch = fromPositions(base, u);
    const again = readPatch(writePatch(patch));
    sameSettings(patch, again, "saved");
    assert.deepEqual(again.modulation, patch.modulation);
  }
});

test("the compact layout: shapes as 32 heights, everything else exact", async () => {
  const { compact } = await import("./positions.js");
  const { evaluateShape } = await import("../shapes.js");
  const shapesOf = (patch) => [...patch.oscillators.map((osc) => osc.wave), ...patch.modulation.modulators.map((m) => m.shape)];
  for (const patch of sounds) {
    const back = compact.fromPositions(patch, compact.toPositions(patch));
    assert.deepEqual(compact.partsOn(back), compact.partsOn(patch));
    // Settings other than shapes read back as in the exact layout.
    const [x, y] = [settingsOf(patch), settingsOf(back)];
    coordinates.forEach((c, k) => {
      if (!/\.(wave|shape)\./.test(c.name)) assert.ok(close(c, x[k], y[k]), `${c.name}: ${x[k]} → ${y[k]}`);
    });
    // Shapes pass through their 32 heights exactly.
    shapesOf(patch).forEach((shape, i) => {
      const now = shapesOf(back)[i];
      if (!shape) return assert.equal(now, undefined);
      for (let h = 0; h < 32; h++) assert.ok(Math.abs(evaluateShape(now, h / 31) - evaluateShape(shape, h / 31)) <= 5e-5, `shape ${i} height ${h}`);
    });
    // And a second trip changes nothing.
    assert.deepEqual(compact.fromPositions(back, compact.toPositions(back)), back);
  }
});
