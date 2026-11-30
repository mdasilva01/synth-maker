// "Export for Logic": the sound as a playable sampled instrument. A
// recording every third key across the piano (audio/multisample.js), held
// notes looped, saved as 30 WAVs in a zip. Each WAV's smpl chunk carries its
// root key (and loop), so in Logic: select them all, drag them onto
// Sampler's Mapping tab, and choose "Zone per File". A WAV carries no key
// range; Sampler's automap stretches the zones over every key. The patch
// goes in too, beside the samples, so Import patch can open the pack again
// to edit it.

import JSZip from "jszip";
import { exportRootNotes, recordZone } from "./multisample.js";
import { audioBufferToWav } from "./wav.js";
import { sanitizeFileName } from "../lib/helpers.js";
import { chromaticNotes } from "../lib/patchDefaults.js";

// A key's name the way Logic writes it, where middle C (MIDI 60) is C3 (one
// octave lower than Foliage's keyboard, which calls it C4). Logic's Sampler
// can take a file's root key from its name, so the names must agree with
// the root key stored in each file's smpl chunk; otherwise every zone lands
// an octave off.
function logicNoteName(midi) {
  return `${chromaticNotes[midi % 12]}${Math.floor(midi / 12) - 2}`;
}

// Builds the zip. `patch` is the patch file's JSON (lib/patchFile.js);
// `render(frequency, seconds, noteOff)` plays the sound offline (an
// AudioBuffer); `onProgress(0..1)` follows the recordings.
// Returns { blob, fileName }.
export async function buildLogicPack({ sound, patch, patchName, render, onProgress = () => {} }) {
  const safeName = sanitizeFileName(patchName);
  const zip = new JSZip();
  zip.file(`${safeName}.json`, JSON.stringify(patch, null, 2));
  const folder = zip.folder(`${safeName}_samples`);
  let done = 0;
  for (const root of exportRootNotes) {
    const zone = await recordZone(sound, root, render);
    const buffer = new AudioBuffer({ length: zone.channels[0].length, numberOfChannels: zone.channels.length, sampleRate: zone.sampleRate });
    zone.channels.forEach((channel, c) => buffer.copyToChannel(channel, c));
    folder.file(`${safeName}_${logicNoteName(root)}.wav`, audioBufferToWav(buffer, root, zone.loop));
    onProgress(++done / exportRootNotes.length);
  }
  return { blob: await zip.generateAsync({ type: "blob" }), fileName: `${safeName}_Logic_Samples.zip` };
}
