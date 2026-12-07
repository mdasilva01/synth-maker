import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { readPatch } from "./patchFile.js";

const presets = JSON.parse(readFileSync(new URL("./presets.json", import.meta.url), "utf8"));

test("every preset loads, under its own name", () => {
  assert.ok(presets.length > 0);
  for (const preset of presets) {
    const patch = readPatch(preset.patch);
    assert.equal(patch.patchName, preset.name);
    assert.equal(patch.synthType, preset.type);
  }
});

test("preset names are all different", () => {
  assert.equal(new Set(presets.map((preset) => preset.name)).size, presets.length);
});
