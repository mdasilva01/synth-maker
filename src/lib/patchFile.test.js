// The patch format's round trip: every setting a sound can have must come
// back from writePatch -> JSON -> readPatch exactly as it went in, or saved,
// kept and exported sounds would quietly change. Run with `npm test`.
//
// Sounds come from seeded rolls (Chaos, and Randomize for every Type), so
// the test covers the whole range of settings and fails the same way every
// time.

import assert from "node:assert/strict";
import { test } from "node:test";
import { readPatch, writePatch } from "./patchFile.js";
import { initialPatchState, synthTypeOptions, characterOptions, motionOptions, qualityOptions } from "./patchDefaults.js";
import { rollChaos } from "./randomizer/rollChaos.js";
import { rollPatch } from "./randomizer/rollPatch.js";
import { seededRandom } from "./randomizer/rollKit.js";
import { soundVersion } from "./soundHelpers.js";

// What a file can hold: JSON has no -0 or undefined. Reading fills in one
// default that plays the same: a route's on switch (on).
function asSaved(patch) {
  const plain = JSON.parse(JSON.stringify(patch));
  plain.modulation.routes = plain.modulation.routes.map((route) => ({ enabled: true, ...route }));
  return plain;
}

function roundTrip(patch) {
  return asSaved(readPatch(JSON.parse(JSON.stringify(writePatch(patch)))));
}

function rolledSounds(seeds) {
  const sounds = [];
  for (let seed = 1; seed <= seeds; seed++) {
    sounds.push({ label: `Chaos seed ${seed}`, patch: { ...initialPatchState, ...rollChaos(initialPatchState, { random: seededRandom(seed) }) } });
    const pickFrom = seededRandom(seed * 7919);
    const pick = (options) => options[Math.floor(pickFrom() * options.length)].id;
    for (const { id: type } of synthTypeOptions) {
      const categories = { type, character: pick(characterOptions), motion: pick(motionOptions), quality: pick(qualityOptions) };
      sounds.push({ label: `Randomize ${type} seed ${seed}`, patch: { ...initialPatchState, ...rollPatch(initialPatchState, { categories, random: seededRandom(seed) }) } });
    }
  }
  return sounds;
}

test("every rolled sound survives save and load unchanged", () => {
  for (const { label, patch } of rolledSounds(150)) {
    assert.deepEqual(roundTrip(patch), asSaved(patch), label);
  }
});

test("the starting sound survives save and load unchanged", () => {
  assert.deepEqual(roundTrip(initialPatchState), asSaved(initialPatchState));
});

test("a saved patch is the current version", () => {
  assert.equal(writePatch(initialPatchState).version, soundVersion);
});

test("only this version's patches are read", () => {
  const patch = writePatch(initialPatchState);
  for (const version of [undefined, 3, 4, soundVersion + 1, String(soundVersion)]) {
    assert.throws(() => readPatch({ ...patch, version }), /another version/, `version ${version}`);
  }
  assert.throws(() => readPatch([]), /isn't a Foliage patch/);
});

test("writer and reader list the same fields as the patch store", () => {
  assert.deepEqual(Object.keys(readPatch(writePatch(initialPatchState))).sort(), Object.keys(initialPatchState).sort());
});
