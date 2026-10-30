// Band drum machine. Every drum is synthesized here sample by sample instead
// of through the synth voice. Each kit piece rolls its own continuous set of
// parameters (no fixed presets), steered by its traits, renders a few
// round-robin hits once per audio context, and plays them back as buffers.

const roundRobin = 3;
const maxSeconds = 2;

const rand = (min, max) => min + Math.random() * (max - min);
const randInt = (min, max) => Math.floor(rand(min, max + 1));
const chance = (p) => Math.random() < p;
const pick = (items) => items[Math.floor(Math.random() * items.length)];
const clamp = (value, min, max) => Math.min(max, Math.max(min, value));
// Uniform on a log scale, for frequencies.
const logRand = (min, max) => min * (max / min) ** Math.random();

function midiToFrequency(midi) {
  return 440 * 2 ** ((midi - 69) / 12);
}

// ---------------------------------------------------------------------------
// Specs: everything random is decided here, so a candidate keeps its character
// across preview, playback and export. Names describe what was rolled.

// A poor `envFit` stretches every decay: a smeared tail that drags against a
// tight groove (about 2x for a middling fit, 3-4.5x for a clash).
export function createDrumSpec(role, { traits, envFit, octaveShift = 0, pattern }) {
  const fits = envFit > 0.5;
  const stretch = fits ? 1 : envFit > 0.2 ? rand(1.8, 2.5) : rand(3, 4.5);
  const tone = 0.7 + traits.bright * 0.7;
  const common = {
    kind: role,
    drive: 1 + traits.grit ** 2 * rand(1.5, 4),
    crushBits: traits.grit > 0.75 && chance(0.6) ? randInt(6, 10) : 0,
    crushHold: randInt(1, 3),
    width: traits.width,
    longTail: !fits,
  };
  const specs = { kick: kickSpec, clap: clapSpec, snare: snareSpec, hat: hatSpec, perc: percSpec };
  return { ...common, ...specs[role]({ traits, stretch, tone, octaveShift, pattern, common }) };
}

function kickSpec({ stretch, tone, octaveShift, pattern }) {
  // Tune to the song's key, folded into the kick's range.
  const midi = pattern?.notes?.[0]?.midi ?? 36;
  let end = midiToFrequency(midi) * 2 ** octaveShift;
  while (end > 68 && octaveShift <= 0) end /= 2;
  while (end < 38 && octaveShift >= 0) end *= 2;
  const spec = {
    midi,
    end,
    start: end * rand(3, 9),
    sweep: rand(0.015, 0.07),
    decay: rand(0.12, 0.4) * Math.sqrt(stretch),
    shape: rand(0, 1), // 0 = pure sine, 1 = rounded square-ish
    click: rand(0, 1) * tone,
    clickTone: logRand(1200, 5000),
    sub: rand(0, 0.5),
    level: 1,
  };
  const noun = spec.decay > 0.3 ? "boomy kick" : spec.start / end > 7 ? "punchy kick" : spec.click > 0.75 ? "clicky kick" : spec.shape > 0.7 ? "round kick" : "kick";
  return { ...spec, noun };
}

function clapSpec({ traits, stretch, tone }) {
  const bursts = randInt(1, 6);
  const spec = {
    bursts,
    spacing: rand(0.004, 0.015),
    burstDecay: rand(0.0015, 0.006),
    center: logRand(700, 2800) * tone,
    q: rand(0.8, 3),
    tail: rand(0.015, 0.09) * (bursts <= 2 ? 0.6 : 1) * stretch,
    air: traits.bright * rand(0, 0.3),
    body: chance(0.25) ? rand(170, 260) : 0,
    level: 0.65,
  };
  const noun = bursts <= 2 ? "snap" : spec.body ? "clap-snare" : bursts >= 5 ? "stacked clap" : spec.center < 1000 ? "low clap" : spec.tail > 0.07 ? "roomy clap" : "clap";
  return { ...spec, noun };
}

function snareSpec({ stretch, tone }) {
  const spec = {
    body: logRand(140, 300),
    bodyRatio: rand(1.3, 2.1),
    bodyDecay: rand(0.02, 0.08) * Math.sqrt(stretch),
    drop: rand(1, 2),
    dropTime: rand(0.008, 0.04),
    bodyMix: rand(0.3, 1.2),
    hp: logRand(800, 3500),
    lp: logRand(4000, 15000) * tone,
    snap: rand(0.025, 0.09) * stretch,
    snapMix: rand(0.3, 0.9),
    crack: rand(0.1, 1),
    rim: chance(0.25) ? rand(1500, 2400) : 0,
    level: 1.05,
  };
  const noun = spec.rim ? "rim snare" : spec.lp < 6500 ? "lo-fi snare" : spec.bodyMix > 0.95 ? "fat snare" : spec.body > 240 && spec.snap < 0.045 ? "tight snare" : "snare";
  return { ...spec, noun };
}

