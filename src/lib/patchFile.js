// Reading and writing patch files (see App: Save patch, Import patch).

import { getSample } from "./sampleTables.js";

// A patch's sampler settings pointed at audio that came with it (or left
// naming audio that isn't loaded, so the panel can ask for it).
export function withSampleAudio(settings, sampleId) {
  const recording = getSample(sampleId);
  if (!recording) return settings;
  return { ...settings, sampleId, sampleName: settings.sampleName || recording.name, sampleSeconds: recording.seconds, end: Math.min(settings.end || recording.seconds, recording.seconds) };
}
