import { useEffect, useMemo, useRef, useState } from "react";
import { resonanceToNative } from "../lib/resonance.js";
import katex from "katex";
import "katex/dist/katex.min.css";
import { ChevronRight, Play, Square, X } from "lucide-react";
import { renderStageTaps } from "../audio/render.js";
import { ampAt, buildFormulaTree, cutoffAt, lowestPeriod, noteOffTime, timelineEnd } from "../lib/patchMath.js";
import { biquadMagnitude, sampleRate, spectrumDb, windowSize } from "../lib/spectrum.js";
import "./MathPanel.css";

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

// TeX whose top-level \text{...} runs become plain text, so a long
// definition wraps like a sentence; the math between them stays TeX.
function splitText(tex) {
  const parts = [];
  let math = "";
  let i = 0;
  let depth = 0;
  while (i < tex.length) {
    if (depth === 0 && tex.startsWith("\\text{", i)) {
      let j = i + 6;
      let inner = 1;
      while (j < tex.length && inner > 0) {
        if (tex[j] === "{") inner++;
        else if (tex[j] === "}") inner--;
        j++;
      }
      if (math.trim()) parts.push({ math });
      math = "";
      parts.push({ text: tex.slice(i + 6, j - 1).replace(/\\%/g, "%") });
      i = j;
      continue;
    }
    if (tex[i] === "{") depth++;
    else if (tex[i] === "}") depth--;
    math += tex[i];
    i++;
  }
  if (math.trim()) parts.push({ math });
  return parts;
}