function hatSpec({ stretch, tone, pattern }) {
  const spec = {
    metal: rand(0, 1),
    base: logRand(170, 450),
    center: logRand(6000, 13000) * (0.85 + (tone - 0.7) * 0.4),
    q: rand(0.6, 1.6),
    hp: logRand(4500, 10000),
    attack: chance(0.2) ? rand(0.003, 0.009) : rand(0.0002, 0.001),
    decay: rand(0.006, 0.03) * stretch,
    openDecay: rand(0.05, 0.15) * stretch,
    level: 0.75,
  };
  const kind = spec.attack > 0.003 ? "shaker" : spec.metal > 0.65 ? "metallic hats" : spec.decay < 0.01 ? "tick hats" : "hats";
  return { ...spec, noun: pattern?.open && kind.endsWith("hats") ? `open ${kind}` : kind };
}

function percSpec({ stretch, tone, octaveShift }) {
  const freq = logRand(180, 2800) * 2 ** octaveShift;
  const square = chance(0.2);
  const spec = {
    freq,
    // Lower drums ring longer.
    decay: clamp(rand(0.6, 1.6) * (2.5 / Math.sqrt(freq)), 0.005, 0.15) * stretch,
    partials: Array.from({ length: randInt(0, 2) }, () => ({ ratio: pick([0.5, 1.48, 1.5, 2, 2.76, 3.2]), level: rand(0.2, 0.6) })),
    drop: chance(0.4) ? rand(1.05, 1.4) : 1,
    square,
    click: rand(0.1, 0.6) * tone,
    level: 0.72,
  };
  const noun = freq < 450 ? (spec.drop > 1.1 ? "tom" : "conga") : freq < 1200 ? (square ? "cowbell" : "woodblock") : spec.decay < 0.012 ? "rimshot" : "clave";
  return { ...spec, noun };
}

// ---------------------------------------------------------------------------
// DSP

function biquad(type, freq, q, sampleRate) {
  const w = (2 * Math.PI * clamp(freq, 20, sampleRate * 0.45)) / sampleRate;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  let b0;
  let b1;
  let b2;
  if (type === "lowpass") [b0, b1, b2] = [(1 - cos) / 2, 1 - cos, (1 - cos) / 2];
  else if (type === "highpass") [b0, b1, b2] = [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2];
  else [b0, b1, b2] = [alpha, 0, -alpha];
  const a0 = 1 + alpha;
  const a1 = (-2 * cos) / a0;
  const a2 = (1 - alpha) / a0;
  b0 /= a0;
  b1 /= a0;
  b2 /= a0;
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  return (x) => {
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    return y;
  };
}

const noise = () => Math.random() * 2 - 1;
// Envelope with a short linear attack, then exponential decay.
const hit = (t, attack, decay) => (t < 0 ? 0 : t < attack ? t / attack : Math.exp(-(t - attack) / decay));

function lengthFor(spec, open) {
  const longest = {
    kick: () => spec.decay * 7,
    clap: () => spec.spacing * spec.bursts + spec.tail * 7,
    snare: () => Math.max(spec.snap, spec.bodyDecay) * 7,
    hat: () => spec.attack + (open ? spec.openDecay : spec.decay) * 7,
    perc: () => spec.decay * 8,
  }[spec.kind]();
  return Math.min(maxSeconds, longest + 0.01);
}

