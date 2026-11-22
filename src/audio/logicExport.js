// "Export for Logic": the sound as a playable sampled instrument. A
// recording every third key (audio/multisample.js), held notes looped,
// written as one SoundFont (.sf2). To use it, copy the file into
// ~/Library/Application Support/Logic/Sampler Instruments and pick it from
// Sampler's instrument menu; Logic converts it the first time.

import { exportRootNotes, recordZone, zoneKeyRange } from "./multisample.js";
import { writeSoundFont } from "./soundfont.js";
import { clamp, sanitizeFileName } from "../lib/helpers.js";

// Builds the SoundFont. `render(frequency, seconds, noteOff)` plays the
// sound offline (an AudioBuffer); `onProgress(0..1)` follows the
// recordings. Returns { blob, fileName }.
export async function buildLogicPack({ sound, patchName, release, render, onProgress = () => {} }) {
  const zones = [];
  for (const root of exportRootNotes) {
    const zone = await recordZone(sound, root, render);
    zones.push({ ...zone, ...zoneKeyRange(root) });
    onProgress(zones.length / exportRootNotes.length);
  }

  const blob = writeSoundFont({ name: patchName, zones, release: clamp(release, 0.01, 2) });
  return { blob, fileName: `${sanitizeFileName(patchName)}.sf2` };
}
