import assert from "node:assert/strict";
import test from "node:test";

import { initialPatchState } from "./patchDefaults.js";
import { patchPlayback, patchToSound } from "./patchSound.js";

// A patch with everything on, so each switch has something to turn off.
const full = {
  ...initialPatchState,
  oscillators: initialPatchState.oscillators.map((osc) => ({ ...osc, enabled: true })),
  modal: { ...initialPatchState.modal, enabled: true },
  modulation: { modulators: [], routes: [{ source: "velocity", target: "amp", amount: 50 }] },
  noiseEnabled: true, noiseSnap: "snare", filterEnabled: true, filter2Enabled: true, driveEnabled: true,
  bitcrushEnabled: true, ringModEnabled: true, chorusEnabled: true, delayEnabled: true, reverbEnabled: true,
  ottEnabled: true, ottDepth: 0.6, voiceMode: "legato", attack: 0.2, release: 5, noteLength: "1/4",
};

test("everything on: the patch's settings pass through", () => {
  const sound = patchToSound(full, { tempo: 90 });
  assert.equal(sound.tempo, 90);
  assert.ok(sound.oscillators.every((osc) => osc.enabled));
  assert.equal(sound.attack, 0.2);
  assert.equal(sound.noteLength, "1/4");
  assert.ok(sound.filterEnabled && sound.filter2Enabled && sound.noiseEnabled && sound.modal.enabled);
  assert.equal(sound.modulation.routes.length, 1);
  assert.ok(sound.reverbEnabled && sound.delayEnabled && sound.driveEnabled);
  const playback = patchPlayback(full);
  assert.equal(playback.voiceMode, "legato");
  assert.equal(playback.releaseSeconds, 2.5, "release is held to 2.5 s");
  assert.deepEqual(playback.master, { ottEnabled: true, ottDepth: 0.6 });
});

test("Sources off silences every source", () => {
  const sound = patchToSound({ ...full, sourcesEnabled: false });
  assert.ok(sound.oscillators.every((osc) => !osc.enabled));
  assert.equal(sound.noiseEnabled, false);
  assert.equal(sound.noiseSnap, "off");
  assert.equal(sound.modal.enabled, false);
});

test("Oscillators off silences only the oscillators", () => {
  const sound = patchToSound({ ...full, oscillatorsEnabled: false });
  assert.ok(sound.oscillators.every((osc) => !osc.enabled));
  assert.equal(sound.noiseEnabled, true);
});

test("Shaping off: an instant gate, no filters, no routes, one voice per note", () => {
  const off = { ...full, shapingEnabled: false };
  const sound = patchToSound(off);
  assert.deepEqual([sound.attack, sound.decay, sound.sustain, sound.release, sound.noteLength], [0.003, 0.001, 1, 0.02, "key"]);
  assert.equal(sound.filterEnabled || sound.filter2Enabled, false);
  assert.equal(sound.modulation.routes.length, 0);
  assert.equal(patchPlayback(off).voiceMode, "poly");
  assert.equal(patchPlayback(off).releaseSeconds, 0.045);
});

test("Voice and Filter switch off on their own", () => {
  const voiceOff = patchToSound({ ...full, voiceEnabled: false });
  assert.equal(voiceOff.attack, 0.003);
  assert.equal(voiceOff.filterEnabled, true);
  const filterOff = patchToSound({ ...full, filterSectionEnabled: false });
  assert.equal(filterOff.filterEnabled || filterOff.filter2Enabled, false);
  assert.equal(filterOff.attack, 0.2);
});

test("Modulation off drops the routes but keeps the modulators", () => {
  const sound = patchToSound({ ...full, modulation: { modulators: [{ id: "lfo1" }], routes: full.modulation.routes }, modulationEnabled: false });
  assert.equal(sound.modulation.routes.length, 0);
  assert.equal(sound.modulation.modulators.length, 1);
});

test("Effects off turns every effect and OTT off", () => {
  const off = { ...full, effectsEnabled: false };
  const sound = patchToSound(off);
  for (const key of ["driveEnabled", "bitcrushEnabled", "ringModEnabled", "chorusEnabled", "delayEnabled", "reverbEnabled"]) assert.equal(sound[key], false, key);
  assert.equal(patchPlayback(off).master.ottEnabled, false);
});
