import assert from "node:assert/strict";
import test from "node:test";

import { initialPatchState } from "../patchDefaults.js";
import { readPatch, writePatch } from "../patchFile.js";
import { nudgePatch } from "./nudgePatch.js";
import { rollPatch } from "./rollPatch.js";
import { seededRandom } from "./rollKit.js";
import { settingLockKey } from "./settingLocks.js";

// Rolled sounds of every kind to nudge.
const types = ["lead", "pad", "bass", "pluck", "kick", "snare", "hat", "perc", "riser", "drone"];
const sounds = types.flatMap((type) =>
  [1, 2, 3].map((seed) => ({
    ...initialPatchState,
    ...rollPatch(initialPatchState, { categories: { type, character: "neutral", motion: "wobble", quality: "balanced" }, random: seededRandom(seed) }),
  }))
);
const nudge = (patch, options) => ({ ...patch, ...nudgePatch(patch, options) });

test("the same seed nudges the same way", () => {
  const patch = sounds[0];
  assert.deepEqual(nudgePatch(patch, { random: seededRandom(7) }), nudgePatch(patch, { random: seededRandom(7) }));
});

test("a nudge keeps what the sound is", () => {
  for (const patch of sounds) {
    const next = nudge(patch, { amount: 1, random: seededRandom(3) });
    assert.equal(next.synthType, patch.synthType);
    assert.equal(next.filterType, patch.filterType);
    assert.deepEqual(next.oscillators.map((osc) => osc.enabled), patch.oscillators.map((osc) => osc.enabled));
    assert.equal(next.modal.enabled, patch.modal.enabled);
    assert.deepEqual(
      next.modulation.routes.map((route) => [route.source, route.target]),
      patch.modulation.routes.map((route) => [route.source, route.target])
    );
    // A route's depth may shrink or grow, never turn round.
    next.modulation.routes.forEach((route, i) => assert.ok(Math.sign(route.amount) * Math.sign(patch.modulation.routes[i].amount) >= 0));
  }
});

test("a small nudge stays close", () => {
  for (const patch of sounds) {
    const next = nudge(patch, { amount: 0.25, random: seededRandom(5) });
    const octaves = (a, b) => Math.abs(Math.log2(a / b));
    if (patch.filterCutoff > 80 && next.filterCutoff > 80) assert.ok(octaves(next.filterCutoff, patch.filterCutoff) <= 0.25 * 1.5 + 0.01);
    assert.ok(Math.abs(next.reverbMix - patch.reverbMix) <= 0.05 + 1e-9);
    assert.ok(Math.abs(next.sustain - patch.sustain) <= 0.075 + 1e-9);
    assert.equal(next.distortionType, patch.distortionType, "a small nudge never switches a choice");
  }
});

test("nothing moves at 0", () => {
  const patch = sounds[4];
  const next = nudge(patch, { amount: 0, random: seededRandom(1) });
  for (const field of ["attack", "filterCutoff", "drive", "reverbMix"]) assert.equal(next[field], patch[field]);
});

test("locks hold", () => {
  const patch = sounds[1];
  const locks = new Set(["group-filter", "group-oscillators", settingLockKey("reverbMix")]);
  for (let seed = 1; seed <= 10; seed++) {
    const next = nudge(patch, { amount: 1, isLocked: (key) => locks.has(key), random: seededRandom(seed) });
    assert.equal(next.filterCutoff, patch.filterCutoff);
    assert.equal(next.filterResonance, patch.filterResonance);
    assert.deepEqual(next.oscillators, patch.oscillators);
    assert.equal(next.reverbMix, patch.reverbMix);
  }
});

test("a nudged sound saves and loads unchanged", () => {
  for (const patch of sounds) {
    const next = nudge(patch, { amount: 1, random: seededRandom(11) });
    const saved = JSON.parse(JSON.stringify(writePatch(next)));
    assert.deepEqual(JSON.parse(JSON.stringify(writePatch(readPatch(saved)))), saved);
  }
});
