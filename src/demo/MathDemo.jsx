import { useEffect, useMemo, useRef, useState } from "react";
import katex from "katex";
import "katex/dist/katex.min.css";
import { ArrowLeft, ChevronRight, Hammer, Play, Square, Volume2 } from "lucide-react";
import { renderStageTaps, stageTapIds } from "../audio/render.js";
import { createEnvelope, createLfo } from "../lib/modulation.js";
import { createDefaultModal } from "../lib/modal.js";
import { ampAt, buildFormulaTree, cutoffAt, lowestPeriod, noteOffTime, timelineEnd } from "./patchMath.js";
import { biquadMagnitude, sampleRate, spectrumDb, windowSize } from "./signal.js";

// Explains the sound currently open in the synth (shared through
// localStorage by App.jsx), or the default patch when there is none.
const storageKey = "ff-current-sound";

const oscillatorDefaults = { added: true, pan: 0, unison: 1, unisonSpread: 20, mod: "none", modAmount: 2, modRatio: 1, morph: 0, morphType: "square", phase: 0 };
const defaultSound = {
  version: 3,
  oscillators: [
    { id: 1, enabled: true, type: "saw", octave: 0, detune: -8, gain: 0.26, ...oscillatorDefaults },
    { id: 2, enabled: true, type: "saw", octave: 0, detune: 8, gain: 0.26, ...oscillatorDefaults },
    { id: 3, enabled: true, type: "square", octave: -1, detune: 0, gain: 0.14, ...oscillatorDefaults },
  ],
  attack: 0.015,
  decay: 0.16,
  sustain: 0.62,
  release: 0.42,
  filterEnabled: true,
  filterType: "lowpass",
  filterCutoff: 3400,
  filterResonance: 2.2,
  filterDrive: 0,
  filterVowel: 0,
  filter2Enabled: false,
  filter2Type: "highpass",
  filter2Cutoff: 180,
  filter2Resonance: 0.7,
  filter2Routing: "serial",
  modal: createDefaultModal(),
  modulation: {
    modulators: [createLfo("lfo1", { rate: 0.85 }), createEnvelope("env1", { attack: 0.005, decay: 0.25, sustain: 0.4, release: 0.3 })],
    routes: [
      { source: "env1", target: "filterHz", amount: 2800 },
      { source: "lfo1", target: "filterHz", amount: 350 },
      { source: "velocity", target: "amp", amount: 60 },
    ],
  },
  noiseEnabled: true,
  noiseLevel: 0.025,
  noiseFilterType: "bandpass",
  noiseColor: 2550,
  noiseResonance: 0.8,
  noiseSnap: "off",
  driveEnabled: true,
  drive: 0.08,
  distortionType: "softClip",
  toneCutoff: 7200,
  toneResonance: 0.8,
  bitcrushEnabled: false,
  bitcrushBits: 12,
  bitcrushAmount: 0,
  ringModEnabled: false,
  ringModRatio: 1,
  ringModMix: 0,
  chorusEnabled: true,
  chorusMix: 0.18,
  chorusRate: 0.65,
  chorusDepthMs: 4,
  delayEnabled: true,
  delayMix: 0.14,
  delayTime: 0.22,
  delayFeedback: 0.18,
  reverbEnabled: true,
  reverbMix: 0.08,
  reverbDecay: 1.6,
  tempo: 112,
  tempoEpoch: 0,
};

function readShared() {
  try {
    const shared = JSON.parse(localStorage.getItem(storageKey) || "null");
    if (shared?.sound?.oscillators) return { name: shared.name || "Current sound", sound: shared.sound, live: true };
  } catch {
    // Unreadable or blocked storage: fall back to the default patch.
  }
  return { name: "Synthpop Lead (default)", sound: defaultSound, live: false };
}

const notes = [
  ["C2", 65.41],
  ["C3", 130.81],
  ["C4", 261.63],
  ["C5", 523.25],
  ["C6", 1046.5],
];

