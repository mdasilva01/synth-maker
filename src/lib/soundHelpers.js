// The patch format's version, and small pieces Randomize
// (lib/randomizer/rollPatch.js) and the app build sounds from.

import { buildPreset } from "./shapes.js";
import { createEnvelope, nextModulatorId } from "./modulation.js";
import { clamp } from "./helpers.js";

// The patch format (lib/patchFile.js: writePatch and readPatch). A patch of
// any other version isn't read.
export const soundVersion = 5;

// A filter envelope: an ADSR envelope routed to Filter 1 in Hz.
// With `velocity`, the sweep is scaled via velocity: harder notes open it
// further.
export function addFilterEnvelope(modulation, { attack, decay, sustain, release, amount }, { velocity = false } = {}) {
  const id = nextModulatorId(modulation.modulators, "env");
  const envelope = createEnvelope(id, { polarity: "unipolar", style: "adsr", attack, decay, sustain, release, shape: buildPreset("zap") });
  return {
    modulators: [...modulation.modulators, envelope],
    routes: [...modulation.routes, { source: id, target: "filterHz", amount, ...(velocity ? { via: "velocity" } : {}) }],
  };
}

// The noise tone for a pitched type: low and dark under a bass, a band
// following the filter for everything else. (Drums and FX set their own.)
export function getTypeNoiseColor(type, cutoff) {
  if (type === "bass") return { noiseFilterType: "lowpass", noiseColor: Math.round(clamp(cutoff * 0.85, 180, 2600)), noiseResonance: 0.7 };
  return { noiseFilterType: "bandpass", noiseColor: Math.round(clamp(cutoff * 0.75, 650, 5200)), noiseResonance: 0.8 };
}

// Layers spread left and right, by position among the enabled ones.
const widePans = [-0.32, 0.32, -0.18, 0.18, -0.46, 0.46, -0.08, 0.08];
export function getWidePan(index, total) {
  return total > 1 ? widePans[index % widePans.length] : 0;
}
