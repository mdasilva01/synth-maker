import assert from "node:assert/strict";
import test from "node:test";

import taste from "./tasteModel.json" with { type: "json" };
import { notGoodChance, wordScore } from "./judges.js";

test("the taste judge gives the rating model's own answers", () => {
  assert.ok(taste.checks.length > 0);
  for (const check of taste.checks) {
    const chance = notGoodChance(check.type, check.measures);
    assert.ok(Math.abs(chance - check.notGood) < 1e-4, `${check.type}: ${chance} vs ${check.notGood}`);
  }
});

test("the taste judge: brighter and hissier reads as less likely Good", () => {
  const base = { centroid: 1500, hfShare: 0.05, flatness: 0.01, lateHfShare: 0.05, ringOut: 0.4 };
  const harsh = { ...base, centroid: 4000, hfShare: 0.3, flatness: 0.1, lateHfShare: 0.3 };
  assert.ok(notGoodChance("lead", harsh) > notGoodChance("lead", base));
  assert.equal(notGoodChance("tom", base), null, "tom was never rated");
});

test("word scores rank by their measure", () => {
  assert.ok(wordScore("bright", { centroid: 4000 }) > wordScore("bright", { centroid: 1000 }));
  assert.ok(wordScore("Dark", { centroid: 1000 }) > wordScore("dark", { centroid: 4000 }));
  assert.ok(wordScore("rough", { roughness: 0.3 }) > wordScore("rough", { roughness: 0.05 }));
  assert.equal(wordScore("frying", {}), null);
});
