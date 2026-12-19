// WAV encoding and loudness normalization for rendered audio.

import { clamp } from "../lib/helpers.js";

export function normalizeAudioBuffer(buffer, targetDb = -15) {
  const threshold = 0.006;
  let sumSquares = 0;
  let activeSamples = 0;
  let peak = 0;
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < data.length; i++) {
      const abs = Math.abs(data[i]);
      peak = Math.max(peak, abs);
      if (abs >= threshold) {
        sumSquares += data[i] * data[i];
        activeSamples++;
      }
    }
  }
  if (activeSamples === 0 || peak === 0) return buffer;

  const activeRms = Math.sqrt(sumSquares / activeSamples);
  const targetRms = 10 ** (targetDb / 20);
  const rmsGain = targetRms / Math.max(activeRms, 0.0001);
  const peakGain = 0.96 / peak;
  const gain = clamp(Math.min(rmsGain, peakGain), 0.25, 10);
  for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
    const data = buffer.getChannelData(channel);
    for (let i = 0; i < data.length; i++) data[i] = clamp(data[i] * gain, -0.98, 0.98);
  }
  return buffer;
}

// `loop` ({ start, end }, in samples, end being the first sample after the
// loop) is written into the smpl chunk as a forward loop.
export function audioBufferToWav(buffer, rootMidiNote, loop = null) {
  const numChannels = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const length = buffer.length;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = length * blockAlign;

  // The "smpl" chunk's MIDIUnityNote tells samplers (including Logic's
  // Sampler) which key this file plays back at native pitch, so dropping
  // the exported files straight into Logic auto-maps them with no manual
  // root-key assignment. Its loop, when there is one, keeps a held note
  // going.
  const hasRootNote = typeof rootMidiNote === "number";
  const loopCount = hasRootNote && loop ? 1 : 0;
  const smplChunkSize = 36 + loopCount * 24;
  const smplBytes = hasRootNote ? 8 + smplChunkSize : 0;
  const headerSize = 44 + smplBytes;
  const arrayBuffer = new ArrayBuffer(headerSize + dataSize);
  const view = new DataView(arrayBuffer);

  const writeString = (offset, string) => {
    for (let i = 0; i < string.length; i++) view.setUint8(offset + i, string.charCodeAt(i));
  };

  writeString(0, "RIFF");
  view.setUint32(4, headerSize - 8 + dataSize, true);
  writeString(8, "WAVE");
  writeString(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);

  let offset = 36;

  if (hasRootNote) {
    writeString(offset, "smpl");
    const fields = [
      smplChunkSize,
      0, 0, // manufacturer, product
      Math.round(1e9 / sampleRate), // sample period (ns)
      rootMidiNote, // MIDI unity note
      0, 0, 0, // MIDI pitch fraction, SMPTE format, SMPTE offset
      loopCount, // number of sample loops
      0, // sampler data
      // The loop: cue point id, type (forward), first and last sample,
      // fraction, play count (forever).
      ...(loopCount ? [0, 0, loop.start, loop.end - 1, 0, 0] : []),
    ];
    fields.forEach((value, i) => view.setUint32(offset + 4 + 4 * i, value, true));
    offset += smplBytes;
  }

  writeString(offset, "data");
  view.setUint32(offset + 4, dataSize, true);
  offset += 8;

  for (let i = 0; i < length; i++) {
    for (let channel = 0; channel < numChannels; channel++) {
      const sample = clamp(buffer.getChannelData(channel)[i], -1, 1);
      const intSample = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
      view.setInt16(offset, intSample, true);
      offset += 2;
    }
  }

  return new Blob([arrayBuffer], { type: "audio/wav" });
}