function ProseTeX({ tex }) {
  return splitText(tex).map((part, index) => (part.text !== undefined ? <span key={index}>{part.text}</span> : <TeX key={index} tex={part.math} />));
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
const maxHz = 20000;
const hzToX = (hz, width) => (Math.log(hz / minHz) / Math.log(maxHz / minHz)) * width;

// The math behind the current sound, stage by stage: a formula tree built
// from the patch, and waveform and spectrum graphs recorded from the engine.
// Opened from the top bar; it takes the scope's place on the right. The note
// is the player's Key at its Oct; Time-lapse plays it through the synth
// (`playNote` / `releaseNote`) while the graphs follow along in real time.
export default function MathPanel({ sound, name, noteName, frequency: f0, ottDepth = 0, playNote, releaseNote, onClose }) {
  const [velocity, setVelocity] = useState(1);
  const [time, setTime] = useState(0.35);
  const [stage, setStage] = useState("filter");
  const [timelapse, setTimelapse] = useState(false);
  const [taps, setTaps] = useState(null);
  // The newest note functions and settings, for the time-lapse loop.
  const latest = useRef({});
  useEffect(() => {
    latest.current = { playNote, releaseNote, f0, velocity };
  });
  const context = useMemo(() => ({ baseFrequency: f0, velocity }), [f0, velocity]);

  // Record the whole note once, every stage at a time, through the engine.
  // The sound object is rebuilt on every app render, so this follows its
  // contents, and waits until edits pause (dragging a slider changes it
  // many times a second).
  const soundKey = JSON.stringify(sound);
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      renderStageTaps(JSON.parse(soundKey), { baseFrequency: f0, durationSeconds: timelineEnd + 0.1, noteOff: noteOffTime, velocity }).then((result) => {
        if (!cancelled) setTaps(result);
      });
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [soundKey, f0, velocity]);

  // The window shown at `time`, starting on a whole period of the lowest
  // oscillator so the wave holds still from frame to frame.
  const period = lowestPeriod(sound, f0);
  const windowStart = Math.round((Math.floor(time / period) * period) * sampleRate);
  const shownStage = stage;
  const signal = useMemo(
    () => (taps ? taps[shownStage].subarray(windowStart, windowStart + windowSize) : new Float32Array(windowSize)),
    [taps, shownStage, windowStart]
  );
  const spectrum = useMemo(() => spectrumDb(signal), [signal]);
  const tree = useMemo(() => buildFormulaTree(sound, context, time, { ottDepth }), [sound, context, time, ottDepth]);
  const c = cutoffAt(time, sound, context);

  // --- Time-lapse -------------------------------------------------------------
  // Real time, so the graphs stay in step with the note: it starts with the
  // time-lapse and is released at the note-off mark, like the recording.
  useEffect(() => {
    if (!timelapse) return undefined;
    const started = performance.now();
    const { playNote: play, f0: frequency, velocity: level } = latest.current;
    let handle = play?.(frequency, level) ?? null;
    const release = () => {
      if (handle) latest.current.releaseNote?.(handle);
      handle = null;
    };
    let frame;
    const tick = (now) => {
      const t = (now - started) / 1000;
      if (t >= noteOffTime) release();
      if (t >= timelineEnd) {
        setTime(timelineEnd);
        setTimelapse(false);
        return;
      }
      setTime(t);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      release();
    };
  }, [timelapse]);

  function startTimelapse() {
    if (timelapse) {
      setTimelapse(false);
      return;
    }
    setTime(0);
    setTimelapse(true);
  }

  // --- Drawing ---------------------------------------------------------------
  const cycles = 2;
  const periodSamples = Math.round((sampleRate / f0) * cycles);
  const waveRef = useCanvas(
    (ctx, width, height) => {
      drawGrid(ctx, width, height);
      const view = signal.subarray(0, Math.min(windowSize, periodSamples));
      let scale = 0;
      view.forEach((value) => (scale = Math.max(scale, Math.abs(value))));
      scale = Math.max(scale, 1e-4);
      ctx.strokeStyle = "#ba682e";
      ctx.lineWidth = 2;
      ctx.shadowColor = "rgba(186,104,46,0.6)";
      ctx.shadowBlur = 8;
      tracePath(ctx, view, width, height, scale);
      ctx.shadowBlur = 0;
      ctx.fillStyle = "rgba(255,255,255,0.45)";
      ctx.font = "11px Inter, sans-serif";
      ctx.fillText(taps ? `peak ${fmt(scale, 3)}` : "rendering…", 8, 14);
    },
    [signal, periodSamples, taps]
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
      const plot = (values, style) => {
        ctx.strokeStyle = style;
        ctx.beginPath();
        let started = false;
        for (let k = 1; k < values.length; k++) {
          const hz = k * binHz;
          if (hz < minHz || hz > maxHz) continue;
          const x = hzToX(hz, width);
          const y = toY(values[k]);
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else ctx.lineTo(x, y);
        }
        ctx.stroke();
      };
      ctx.lineWidth = 1.6;
      plot(spectrum, "#c99252");
      // The filter's response, where it has a simple cutoff.
      const curve =
        shownStage === "filter" && sound.filterEnabled !== false && ["lowpass", "highpass", "bandpass"].includes(sound.filterType)
          ? [sound.filterType, c, resonanceToNative(sound.filterType, sound.filterResonance)]
          : shownStage === "tone" && sound.driveEnabled !== false && sound.toneCutoff < 20000
            ? ["lowpass", sound.toneCutoff, resonanceToNative("lowpass", sound.toneResonance)]
            : null;
      if (curve) {
        ctx.strokeStyle = "rgba(201,146,82,0.8)";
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
    [spectrum, shownStage, c, f0, sound]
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
        ["#ba682e", (t) => ampAt(t, sound)],
        ["#c99252", (t) => Math.min(1, cutoffAt(t, sound, context) / 10000)],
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
      ctx.strokeStyle = "#c99252";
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
    <section className="math-panel" aria-label="The math behind this sound">
      <header className="md-header">
        <div>
          <h2>Inside this sound</h2>
          <p>{name} · graphs recorded from the engine, formulas from your patch</p>
        </div>
        <button type="button" className="patch-button icon-only" onClick={onClose} aria-label="Close the math panel" title="Back to the scope">
          <X size={14} />
        </button>
      </header>

      <section className="md-controls">
        <span className="md-note-readout" title="Set by Key and Oct under the keyboard">
          Note <b>{noteName}</b>
        </span>
        <label>
          Velocity <b>{fmt(velocity)}</b>
          <input type="range" min={0} max={1} step={0.01} value={velocity} onChange={(e) => setVelocity(Number(e.target.value))} />
        </label>
      </section>

      <div className="md-body">
        <section className="md-view">
          <div className="md-stage-head">
            <h2>{stageInfo[shownStage].label}</h2>
            <div className="md-actions">
              <button type="button" className="patch-button" onClick={startTimelapse} disabled={!taps} title="Play the note and watch it change over time">
                {timelapse ? <Square size={13} /> : <Play size={13} />}
                Time-lapse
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
        <section className="md-tree" aria-label="Formula">
          <div className="fx-top">
            <TeX tex={tree.top} />
          </div>
          {tree.nodes.map((node) => (
            <Formula key={node.id} node={node} selected={shownStage} onSelect={setStage} />
          ))}
          <p className="fx-after">
            Then, shared by all notes (not graphed): {tree.shared.length ? tree.shared.join(" → ") : "no chorus, delay or reverb"} → master.
            {tree.modulators.length > 0 && ` Modulators: ${tree.modulators.join("; ")} (LFOs shown starting at phase 0).`}
            {tree.panRouted && " Pan routes move the note left and right, which these one-channel graphs don't show."}
          </p>
          <details className="fx-glossary">
            <summary>What every symbol means</summary>
            <dl>
              {tree.glossary.map((entry) => (
                <div key={entry.sym}>
                  <dt>
                    <TeX tex={entry.sym} />
                  </dt>
                  <dd>
                    <ProseTeX tex={entry.def} />
                  </dd>
                </div>
              ))}
            </dl>
          </details>
        </section>
      </div>
    </section>
  );
}
