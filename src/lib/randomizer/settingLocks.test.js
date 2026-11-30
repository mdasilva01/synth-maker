// Single-setting locks: whatever Randomize or Chaos rolls, a locked setting
// keeps its value, and the resonance ear guard still holds.

import assert from "node:assert/strict";
import { test } from "node:test";
import { initialPatchState } from "../patchDefaults.js";
import { maxResonanceAt } from "../resonance.js";
import { rollChaos } from "./rollChaos.js";
import { rollPatch } from "./rollPatch.js";
import { seededRandom } from "./rollKit.js";
import { objectSettingKey, oscSettingKey, settingLockKey } from "./settingLocks.js";

const start = {
  ...initialPatchState,
  filterCutoff: 1234,
  filterResonance: 40,
  reverbMix: 0.33,
  modal: { ...initialPatchState.modal, material: "glass" },
};
const firstOsc = start.oscillators[0];
const locks = new Set([
  settingLockKey("filterCutoff"),
  settingLockKey("reverbMix"),
  settingLockKey("noteLength"),
  oscSettingKey(firstOsc.id, "detune"),
  oscSettingKey(firstOsc.id, "type"),
  objectSettingKey("material"),
]);
const isLocked = (key) => locks.has(key);

const rolls = [
  ["Chaos", (seed) => rollChaos(start, { isLocked, random: seededRandom(seed) })],
  ["Randomize", (seed) => rollPatch(start, { isLocked, random: seededRandom(seed) })],
];

for (const [name, rollWith] of rolls) {
  test(`${name} leaves locked settings as they were`, () => {
    for (let seed = 1; seed <= 300; seed++) {
      const result = { ...start, ...rollWith(seed) };
      const osc = result.oscillators.find((item) => item.id === firstOsc.id);
      assert.equal(result.filterCutoff, 1234, `seed ${seed}`);
      assert.equal(result.reverbMix, 0.33, `seed ${seed}`);
      assert.equal(result.noteLength, start.noteLength, `seed ${seed}`);
      assert.equal(osc.detune, firstOsc.detune, `seed ${seed}`);
      assert.equal(osc.type, firstOsc.type, `seed ${seed}`);
      assert.deepEqual(osc.wave, firstOsc.wave, `seed ${seed}`);
      assert.equal(osc.added, firstOsc.added, `seed ${seed}`);
      assert.equal(result.modal.material, "glass", `seed ${seed}`);
    }
  });

  test(`${name} keeps the resonance ear guard with the cutoff locked`, () => {
    for (let seed = 1; seed <= 300; seed++) {
      const result = { ...start, ...rollWith(seed) };
      assert.ok(result.filterResonance <= Math.ceil(maxResonanceAt(result.filterType, result.filterCutoff)), `seed ${seed}`);
    }
  });
}

test("a locked resonance keeps the filter where it was safe", () => {
  // As much resonance as is safe at 300 Hz: far too much at brighter cutoffs.
  const highest = Math.floor(maxResonanceAt("lowpass", 300));
  const loud = { ...start, filterType: "lowpass", filterCutoff: 300, filterResonance: highest };
  const onlyResonance = (key) => key === settingLockKey("filterResonance");
  for (let seed = 1; seed <= 300; seed++) {
    const result = { ...loud, ...rollChaos(loud, { isLocked: onlyResonance, random: seededRandom(seed) }) };
    assert.equal(result.filterResonance, highest);
    assert.ok(result.filterResonance <= Math.ceil(maxResonanceAt(result.filterType, result.filterCutoff)), `seed ${seed}`);
  }
});