// One channel of one hit. `timing` is shared by both channels of a hit (so
// the stereo image stays coherent); noise differs per channel.
function renderChannel(spec, sampleRate, length, timing, open) {
  const out = new Float32Array(length);
  const dt = 1 / sampleRate;

  if (spec.kind === "kick") {
    const clickBand = biquad("bandpass", spec.clickTone, 0.9, sampleRate);
    let phase = 0;
    for (let i = 0; i < length; i++) {
      const t = i * dt;
      const frequency = spec.end + (spec.start - spec.end) * Math.exp(-t / spec.sweep);
      phase += 2 * Math.PI * frequency * dt;
      const sine = Math.sin(phase);
      // Shape pushes the sine toward a rounded square for more harmonics.
      const body = Math.tanh(sine * (1 + spec.shape * 4)) / Math.tanh(1 + spec.shape * 4);
      const amp = hit(t, 0.0008, spec.decay) * (1 - spec.sub) + hit(t, 0.002, spec.decay * 1.8) * spec.sub;
      out[i] = body * amp + clickBand(noise()) * hit(t, 0.0002, 0.003) * spec.click * 3;
    }
    return out;
  }

  if (spec.kind === "clap") {
    const band = biquad("bandpass", spec.center, spec.q, sampleRate);
    const air = biquad("highpass", 3200, 0.7, sampleRate);
    const low = biquad("highpass", 350, 0.7, sampleRate);
    const last = timing.bursts[timing.bursts.length - 1];
    let phase = 0;
    for (let i = 0; i < length; i++) {
      const t = i * dt;
      let env = 0;
      timing.bursts.forEach((start, index) => {
        env = Math.max(env, (0.7 + index * 0.1) * hit(t - start, 0.0003, spec.burstDecay));
      });
      env += 0.55 * hit(t - last, 0.001, spec.tail);
      const n = noise();
      let body = 0;
      if (spec.body) {
        phase += 2 * Math.PI * spec.body * dt;
        body = Math.sin(phase) * hit(t, 0.0005, 0.04) * 0.5;
      }
      out[i] = low(band(n) * 3 + air(n) * spec.air) * env + body;
    }
    return out;
  }

  if (spec.kind === "snare") {
    const hp = biquad("highpass", spec.hp, 0.7, sampleRate);
    const lp = biquad("lowpass", spec.lp, 0.7, sampleRate);
    let phase1 = timing.phase;
    let phase2 = timing.phase;
    let phase3 = 0;
    for (let i = 0; i < length; i++) {
      const t = i * dt;
      const sweep = 1 + (spec.drop - 1) * Math.exp(-t / spec.dropTime);
      phase1 += 2 * Math.PI * spec.body * sweep * dt;
      phase2 += 2 * Math.PI * spec.body * spec.bodyRatio * sweep * dt;
      const body = (Math.sin(phase1) * hit(t, 0.0005, spec.bodyDecay) + 0.5 * Math.sin(phase2) * hit(t, 0.0005, spec.bodyDecay * 0.55)) * spec.bodyMix;
      const n = noise();
      const snap = lp(hp(n)) * hit(t, 0.001, spec.snap) * spec.snapMix * 1.6;
      const crack = n * hit(t, 0.0002, 0.0025) * spec.crack;
      let rim = 0;
      if (spec.rim) {
        phase3 += 2 * Math.PI * spec.rim * dt;
        rim = Math.sin(phase3) * hit(t, 0.0002, 0.015) * 0.5;
      }
      out[i] = body + snap + crack + rim;
    }
    return out;
  }

  if (spec.kind === "hat") {
    // Six detuned square waves like the 808's: metallic, not white noise.
    const ratios = [1, 1.4827, 1.8003, 2.5464, 2.6301, 3.8968];
    const phases = ratios.map(() => Math.random());
    const band = biquad("bandpass", spec.center, spec.q, sampleRate);
    const hp = biquad("highpass", spec.hp, 0.7, sampleRate);
    const decay = open ? spec.openDecay : spec.decay;
    for (let i = 0; i < length; i++) {
      const t = i * dt;
      let metal = 0;
      for (let k = 0; k < ratios.length; k++) {
        phases[k] = (phases[k] + spec.base * ratios[k] * dt) % 1;
        metal += phases[k] < 0.5 ? 1 : -1;
      }
      const source = (metal / 6) * spec.metal + noise() * (1 - spec.metal);
      out[i] = hp(band(source)) * hit(t, spec.attack, decay);
    }
    return out;
  }

  // Perc: a tuned partial (sine, or square through a band for a cowbell
  // color), optional extra modes, and a click.
  const click = biquad("bandpass", 3000, 0.8, sampleRate);
  const bell = biquad("bandpass", spec.freq * 1.7, 0.9, sampleRate);
  let phase = timing.phase;
  const partialPhases = spec.partials.map(() => 0);
  for (let i = 0; i < length; i++) {
    const t = i * dt;
    const sweep = 1 + (spec.drop - 1) * Math.exp(-t / 0.01);
    phase += 2 * Math.PI * spec.freq * sweep * dt;
    let value = spec.square ? bell(Math.sin(phase) > 0 ? 1 : -1) * 2 : Math.sin(phase);
    value *= hit(t, 0.0004, spec.decay);
    spec.partials.forEach((partial, k) => {
      partialPhases[k] += 2 * Math.PI * spec.freq * partial.ratio * sweep * dt;
      value += Math.sin(partialPhases[k]) * hit(t, 0.0003, spec.decay * 0.6) * partial.level;
    });
    out[i] = value + click(noise()) * hit(t, 0.0002, 0.002) * spec.click * 2;
  }
  return out;
}