const stageInfo = {
  source: { label: "1 · Sources", note: "Every oscillator, the noise and the object added together, before anything shapes them." },
  envelope: { label: "2 · Envelope", note: "The mix scaled by the amp envelope, any routes to Volume, and the input gain that sets the level the drive sees." },
  filter: { label: "3 · Filter", note: "Filter 1 (and Filter 2 if on). Harmonics are cut or boosted by the filter's response at each frequency." },
  drive: { label: "4 · Drive", note: "Each sample goes through the drive curve: small values pass, big ones are bent, which adds new harmonics." },
  tone: { label: "5 · Crush · ring · tone", note: "The rest of the note's own chain: bitcrush, ring mod and the tone lowpass, if they're on." },
};

const fmt = (value, digits = 2) => Number(value).toFixed(digits);

function TeX({ tex, className = "" }) {
  const html = useMemo(() => katex.renderToString(tex, { throwOnError: false, output: "html" }), [tex]);
  return <span className={`tex ${className}`} dangerouslySetInnerHTML={{ __html: html }} />;
}

function Formula({ node, selected, onSelect, depth = 0 }) {
  const [open, setOpen] = useState(depth === 0 && (node.stage === "source" || node.stage === "filter"));
  const hasChildren = Boolean(node.children?.length);
  return (
    <div className={`fx-node ${node.stage && selected === node.stage ? "is-selected" : ""}`}>
      <div className="fx-row">
        <button type="button" className={`fx-toggle ${open ? "open" : ""}`} onClick={() => setOpen((v) => !v)} disabled={!hasChildren} aria-label={open ? "Collapse" : "Expand"}>
          {hasChildren && <ChevronRight size={13} />}
        </button>
        <button type="button" className="fx-main" onClick={() => node.stage && onSelect(node.stage)}>
          <span className="fx-title">{node.title}</span>
          {node.note && <span className="fx-note">{node.note}</span>}
          {node.value !== undefined && <span className="fx-value">{node.value}</span>}
          <TeX tex={node.tex} className="fx-tex" />
        </button>
      </div>
      {open && hasChildren && (
        <div className="fx-children">
          {node.children.map((child) => (
            <Formula key={child.id} node={child} selected={selected} onSelect={onSelect} depth={depth + 1} />
          ))}
        </div>
      )}
    </div>
  );
}

