// A SoundFont 2 (.sf2) writer for a multisampled instrument: one preset,
// one instrument, a zone per recording (two for stereo: a left and a right
// sample, linked and panned hard to each side). Logic's Sampler converts
// SoundFont files placed in ~/Music/Audio Music Apps/Sampler Instruments,
// and most other samplers open them directly.
//
// Layout (SoundFont 2.01 spec): RIFF "sfbk" holding
//   LIST INFO  version, sound engine, name, the tool that made it
//   LIST sdta  smpl: every sample as 16-bit mono, each followed by 46 zeros
//   LIST pdta  phdr pbag pmod pgen inst ibag imod igen shdr (the "hydra"),
//              each list ending in a terminal record.

// Generator numbers used here.
const gen = {
  pan: 17,
  attackVolEnv: 34,
  releaseVolEnv: 38,
  instrument: 41,
  keyRange: 43,
  sampleID: 53,
  sampleModes: 54,
  overridingRootKey: 58,
};

const sampleType = { mono: 1, right: 2, left: 4 };

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

// Seconds as SoundFont timecents (1200 per doubling, from 1 s).
function timecents(seconds) {
  return Math.round(clamp(1200 * Math.log2(Math.max(seconds, 0.001)), -12000, 8000));
}

// A growing little-endian byte buffer.
class Bytes {
  constructor() {
    this.parts = [];
    this.length = 0;
  }
  push(part) {
    this.parts.push(part);
    this.length += part.byteLength;
  }
  u8(value) {
    this.push(new Uint8Array([value & 0xff]));
  }
  i8(value) {
    this.push(new Int8Array([value]));
  }
  u16(value) {
    const b = new DataView(new ArrayBuffer(2));
    b.setUint16(0, value, true);
    this.push(new Uint8Array(b.buffer));
  }
  i16(value) {
    const b = new DataView(new ArrayBuffer(2));
    b.setInt16(0, value, true);
    this.push(new Uint8Array(b.buffer));
  }
  u32(value) {
    const b = new DataView(new ArrayBuffer(4));
    b.setUint32(0, value, true);
    this.push(new Uint8Array(b.buffer));
  }
  // A fixed-length ASCII field, zero-padded (names are 20 bytes).
  text(value, length) {
    const out = new Uint8Array(length);
    const ascii = value.replace(/[^\x20-\x7e]/g, "").slice(0, length - 1);
    for (let i = 0; i < ascii.length; i++) out[i] = ascii.charCodeAt(i);
    this.push(out);
  }
}

function fourCC(id) {
  return new Uint8Array([...id].map((c) => c.charCodeAt(0)));
}

// A RIFF chunk (padded to an even length) as a list of parts.
function chunk(id, body) {
  const out = new Bytes();
  out.push(fourCC(id));
  out.u32(body.length);
  body.parts.forEach((part) => out.push(part));
  if (body.length % 2) out.u8(0);
  return out;
}

function list(type, chunks) {
  const body = new Bytes();
  body.push(fourCC(type));
  chunks.forEach((c) => c.parts.forEach((part) => body.push(part)));
  return chunk("LIST", body);
}

// A zero-terminated string chunk, padded to an even length.
function zstr(id, value) {
  const ascii = value.replace(/[^\x20-\x7e]/g, "").slice(0, 255);
  // At least one zero after the text, and an even length in all.
  const bytes = new Uint8Array(ascii.length + (ascii.length % 2 ? 1 : 2));
  for (let i = 0; i < ascii.length; i++) bytes[i] = ascii.charCodeAt(i);
  const body = new Bytes();
  body.push(bytes);
  return chunk(id, body);
}