// Grit (saturation and crush), then normalize by the hit's body loudness
// (RMS over its first 60 ms, so every hit punches about the same), capped so
// no hit clips, with a short fade out.
function finish(channels, spec, sampleRate) {
  let peak = 0;
  let energy = 0;
  const window = Math.min(channels[0].length, Math.round(sampleRate * 0.06));
  channels.forEach((data) => {
    let held = 0;
    const step = spec.crushBits ? 2 ** (spec.crushBits - 1) : 0;
    for (let i = 0; i < data.length; i++) {
      let value = Math.tanh(data[i] * spec.drive) / Math.tanh(spec.drive);
      if (step) {
        if (i % spec.crushHold === 0) held = Math.round(value * step) / step;
        value = held;
      }
      data[i] = value;
      peak = Math.max(peak, Math.abs(value));
      if (i < window) energy += value * value;
    }
  });
  const rms = Math.sqrt(energy / (window * channels.length));
  const scale = Math.min(0.25 / Math.max(rms, 1e-6), 0.95 / Math.max(peak, 1e-6));
  channels.forEach((data) => {
    const fade = Math.min(data.length, 256);
    for (let i = 0; i < data.length; i++) {
      const tail = data.length - i;
      data[i] *= scale * (tail < fade ? tail / fade : 1);
    }
  });
}

function renderHits(audioContext, spec, open) {
  const sampleRate = audioContext.sampleRate;
  const length = Math.ceil(lengthFor(spec, open) * sampleRate);
  // The kick stays mono; claps and hats spread the most.
  const spread = spec.kind === "kick" ? 0 : clamp(spec.width, 0, 1) * (spec.kind === "clap" || spec.kind === "hat" ? 0.7 : 0.3);

  return Array.from({ length: roundRobin }, () => {
    // Small per-hit jitter so repeats don't sound machine-gunned.
    const timing = {
      phase: Math.random() * 0.3,
      bursts: spec.kind === "clap" ? Array.from({ length: spec.bursts }, (_, index) => Math.max(0, index * spec.spacing + rand(-0.001, 0.001))) : [],
    };
    const left = renderChannel(spec, sampleRate, length, timing, open);
    const other = spread > 0 ? renderChannel(spec, sampleRate, length, timing, open) : left;
    const right = left.map((value, i) => value * (1 - spread) + other[i] * spread);
    finish([left, right], spec, sampleRate);
    const buffer = audioContext.createBuffer(2, length, sampleRate);
    buffer.copyToChannel(left, 0);
    buffer.copyToChannel(right, 1);
    return buffer;
  });
}

const hitCache = new WeakMap();

function hitsFor(audioContext, spec, open) {
  let bySpec = hitCache.get(audioContext);
  if (!bySpec) {
    bySpec = new WeakMap();
    hitCache.set(audioContext, bySpec);
  }
  if (!bySpec.has(spec)) bySpec.set(spec, {});
  const sets = bySpec.get(spec);
  const key = open && spec.kind === "hat" ? "open" : "closed";
  if (!sets[key]) sets[key] = { buffers: renderHits(audioContext, spec, key === "open"), next: 0 };
  return sets[key];
}

// Plays one hit. Pitched drums (kick, perc) follow the note by playback rate.
// Returns the same shape as a synth voice so the player can release, cap and
// clean it up the same way.
export function playDrum(audioContext, spec, { time, destination, gain, midi = 60, open = false, reverbSend = null, reverbMix = 0 }) {
  const hits = hitsFor(audioContext, spec, open);
  const buffer = hits.buffers[hits.next++ % hits.buffers.length];
  const source = audioContext.createBufferSource();
  const ampGain = audioContext.createGain();
  const dry = audioContext.createGain();
  source.buffer = buffer;
  const rate = spec.kind === "perc" ? 2 ** ((midi - 60) / 12) : spec.kind === "kick" ? 2 ** ((midi - spec.midi) / 12) : 1;
  source.playbackRate.value = rate;
  ampGain.gain.value = gain * spec.level;
  source.connect(ampGain);
  ampGain.connect(dry);
  dry.connect(destination);
  const nodes = [ampGain, dry];

  if (reverbSend && reverbMix > 0.001) {
    const send = audioContext.createGain();
    send.gain.value = reverbMix;
    dry.gain.value = 1 - reverbMix;
    ampGain.connect(send);
    send.connect(reverbSend);
    nodes.push(send);
  }

  const stopTime = time + buffer.duration / rate;
  source.start(time);
  source.stop(stopTime);
  return { voice: { ampGain, sources: [source], lfos: [], lfoGains: [], nodes }, stopTime };
}

// How loud one hit of this drum is (gated RMS dB, closed hits), for
// balancing the kit.
export function drumLevelDb(audioContext, spec) {
  const buffer = hitsFor(audioContext, spec, false).buffers[0];
  let peak = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) buffer.getChannelData(c).forEach((value) => (peak = Math.max(peak, Math.abs(value))));
  if (peak < 1e-5) return null;
  let sum = 0;
  let count = 0;
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    buffer.getChannelData(c).forEach((value) => {
      if (Math.abs(value) >= peak * 0.01) {
        sum += value * value;
        count++;
      }
    });
  }
  return 10 * Math.log10(sum / count);
}