function useCanvas(draw, deps) {
  const ref = useRef(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ratio = window.devicePixelRatio || 1;
    const { width, height } = canvas.getBoundingClientRect();
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext("2d");
    ctx.scale(ratio, ratio);
    ctx.clearRect(0, 0, width, height);
    draw(ctx, width, height);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return ref;
}

function drawGrid(ctx, width, height) {
  ctx.strokeStyle = "rgba(255,255,255,0.06)";
  ctx.lineWidth = 1;
  for (let i = 1; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(0, (height * i) / 4);
    ctx.lineTo(width, (height * i) / 4);
    ctx.stroke();
  }
}

function tracePath(ctx, values, width, height, scale, upTo = 1) {
  const count = Math.max(2, Math.floor(values.length * upTo));
  ctx.beginPath();
  for (let i = 0; i < count; i++) {
    const x = (i / (values.length - 1)) * width;
    const y = height / 2 - (values[i] / scale) * (height / 2 - 6);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
}

const minHz = 30;
const maxHz = 16000;
const hzToX = (hz, width) => (Math.log(hz / minHz) / Math.log(maxHz / minHz)) * width;

export default function MathDemo() {
  const [shared, setShared] = useState(readShared);
  const [noteIndex, setNoteIndex] = useState(2);
  const [velocity, setVelocity] = useState(1);
  const [time, setTime] = useState(0.35);
  const [stage, setStage] = useState("filter");
  const [build, setBuild] = useState(null); // { index, progress } while the build animation runs
  const [timelapse, setTimelapse] = useState(false);
  const [taps, setTaps] = useState(null);
  const audioRef = useRef(null);

  const { sound, name, live } = shared;
  const [noteName, f0] = notes[noteIndex];
  const context = useMemo(() => ({ baseFrequency: f0, velocity }), [f0, velocity]);

  // Follow edits made in the synth's tab.
  useEffect(() => {
    const onStorage = (event) => {
      if (event.key === storageKey) setShared(readShared());
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  // Record the whole note once, every stage at a time, through the engine.
  useEffect(() => {
    let cancelled = false;
    renderStageTaps(sound, { baseFrequency: f0, durationSeconds: timelineEnd + 0.1, noteOff: noteOffTime, velocity }).then((result) => {
      if (!cancelled) setTaps(result);
    });
    return () => {
      cancelled = true;
    };
  }, [sound, f0, velocity]);

  // The window shown at `time`, starting on a whole period of the lowest
  // oscillator so the wave holds still from frame to frame.
  const period = lowestPeriod(sound, f0);
  const windowStart = Math.round((Math.floor(time / period) * period) * sampleRate);
  const shownStage = build ? stageTapIds[build.index] : stage;
  const previousStage = build && build.index > 0 ? stageTapIds[build.index - 1] : null;
  const slice = (id) => (taps ? taps[id].subarray(windowStart, windowStart + windowSize) : new Float32Array(windowSize));
  const signal = slice(shownStage);
  const previousSignal = previousStage ? slice(previousStage) : null;
  const spectrum = useMemo(() => spectrumDb(signal), [signal]);
  const previousSpectrum = useMemo(() => (previousSignal ? spectrumDb(previousSignal) : null), [previousSignal]);
  const tree = useMemo(() => buildFormulaTree(sound, context, time), [sound, context, time]);
  const c = cutoffAt(time, sound, context);

  // --- Animations ------------------------------------------------------------
  useEffect(() => {
    if (!build) return undefined;
    const frame = requestAnimationFrame(() => {
      const progress = build.progress + 0.012;
      if (progress < 1) setBuild({ ...build, progress });
      else if (build.index < stageTapIds.length - 1) setBuild({ index: build.index + 1, progress: 0 });
      else {
        setBuild(null);
        setStage("tone");
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [build]);

  useEffect(() => {
    if (!timelapse) return undefined;
    let last = performance.now();
    let frame;
    const tick = (now) => {
      // Half speed, so the envelope and filter sweeps are easy to follow.
      const dt = ((now - last) / 1000) * 0.5;
      last = now;
      let stopped = false;
      setTime((current) => {
        const next = current + dt;
        if (next >= timelineEnd) {
          stopped = true;
          return timelineEnd;
        }
        return next;
      });
      if (stopped) setTimelapse(false);
      else frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [timelapse]);

  function startTimelapse() {
    if (timelapse) {
      setTimelapse(false);
      return;
    }
    setTime(0);
    setTimelapse(true);
  }

  // Plays the selected stage: the whole recorded note at that point in the chain.
  function hearStage() {
    if (!taps) return;
    const audioContext = audioRef.current || new AudioContext();
    audioRef.current = audioContext;
    const data = taps[stage];
    let peak = 0;
    data.forEach((value) => (peak = Math.max(peak, Math.abs(value))));
    const buffer = audioContext.createBuffer(1, data.length, sampleRate);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) channel[i] = (data[i] / Math.max(peak, 1e-6)) * 0.35;
    const source = audioContext.createBufferSource();
    source.buffer = buffer;
    source.connect(audioContext.destination);
    source.start();
  }

  // --- Drawing ---------------------------------------------------------------
  const cycles = 2;
  const periodSamples = Math.round((sampleRate / f0) * cycles);
  const waveRef = useCanvas(
    (ctx, width, height) => {
      drawGrid(ctx, width, height);
      const view = signal.subarray(0, Math.min(windowSize, periodSamples));
      const previous = previousSignal ? previousSignal.subarray(0, view.length) : null;
      let scale = 0;
      [view, previous].forEach((values) => values?.forEach((value) => (scale = Math.max(scale, Math.abs(value)))));
      scale = Math.max(scale, 1e-4);
      if (previous) {
        ctx.strokeStyle = "rgba(255,255,255,0.22)";
        ctx.lineWidth = 1.5;
        tracePath(ctx, previous, width, height, scale);
      }
      ctx.strokeStyle = "#8fdc8a";
      ctx.lineWidth = 2;
      ctx.shadowColor = "rgba(143,220,138,0.6)";
      ctx.shadowBlur = 8;
      tracePath(ctx, view, width, height, scale, build ? build.progress : 1);
      ctx.shadowBlur = 0;
      ctx.fillStyle = "rgba(255,255,255,0.45)";
      ctx.font = "11px Inter, sans-serif";
      ctx.fillText(taps ? `peak ${fmt(scale, 3)}` : "rendering…", 8, 14);
    },
    [signal, previousSignal, build, periodSamples, taps]
  );

  const spectrumRef = useCanvas(
    (ctx, width, height) => {
      drawGrid(ctx, width, height);
      const binHz = sampleRate / windowSize;
      const floor = -90;
      const toY = (db) => height - ((Math.max(floor, db) - floor) / -floor) * (height - 4);
      ctx.strokeStyle = "rgba(255,255,255,0.05)";
      for (let k = 1; k * f0 < maxHz; k++) {
        const x = hzToX(k * f0, width);
        ctx.beginPath();
        ctx.moveTo(x, 0);
        ctx.lineTo(x, height);
        ctx.stroke();
      }
      const plot = (values, style, mix = 1) => {
        ctx.strokeStyle = style;
        ctx.beginPath();
        let started = false;
        for (let k = 1; k < values.length; k++) {
          const hz = k * binHz;
          if (hz < minHz || hz > maxHz) continue;
          const x = hzToX(hz, width);
          const y = toY(values[k] * mix + (mix < 1 && previousSpectrum ? previousSpectrum[k] * (1 - mix) : 0));
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else ctx.lineTo(x, y);
        }
        ctx.stroke();
      };
      if (previousSpectrum) {
        ctx.lineWidth = 1;
        plot(previousSpectrum, "rgba(255,255,255,0.18)");
      }
      ctx.lineWidth = 1.6;
      plot(spectrum, "#f0b65a", build ? build.progress : 1);
      // The filter's response, where it has a simple cutoff.
      const curve =
        shownStage === "filter" && sound.filterEnabled !== false && ["lowpass", "highpass", "bandpass"].includes(sound.filterType)
          ? [sound.filterType, c, sound.filterResonance]
          : shownStage === "tone" && sound.driveEnabled !== false && sound.toneCutoff < 15500
            ? ["lowpass", sound.toneCutoff, sound.toneResonance]
            : null;
      if (curve) {
        ctx.strokeStyle = "rgba(207,232,111,0.8)";
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        for (let x = 0; x <= width; x += 2) {
          const hz = minHz * (maxHz / minHz) ** (x / width);
          const db = 20 * Math.log10(Math.max(1e-6, biquadMagnitude(curve[0], curve[1], curve[2], hz)));
          const y = height * 0.25 - (db / 60) * height;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
        ctx.setLineDash([]);
      }
      ctx.fillStyle = "rgba(255,255,255,0.45)";
      ctx.font = "11px Inter, sans-serif";
      [100, 1000, 10000].forEach((hz) => ctx.fillText(hz >= 1000 ? `${hz / 1000}k` : `${hz}`, hzToX(hz, width) + 3, height - 4));
    },
    [spectrum, previousSpectrum, build, shownStage, c, f0, sound]
  );

  const timelineRef = useCanvas(
    (ctx, width, height) => {
      const xOf = (t) => (t / timelineEnd) * width;
      ctx.strokeStyle = "rgba(255,255,255,0.12)";
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(xOf(noteOffTime), 0);
      ctx.lineTo(xOf(noteOffTime), height);
      ctx.stroke();
      ctx.setLineDash([]);
      const series = [
        ["#8fdc8a", (t) => ampAt(t, sound)],
        ["#cfe86f", (t) => Math.min(1, cutoffAt(t, sound, context) / 10000)],
      ];
      series.forEach(([color, fn]) => {
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        for (let x = 0; x <= width; x += 2) {
          const y = height - 4 - fn((x / width) * timelineEnd) * (height - 10);
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      });
      ctx.strokeStyle = "#f0b65a";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(xOf(time), 0);
      ctx.lineTo(xOf(time), height);
      ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255,0.45)";
      ctx.font = "11px Inter, sans-serif";
      ctx.fillText("note off", xOf(noteOffTime) + 4, 12);
    },
    [sound, context, time]
  );

  return (
    <main className="math-demo">
      <header className="md-header">
        <a className="patch-button" href="./">
          <ArrowLeft size={14} />
          Synth
        </a>
        <div>
          <h1>Inside this sound</h1>
          <p>
            {name} · {live ? "follows your edits in the synth" : "open Math from the synth to see your own sound"} · graphs recorded from the engine
          </p>
        </div>
      </header>

      <section className="md-controls">
        <label>
          Note
          <select value={noteIndex} onChange={(e) => setNoteIndex(Number(e.target.value))}>
            {notes.map(([label], index) => (
              <option key={label} value={index}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Velocity <b>{fmt(velocity)}</b>
          <input type="range" min={0} max={1} step={0.01} value={velocity} onChange={(e) => setVelocity(Number(e.target.value))} />
        </label>
      </section>

      <div className="md-body">
        <section className="md-tree" aria-label="Formula">
          <div className="fx-top">
            <TeX tex={tree.top} />
          </div>
          {tree.nodes.map((node) => (
            <Formula key={node.id} node={node} selected={shownStage} onSelect={setStage} />
          ))}
          <p className="fx-after">
            Then, shared by all notes (not graphed): {tree.shared.length ? tree.shared.join(" → ") : "no chorus, delay or reverb"} → master.
            {tree.modulators.length > 0 && ` Modulators: ${tree.modulators.join(", ")} (LFOs shown starting at phase 0).`}
          </p>
        </section>

        <section className="md-view">
          <div className="md-stage-head">
            <h2>{stageInfo[shownStage].label}</h2>
            <div className="md-actions">
              <button type="button" className="patch-button" onClick={() => setBuild({ index: 0, progress: 0 })} disabled={Boolean(build) || !taps}>
                <Hammer size={14} />
                Build it
              </button>
              <button type="button" className="patch-button" onClick={startTimelapse} disabled={!taps}>
                {timelapse ? <Square size={13} /> : <Play size={13} />}
                Time-lapse
              </button>
              <button type="button" className="patch-button" onClick={hearStage} disabled={!taps}>
                <Volume2 size={14} />
                Hear stage
              </button>
            </div>
          </div>
          <p className="md-note">{stageInfo[shownStage].note}</p>

          <div className="md-plot">
            <span className="md-plot-label">
              Waveform · {cycles} cycles of {noteName}
            </span>
            <canvas ref={waveRef} className="md-canvas" />
          </div>
          <div className="md-plot">
            <span className="md-plot-label">Spectrum · dB by frequency{shownStage === "filter" || shownStage === "tone" ? " · dashed: filter curve" : ""}</span>
            <canvas ref={spectrumRef} className="md-canvas" />
          </div>
          <div className="md-plot">
            <span className="md-plot-label">
              t = {fmt(time)} s · <i className="dot cyan" /> a(t) <i className="dot green" /> c(t)
            </span>
            <canvas ref={timelineRef} className="md-canvas short" />
            <input
              className="md-time"
              type="range"
              min={0}
              max={timelineEnd}
              step={0.005}
              value={time}
              onChange={(e) => {
                setTimelapse(false);
                setTime(Number(e.target.value));
              }}
              aria-label="Time in the note"
            />
          </div>
        </section>
      </div>
    </main>
  );
}
