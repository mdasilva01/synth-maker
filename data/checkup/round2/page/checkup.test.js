import { test } from "node:test";
import assert from "node:assert/strict";
import { buildCheckupExport, checkupPasses, checkupSeeds, checkupSound, checkupTotal, columnChoices, drumTypes, fingerprintOf } from "./checkup.js";

test("drums get 3 columns, everything else 5", () => {
  for (const pass of checkupPasses) {
    for (const type of pass.types) assert.equal(checkupSeeds(pass.id, type).length, drumTypes.includes(type) ? 3 : 5, `${pass.id} ${type}`);
  }
});

test("the three passes don't share seeds", () => {
  const seen = new Map();
  for (const pass of checkupPasses) {
    for (const seed of checkupSeeds(pass.id, "lead")) {
      assert.ok(!seen.has(seed), `seed ${seed} in ${pass.id} and ${seen.get(seed)}`);
      seen.set(seed, pass.id);
    }
  }
});

test("a column keeps its other choices all the way down, and columns differ", () => {
  for (const pass of checkupPasses) {
    for (const type of pass.types) {
      const seeds = checkupSeeds(pass.id, type);
      const columns = seeds.map((seed) => columnChoices(pass.id, type, seed));
      for (const [index, seed] of seeds.entries()) {
        for (const option of pass.options) {
          const { categories } = checkupSound(pass.id, type, option.id, seed);
          assert.equal(categories[pass.axis], option.id);
          for (const [axis, id] of Object.entries(columns[index])) assert.equal(categories[axis], id);
        }
      }
      // The Character and Motion lists are long enough for every column to differ.
      for (const axis of ["character", "motion"]) {
        if (axis === pass.axis) continue;
        assert.equal(new Set(columns.map((column) => column[axis])).size, seeds.length, `${pass.id} ${type} ${axis}`);
      }
    }
  }
});

test("a sound is the same every time", () => {
  const a = checkupSound("motion", "pad", "wobble", 203);
  const b = checkupSound("motion", "pad", "wobble", 203);
  assert.equal(fingerprintOf(a.patch), fingerprintOf(b.patch));
  assert.notEqual(fingerprintOf(a.patch), fingerprintOf(checkupSound("motion", "pad", "wobble", 204).patch));
});

test("the total and the export", () => {
  assert.equal(checkupTotal(), 1106);
  const id = "quality:kick:industrial:302";
  const out = buildCheckupExport({ [id]: { rating: "good", tags: ["great"], fingerprint: fingerprintOf(checkupSound("quality", "kick", "industrial", 302).patch) } }, [
    { id: "c1", scope: id, text: "nice", at: 0 },
    { id: "c2", scope: "general", text: "overall", at: 0 },
  ]);
  assert.equal(out.round, 2);
  assert.equal(out.rated, 1);
  assert.equal(out.sounds[0].column, 2);
  assert.equal(out.sounds[0].changed, false);
  assert.deepEqual(out.sounds[0].comments, [{ text: "nice", at: new Date(0).toISOString() }]);
  assert.equal(out.comments[0].about, "Whole check-up");
});
