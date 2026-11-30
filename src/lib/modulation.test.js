// The On/Off switches on routes and modulators: what the engine plays
// (getActiveRoutes), and that the switches survive saving and loading.
// Also the fingerprint that stops the same sound being kept twice.

import assert from "node:assert/strict";
import { test } from "node:test";
import { createEnvelope, createLfo, getActiveRoutes, sanitizeModulation } from "./modulation.js";
import { readPatch, writePatch } from "./patchFile.js";
import { initialPatchState } from "./patchDefaults.js";
import { soundFingerprint } from "./keptSounds.js";

const lfo = createLfo("lfo1");
const env = createEnvelope("env1");

test("a route switched off doesn't play", () => {
  const routes = [
    { source: "lfo1", target: "pitch", amount: 1 },
    { source: "lfo1", target: "filter", amount: 1, enabled: false },
  ];
  assert.deepEqual(getActiveRoutes({ modulators: [lfo], routes }).map((route) => route.target), ["pitch"]);
});

test("a modulator switched off silences its routes", () => {
  const routes = [
    { source: "lfo1", target: "pitch", amount: 1 },
    { source: "env1", target: "amp", amount: 50 },
  ];
  const active = getActiveRoutes({ modulators: [{ ...lfo, enabled: false }, env], routes });
  assert.deepEqual(active.map((route) => route.source), ["env1"]);
});

test("a via switched off scales nothing; a playing source as via always works", () => {
  const routes = [
    { source: "env1", target: "amp", amount: 50, via: "lfo1" },
    { source: "env1", target: "pan", amount: 0.5, via: "velocity" },
  ];
  const active = getActiveRoutes({ modulators: [{ ...lfo, enabled: false }, env], routes });
  assert.equal(active[0].via, undefined);
  assert.equal(active[1].via, "velocity");
});

test("route and modulator switches survive saving and loading", () => {
  const modulation = sanitizeModulation({
    modulators: [{ ...lfo, enabled: false }, env],
    routes: [
      { source: "lfo1", target: "pitch", amount: 1 },
      { source: "env1", target: "amp", amount: 50, enabled: false },
    ],
  });
  const loaded = readPatch(JSON.parse(JSON.stringify(writePatch({ ...initialPatchState, modulation, modulationEnabled: false }))));
  assert.equal(loaded.modulation.modulators.find((item) => item.id === "lfo1").enabled, false);
  assert.equal(loaded.modulation.routes.find((route) => route.source === "env1").enabled, false);
  assert.equal(loaded.modulationEnabled, false);
});

test("the same sound has the same fingerprint under any name", () => {
  const json = writePatch(initialPatchState);
  assert.equal(soundFingerprint({ ...json, name: "One" }), soundFingerprint({ ...json, name: "Two" }));
  assert.notEqual(soundFingerprint(json), soundFingerprint(writePatch({ ...initialPatchState, attack: initialPatchState.attack + 0.01 })));
});
