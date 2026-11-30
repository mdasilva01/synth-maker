// The patch format's version, and small pieces Randomize builds sounds
// from (lib/randomizer/rollPatch.js).

import { buildPreset } from "./shapes.js";
import { createEnvelope, nextModulatorId } from "./modulation.js";
import { clamp } from "./helpers.js";

// The patch format (lib/patchFile.js: writePatch and readPatch). A patch of
// any other version isn't read.
export const soundVersion = 5;

// A filter envelope: an ADSR envelope routed to Filter 1 in Hz.
export function addFilterEnvelope(modulation, { attack, decay, sustain, release, amount }) {
  const id = nextModulatorId(modulation.modulators, "env");
  const envelope = createEnvelope(id, { polarity: "unipolar", style: "adsr", attack, decay, sustain, release, shape: buildPreset("zap") });
  return {
    id,
    modulation: {
      modulators: [...modulation.modulators, envelope],
      routes: [...modulation.routes, { source: id, target: "filterHz", amount }],
    },
  };
}

// The noise tone for a pitched type: low and dark under a bass, a band
// following the filter for everything else. (Drums and FX set their own.)
export function getTypeNoiseColor(type, cutoff) {
  if (type === "bass") return { noiseFilterType: "lowpass", noiseColor: Math.round(clamp(cutoff * 0.85, 180, 2600)), noiseResonance: 0.7 };
  return { noiseFilterType: "bandpass", noiseColor: Math.round(clamp(cutoff * 0.75, 650, 5200)), noiseResonance: 0.8 };
}

// How the Wide and Scattered spaces spread oscillators, by position among
// the enabled ones.
const spacePans = {
  scattered: [-0.76, 0.72, -0.42, 0.38, -0.9, 0.88, -0.18, 0.16],
  wide: [-0.32, 0.32, -0.18, 0.18, -0.46, 0.46, -0.08, 0.08],
};
export function getSpacePan(space, index, total) {
  const pattern = spacePans[space];
  return pattern && total > 1 ? pattern[index % pattern.length] : 0;
}