function toInt16(data) {
  const out = new Int16Array(data.length);
  for (let i = 0; i < data.length; i++) {
    const s = clamp(data[i], -1, 1);
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}

// SoundFont note names fit in 20 bytes: "Foliage C4 L".
function noteName(midi) {
  const names = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  return `${names[midi % 12]}${Math.floor(midi / 12) - 1}`;
}

// `zones`: [{ root, lo, hi, sampleRate, channels: [Float32Array, ...], loop: { start, end } | null }]
// `release`: seconds the sound takes to fade after the key is let go.
export function writeSoundFont({ name, zones, release = 0.3 }) {
  const presetName = name || "Foliage";

  // --- Samples -----------------------------------------------------------
  const samples = []; // shdr records
  const smpl = new Bytes();
  let position = 0; // in sample points
  const zoneSamples = zones.map((zone) => {
    const stereo = zone.channels.length > 1;
    const sides = stereo ? ["left", "right"] : ["mono"];
    const ids = sides.map((side, s) => {
      const data = toInt16(zone.channels[s]);
      const start = position;
      const end = start + data.length;
      smpl.push(new Uint8Array(data.buffer));
      // 46 zero points after every sample (the spec's guard).
      smpl.push(new Uint8Array(46 * 2));
      position = end + 46;
      const loopStart = zone.loop ? start + zone.loop.start : start + Math.min(8, data.length);
      const loopEnd = zone.loop ? start + zone.loop.end : Math.max(loopStart, end - Math.min(8, data.length));
      samples.push({
        name: `${noteName(zone.root)} ${side === "mono" ? "" : side === "left" ? "L" : "R"}`.trim(),
        start,
        end,
        loopStart,
        loopEnd,
        sampleRate: zone.sampleRate,
        pitch: zone.root,
        type: sampleType[side],
        link: 0,
      });
      return samples.length - 1;
    });
    if (stereo) {
      samples[ids[0]].link = ids[1];
      samples[ids[1]].link = ids[0];
    }
    return { zone, ids, sides };
  });

  // --- Instrument zones --------------------------------------------------
  // The first (global) zone holds what every zone shares: the release.
  const igen = [];
  const ibag = [];
  ibag.push(igen.length);
  igen.push([gen.attackVolEnv, timecents(0.001)]);
  igen.push([gen.releaseVolEnv, timecents(release)]);
  zoneSamples.forEach(({ zone, ids, sides }) => {
    ids.forEach((id, s) => {
      ibag.push(igen.length);
      // keyRange first, sampleID last (the spec's order).
      igen.push([gen.keyRange, (zone.hi << 8) | zone.lo]);
      if (sides[s] !== "mono") igen.push([gen.pan, sides[s] === "left" ? -500 : 500]);
      igen.push([gen.sampleModes, zone.loop ? 1 : 0]);
      igen.push([gen.overridingRootKey, zone.root]);
      igen.push([gen.sampleID, id]);
    });
  });

  // --- Hydra -------------------------------------------------------------
  const phdr = new Bytes();
  phdr.text(presetName, 20);
  phdr.u16(0); // preset number
  phdr.u16(0); // bank
  phdr.u16(0); // first pbag
  phdr.u32(0);
  phdr.u32(0);
  phdr.u32(0);
  phdr.text("EOP", 20);
  phdr.u16(0);
  phdr.u16(0);
  phdr.u16(1);
  phdr.u32(0);
  phdr.u32(0);
  phdr.u32(0);

  const pbag = new Bytes();
  pbag.u16(0);
  pbag.u16(0);
  pbag.u16(1);
  pbag.u16(0);

  const pmod = new Bytes();
  pmod.push(new Uint8Array(10));

  const pgen = new Bytes();
  pgen.u16(gen.instrument);
  pgen.u16(0);
  pgen.u16(0);
  pgen.u16(0);

  const inst = new Bytes();
  inst.text(presetName, 20);
  inst.u16(0);
  inst.text("EOI", 20);
  inst.u16(ibag.length);

  const ibagBytes = new Bytes();
  ibag.forEach((genIndex) => {
    ibagBytes.u16(genIndex);
    ibagBytes.u16(0);
  });
  ibagBytes.u16(igen.length);
  ibagBytes.u16(0);

  const imod = new Bytes();
  imod.push(new Uint8Array(10));

  const igenBytes = new Bytes();
  igen.forEach(([oper, amount]) => {
    igenBytes.u16(oper);
    if (oper === gen.keyRange) igenBytes.u16(amount);
    else igenBytes.i16(amount);
  });
  igenBytes.u16(0);
  igenBytes.u16(0);

  const shdr = new Bytes();
  samples.forEach((s) => {
    shdr.text(s.name, 20);
    shdr.u32(s.start);
    shdr.u32(s.end);
    shdr.u32(s.loopStart);
    shdr.u32(s.loopEnd);
    shdr.u32(s.sampleRate);
    shdr.u8(s.pitch);
    shdr.i8(0);
    shdr.u16(s.link);
    shdr.u16(s.type);
  });
  shdr.text("EOS", 20);
  for (let i = 0; i < 5; i++) shdr.u32(0);
  shdr.u8(0);
  shdr.i8(0);
  shdr.u16(0);
  shdr.u16(0);

  // --- File --------------------------------------------------------------
  const ifil = new Bytes();
  ifil.u16(2);
  ifil.u16(1);
  const info = list("INFO", [chunk("ifil", ifil), zstr("isng", "EMU8000"), zstr("INAM", presetName), zstr("ISFT", "Foliage")]);
  const sdta = list("sdta", [chunk("smpl", smpl)]);
  const pdta = list("pdta", [
    chunk("phdr", phdr),
    chunk("pbag", pbag),
    chunk("pmod", pmod),
    chunk("pgen", pgen),
    chunk("inst", inst),
    chunk("ibag", ibagBytes),
    chunk("imod", imod),
    chunk("igen", igenBytes),
    chunk("shdr", shdr),
  ]);

  const body = new Bytes();
  body.push(fourCC("sfbk"));
  [info, sdta, pdta].forEach((c) => c.parts.forEach((part) => body.push(part)));
  const file = chunk("RIFF", body);
  return new Blob(file.parts, { type: "audio/x-soundfont" });
}
