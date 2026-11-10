// "Export for Logic": the sound as a playable sampled instrument. A
// recording every third key (audio/multisample.js), held notes looped,
// packed as one SoundFont plus a folder of looped WAVs, an SFZ map, a CSV
// of every recording's keys and loop, the patch, and a README.

import JSZip from "jszip";
import { exportRootNotes, recordZone, sustains, zoneKeyRange } from "./multisample.js";
import { writeSoundFont } from "./soundfont.js";
import { audioBufferToWav } from "./wav.js";
import { clamp, sanitizeFileName } from "../lib/helpers.js";
import { midiToNoteName } from "../lib/notes.js";

// Mappings of the pack's WAVs for other samplers (SFZ) and for reading
// (CSV): each recording, the keys it covers, and its loop.
function getSamplerMapping(zones, safeName, patchName, release) {
  const fileOf = (zone) => `${safeName}_samples/${safeName}_${midiToNoteName(zone.root)}.wav`;
  const sfzRegions = zones
    .map((zone) => {
      const { lo, hi } = zoneKeyRange(zone.root);
      const loop = zone.loop ? ` loop_mode=loop_continuous loop_start=${zone.loop.start} loop_end=${zone.loop.end - 1}` : " loop_mode=no_loop";
      return `<region> sample=${fileOf(zone)} pitch_keycenter=${zone.root} lokey=${lo} hikey=${hi}${loop}`;
    })
    .join("\n");

  const csvRows = [
    "file,root note,root midi,lowest key,highest key,loop start,loop end",
    ...zones.map((zone) => {
      const { lo, hi } = zoneKeyRange(zone.root);
      return `${fileOf(zone)},${midiToNoteName(zone.root)},${zone.root},${lo},${hi},${zone.loop?.start ?? ""},${zone.loop ? zone.loop.end - 1 : ""}`;
    }),
  ].join("\n");

  return {
    sfz: [`// ${patchName}`, "// For samplers that read SFZ (Logic doesn't: use the .sf2 or the WAV folder).", `<control> default_path=./`, `<global> ampeg_release=${release.toFixed(3)}`, sfzRegions].join("\n"),
    csv: csvRows,
  };
}

function readme({ patchName, safeName, held }) {
  return [
    `${patchName}`,
    "",
    "A sampled version of your Foliage sound: a recording every third key",
    "across the piano (A0 to C8, 30 in all), each playing its own key and",
    "the ones either side, so the whole keyboard plays.",
    held ? "Each note loops while you hold the key, so it lasts as long as you do." : "This sound dies away by itself, so each note plays once, tail and all.",
    "",
    "THE QUICK WAY (the .sf2 file)",
    "1. Unzip this file.",
    `2. In Finder, choose Go > Go to Folder and paste:`,
    "      ~/Music/Audio Music Apps/Sampler Instruments",
    "   (make the folder if it isn't there).",
    `3. Copy ${safeName}.sf2 into it.`,
    "4. In Logic, add a Software Instrument track with Sampler on it, open",
    "   Sampler's instrument menu at the top of its window, and pick",
    `   ${patchName}. Logic converts the SoundFont the first time.`,
    "",
    "THE MANUAL WAY (the WAV folder)",
    "1. Add a Software Instrument track with Sampler on it.",
    `2. Select every WAV in ${safeName}_samples/ in Finder.`,
    '3. Drag them onto Sampler and drop them on "Chromatic" > "Zone per',
    '   File". Each WAV carries its root key and loop, which Sampler reads.',
    `4. If any land on the wrong keys, ${safeName}_sample_map.csv lists`,
    "   where each one belongs.",
    "",
    "Don't drag the files onto the Tracks area: that makes audio regions,",
    "not an instrument.",
    "",
    "Included files:",
    `- ${safeName}.sf2: the whole instrument in one file`,
    `- ${safeName}_samples/: the same 30 recordings as WAVs, with root keys${held ? " and loops" : ""}`,
    `- ${safeName}.sfz: a mapping for SFZ samplers (not Logic)`,
    `- ${safeName}_sample_map.csv: each recording's keys and loop`,
    `- ${safeName}_patch.json: the Foliage patch; import it to edit the sound`,
  ].join("\n");
}

// Builds the pack. `render(frequency, seconds, noteOff)` plays the sound
// offline (an AudioBuffer); `onProgress(0..1)` follows the recordings.
// Returns { blob, fileName }.
export async function buildLogicPack({ sound, patchName, release, patchJson, sampleWav = null, render, onProgress = () => {} }) {
  const safeName = sanitizeFileName(patchName);
  const zones = [];
  for (const root of exportRootNotes) {
    const zone = await recordZone(sound, root, render);
    zones.push({ ...zone, ...zoneKeyRange(root) });
    onProgress(zones.length / exportRootNotes.length);
  }

  const zip = new JSZip();
  zip.file(`${safeName}.sf2`, writeSoundFont({ name: patchName, zones, release: clamp(release, 0.01, 2) }));

  const samplesFolder = zip.folder(`${safeName}_samples`);
  zones.forEach((zone) => {
    const buffer = new AudioBuffer({ length: zone.channels[0].length, numberOfChannels: zone.channels.length, sampleRate: zone.sampleRate });
    zone.channels.forEach((channel, c) => buffer.copyToChannel(channel, c));
    samplesFolder.file(`${safeName}_${midiToNoteName(zone.root)}.wav`, audioBufferToWav(buffer, zone.root, zone.loop));
  });

  const mapping = getSamplerMapping(zones, safeName, patchName, release);
  zip.file(`${safeName}_patch.json`, JSON.stringify(patchJson, null, 2));
  if (sampleWav) zip.file(`${safeName}_sample.wav`, sampleWav);
  zip.file(`${safeName}.sfz`, mapping.sfz);
  zip.file(`${safeName}_sample_map.csv`, mapping.csv);
  zip.file("README_IMPORT_INTO_LOGIC.txt", readme({ patchName, safeName, held: sustains(sound) }));

  return { blob: await zip.generateAsync({ type: "blob" }), fileName: `${safeName}_Logic_Sampler_Pack.zip` };
}
