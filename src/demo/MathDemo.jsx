import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowLeft, ChevronRight, Hammer, Play, Square, Volume2 } from "lucide-react";
import {
  ampEnvelope,
  biquadMagnitude,
  cutoffAt,
  demoPatch,
  driveAmountFactor,
  filterEnvelope,
  getWave,
  inputGain,
  keytrackCents,
  lfoValue,
  oscillatorFrequency,
  renderStages,
  sampleRate,
  spectrumDb,
  stageIds,
  timelineEnd,
  velocityGain,
  windowSize,
} from "./signal.js";

const notes = [
  ["C2", 65.41],
  ["C3", 130.81],
  ["C4", 261.63],
  ["C5", 523.25],
  ["C6", 1046.5],
];

const stageInfo = {
  osc: { label: "1 · Oscillators", note: "Three waves added together. The two saws are 16 cents apart, so they drift in and out of phase: that slow beating is what makes the sound wide." },
  env: { label: "2 · Envelope", note: "The whole mix is scaled by the amp envelope, the velocity route and the input gain. Same shape, different size." },
  filter: { label: "3 · Filter", note: "A resonant lowpass. Harmonics above the cutoff are cut by 12 dB per octave, and the ones near it are boosted by the resonance." },
  drive: { label: "4 · Drive", note: "Each sample goes through tanh: small values pass almost unchanged, large ones are rounded off. That rounding adds new odd harmonics." },
  tone: { label: "5 · Tone", note: "A gentle lowpass after the drive that softens the fizz the drive added." },
};

const fmt = (value, digits = 2) => Number(value).toFixed(digits);

function Formula({ id, stage, title, expr, value, children, selected, onSelect, defaultOpen = false }) {
  const [open, setOpen] = useState(defaultOpen);
  const hasChildren = Boolean(children);
  return (
    <div className={`fx-node ${stage && selected === stage ? "is-selected" : ""}`} data-id={id}>
      <div className="fx-row">
        <button type="button" className={`fx-toggle ${open ? "open" : ""}`} onClick={() => setOpen((v) => !v)} disabled={!hasChildren} aria-label={open ? "Collapse" : "Expand"}>
          {hasChildren && <ChevronRight size={13} />}
        </button>
        <button type="button" className="fx-main" onClick={() => stage && onSelect(stage)}>
          <span className="fx-title">{title}</span>
          <span className="fx-expr">{expr}</span>
          {value !== undefined && <span className="fx-value">{value}</span>}
        </button>
      </div>
      {open && hasChildren && <div className="fx-children">{children}</div>}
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

function tracePoints(values, width, height, scale, upTo = 1) {
  const count = Math.max(2, Math.floor(values.length * upTo));
  return Array.from({ length: count }, (_, i) => ({ x: (i / (values.length - 1)) * width, y: height / 2 - (values[i] / scale) * (height / 2 - 6) }));
}

function spectrumPoints(values, width, toY, upTo = 1) {
  const binHz = sampleRate / windowSize;
  const points = [];
  for (let k = 1; k < values.length; k++) {
    const hz = k * binHz;
    if (hz >= minHz && hz <= maxHz) points.push({ x: hzToX(hz, width), y: toY(values[k]) });
  }
  return points.slice(0, Math.max(2, Math.floor(points.length * upTo)));
}

// The curve extruded back into the screen: one quad per segment, brighter
// where the segment rises (facing the light).
function drawRibbon(ctx, points, rgb, dx = 12, dy = -9) {
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const lit = (1 - (b.y - a.y) / length) / 2;
    ctx.fillStyle = `rgba(${rgb},${0.05 + lit * 0.3})`;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(b.x + dx, b.y + dy);
    ctx.lineTo(a.x + dx, a.y + dy);
    ctx.fill();
  }
  ctx.strokeStyle = `rgba(${rgb},0.35)`;
  ctx.lineWidth = 1;
  ctx.beginPath();
  points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x + dx, p.y + dy) : ctx.lineTo(p.x + dx, p.y + dy)));
  ctx.stroke();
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
  const [noteIndex, setNoteIndex] = useState(2);
  const [velocity, setVelocity] = useState(1);
  const [time, setTime] = useState(0.35);
  const [cutoff, setCutoff] = useState(demoPatch.filter.cutoff);
  const [drive, setDrive] = useState(demoPatch.drive);
  const [stage, setStage] = useState("filter");
  const [build, setBuild] = useState(null); // { index, progress } while the build animation runs
  const [timelapse, setTimelapse] = useState(false);
  const audioRef = useRef(null);

  const patch = useMemo(() => ({ ...demoPatch, filter: { ...demoPatch.filter, cutoff }, drive }), [cutoff, drive]);
  const [noteName, f0] = notes[noteIndex];
  const render = useMemo(() => renderStages(patch, { f0, t: time, velocity }), [patch, f0, time, velocity]);

  const shownStage = build ? stageIds[build.index] : stage;
  const previousStage = build && build.index > 0 ? stageIds[build.index - 1] : null;
  const signal = render.stages[shownStage];
  const spectrum = useMemo(() => spectrumDb(signal), [signal]);
  const previousSpectrum = useMemo(() => (previousStage ? spectrumDb(render.stages[previousStage]) : null), [render, previousStage]);

  const a = ampEnvelope(time, patch);
  const e1 = filterEnvelope(time, patch);
  const lfo = lfoValue(time, patch);
  const kc = keytrackCents(f0);
  const c = cutoffAt(time, patch, f0);
  const gain = inputGain(patch, f0);
  const vel = velocityGain(velocity, patch);
  const amount = driveAmountFactor(drive);

  // --- Animations ------------------------------------------------------------
  useEffect(() => {
    if (!build) return undefined;
    const frame = requestAnimationFrame(() => {
      const progress = build.progress + 0.012;
      if (progress < 1) setBuild({ ...build, progress });
      else if (build.index < stageIds.length - 1) setBuild({ index: build.index + 1, progress: 0 });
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
      // Half speed, so the envelope and filter sweep are easy to follow.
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

  // Plays the selected stage as a held tone frozen at the current time.
  function hearStage() {
    const context = audioRef.current || new AudioContext();
    audioRef.current = context;
    const long = renderStages(patch, { f0, t: time, velocity, length: 4096 + sampleRate });
    const data = long.stages[stage];
    let peak = 0;
    data.forEach((value) => (peak = Math.max(peak, Math.abs(value))));
    const buffer = context.createBuffer(1, data.length, sampleRate);
    const channel = buffer.getChannelData(0);
    const fade = 2000;
    for (let i = 0; i < data.length; i++) {
      const edge = Math.min(1, i / fade, (data.length - 1 - i) / fade);
      channel[i] = (data[i] / Math.max(peak, 1e-6)) * 0.3 * edge;
    }
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    source.start();
  }

  // --- Drawing ---------------------------------------------------------------
  const cycles = 2;
  const periodSamples = Math.round((sampleRate / f0) * cycles);
  const waveRef = useCanvas(
    (ctx, width, height) => {
      drawGrid(ctx, width, height);
      const view = signal.subarray(0, Math.min(windowSize, periodSamples));
      const previous = previousStage ? render.stages[previousStage].subarray(0, view.length) : null;
      let scale = 0;
      [view, previous].forEach((values) => values?.forEach((value) => (scale = Math.max(scale, Math.abs(value)))));
      scale = Math.max(scale, 1e-4);
      if (previous) {
        ctx.strokeStyle = "rgba(255,255,255,0.22)";
        ctx.lineWidth = 1.5;
        tracePath(ctx, previous, width, height, scale);
      }
      drawRibbon(ctx, tracePoints(view, width, height, scale, build ? build.progress : 1), "105,230,255");
      ctx.strokeStyle = "#69e6ff";
      ctx.lineWidth = 2;
      ctx.shadowColor = "rgba(105,230,255,0.6)";
      ctx.shadowBlur = 8;
      tracePath(ctx, view, width, height, scale, build ? build.progress : 1);
      ctx.shadowBlur = 0;
      ctx.fillStyle = "rgba(255,255,255,0.45)";
      ctx.font = "11px Inter, sans-serif";
      ctx.fillText(`peak ${fmt(scale, 3)}`, 8, 14);
    },
    [signal, previousStage, build, periodSamples]
  );

  const spectrumRef = useCanvas(
    (ctx, width, height) => {
      drawGrid(ctx, width, height);
      const binHz = sampleRate / windowSize;
      const floor = -90;
      const toY = (db) => height - ((Math.max(floor, db) - floor) / -floor) * (height - 4);
      // Harmonic positions of the played note.
      ctx.strokeStyle = "rgba(255,255,255,0.05)";
      for (let n = 1; n * f0 < maxHz; n++) {
        const x = hzToX(n * f0, width);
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
      drawRibbon(ctx, spectrumPoints(spectrum, width, toY, build ? build.progress : 1), "255,95,210");
      ctx.lineWidth = 1.6;
      plot(spectrum, "#ff5fd2", build ? build.progress : 1);
      // Filter response overlay on the filter and tone stages.
      if (shownStage === "filter" || shownStage === "tone") {
        const fc = shownStage === "filter" ? c : patch.tone.cutoff;
        const q = shownStage === "filter" ? patch.filter.resonance : patch.tone.resonance;
        ctx.strokeStyle = "rgba(124,255,107,0.8)";
        ctx.setLineDash([4, 4]);
        ctx.beginPath();
        for (let x = 0; x <= width; x += 2) {
          const hz = minHz * (maxHz / minHz) ** (x / width);
          const db = 20 * Math.log10(biquadMagnitude("lowpass", fc, q, hz));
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
    [spectrum, previousSpectrum, build, shownStage, c, f0]
  );

  const timelineRef = useCanvas(
    (ctx, width, height) => {
      const xOf = (t) => (t / timelineEnd) * width;
      ctx.strokeStyle = "rgba(255,255,255,0.12)";
      ctx.setLineDash([3, 4]);
      ctx.beginPath();
      ctx.moveTo(xOf(patch.noteOff), 0);
      ctx.lineTo(xOf(patch.noteOff), height);
      ctx.stroke();
      ctx.setLineDash([]);
      const maxCutoff = 8000;
      const series = [
        ["#69e6ff", (t) => ampEnvelope(t, patch)],
        ["#7cff6b", (t) => Math.min(1, cutoffAt(t, patch, f0) / maxCutoff)],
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
      ctx.strokeStyle = "#ff5fd2";
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(xOf(time), 0);
      ctx.lineTo(xOf(time), height);
      ctx.stroke();
      ctx.fillStyle = "rgba(255,255,255,0.45)";
      ctx.font = "11px Inter, sans-serif";
      ctx.fillText("note off", xOf(patch.noteOff) + 4, 12);
    },
    [patch, f0, time]
  );

  const oscillatorNodes = patch.oscillators.map((osc) => {
    const frequency = oscillatorFrequency(f0, osc);
    const scale = getWave(osc.type).scale;
    return (
      <Formula
        key={osc.id}
        id={`osc${osc.id}`}
        title={`osc${osc.id}(τ)`}
        expr={`${osc.gain} · ${osc.type}(2π · ${fmt(frequency)} Hz · τ)`}
        selected={stage}
        onSelect={setStage}
      >
        <Formula id={`freq${osc.id}`} title="frequency" expr={`${fmt(f0)} · 2^${osc.octave} · 2^(${osc.detune}/1200)`} value={`${fmt(frequency)} Hz`} />
        {osc.type === "saw" && <Formula id={`wave${osc.id}`} title="saw(θ)" expr="−(2/π) · Σₙ₌₁⁶⁴ sin(nθ) / n" value={`× ${fmt(scale, 3)} to peak 1`} />}
        {osc.type === "square" && <Formula id={`wave${osc.id}`} title="square(θ)" expr="(4/π) · Σ odd n ≤ 63 · sin(nθ) / n" value={`× ${fmt(scale, 3)} to peak 1`} />}
      </Formula>
    );
  });

  return (
    <main className="math-demo">
      <header className="md-header">
        <a className="patch-button" href="./">
          <ArrowLeft size={14} />
          Synth
        </a>
        <div>
          <h1>Inside this sound</h1>
          <p>Demo · Synthpop Lead · every stage computed with the engine’s own formulas</p>
        </div>
      </header>

      <section className="md-controls">
        <label>
          Note
          <select value={noteIndex} onChange={(e) => setNoteIndex(Number(e.target.value))}>
            {notes.map(([name], index) => (
              <option key={name} value={index}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Velocity <b>{fmt(velocity)}</b>
          <input type="range" min={0} max={1} step={0.01} value={velocity} onChange={(e) => setVelocity(Number(e.target.value))} />
        </label>
        <label>
          Cutoff <b>{Math.round(cutoff)} Hz</b>
          <input type="range" min={200} max={9000} step={10} value={cutoff} onChange={(e) => setCutoff(Number(e.target.value))} />
        </label>
        <label>
          Drive <b>{fmt(drive)}</b>
          <input type="range" min={0} max={1} step={0.01} value={drive} onChange={(e) => setDrive(Number(e.target.value))} />
        </label>
      </section>

      <div className="md-body">
        <section className="md-tree" aria-label="Formula">
          <div className="fx-top">
            out(t) = <span className={shownStage === "tone" ? "hot" : ""}>Tone</span>(<span className={shownStage === "drive" ? "hot" : ""}>Drive</span>(
            <span className={shownStage === "filter" ? "hot" : ""}>Filter</span>
            <sub>c(t)</sub>(<span className={shownStage === "env" ? "hot" : ""}>Env(t)</span> · <span className={shownStage === "osc" ? "hot" : ""}>Σ osc</span>)))
          </div>

          <Formula id="osc" stage="osc" title="Σ osc(τ)" expr="osc1 + osc2 + osc3" selected={shownStage} onSelect={setStage} defaultOpen>
            {oscillatorNodes}
          </Formula>

          <Formula id="env" stage="env" title="Env(t)" expr="a(t) · vel · G" value={fmt(a * vel * gain, 3)} selected={shownStage} onSelect={setStage}>
            <Formula
              id="a"
              title="a(t)"
              expr={`ADSR: A ${patch.amp.attack}s ↗ 1, D ${patch.amp.decay}s ↘ ${patch.amp.sustain}, R ${patch.amp.release}s after note off`}
              value={fmt(a, 3)}
            />
            <Formula id="vel" title="vel" expr={`1 − 0.6 + 0.6 · velocity  (route: Velocity → Volume ${patch.velocityAmount}%)`} value={fmt(vel, 3)} />
            <Formula id="g" title="G" expr="input gain: brings the filtered level to ≈ 0.45 for the drive" value={fmt(gain, 3)} />
          </Formula>

          <Formula id="filter" stage="filter" title="Filter" expr="|H(f)| = 1 / √((1 − x²)² + (x / Q)²),  x = f / c(t)" selected={shownStage} onSelect={setStage} defaultOpen>
            <Formula id="c" title="c(t)" expr={`(${Math.round(cutoff)} + ${patch.env1.amount} · e₁(t) + ${patch.lfo1.amount} · lfo₁(t)) · 2^(k/1200)`} value={`${Math.round(c)} Hz`}>
              <Formula id="e1" title="e₁(t)" expr={`Env 1 ADSR: A ${patch.env1.attack}s, D ${patch.env1.decay}s, S ${patch.env1.sustain}, R ${patch.env1.release}s`} value={fmt(e1, 3)} />
              <Formula id="lfo" title="lfo₁(t)" expr={`sin(2π · ${patch.lfo1.rate} Hz · t)`} value={fmt(lfo, 3)} />
              <Formula id="k" title="k" expr={`key tracking: 600 · log₂(${fmt(f0)} / 261.63)`} value={`${fmt(kc, 0)} ¢`} />
            </Formula>
            <Formula id="q" title="Q" expr={`10^(${patch.filter.resonance} / 20)`} value={fmt(10 ** (patch.filter.resonance / 20), 3)} />
          </Formula>

          <Formula id="drive" stage="drive" title="Drive" expr={`y = tanh(${fmt(amount)} · x) / tanh(${fmt(amount)})`} selected={shownStage} onSelect={setStage}>
            <Formula id="amount" title="amount" expr={`1 + 64 · drive = 1 + 64 · ${fmt(drive)}`} value={fmt(amount)} />
            <Formula id="dc" title="then" expr="12 Hz highpass removes any DC offset" />
          </Formula>

          <Formula id="tone" stage="tone" title="Tone" expr={`lowpass at ${patch.tone.cutoff} Hz, Q = 10^(${patch.tone.resonance}/20)`} selected={shownStage} onSelect={setStage} />

          <p className="fx-after">Then (shared by all notes, not graphed): chorus → delay → reverb → master.</p>
        </section>

        <section className="md-view">
          <div className="md-stage-head">
            <h2>{stageInfo[shownStage].label}</h2>
            <div className="md-actions">
              <button type="button" className="patch-button" onClick={() => setBuild({ index: 0, progress: 0 })} disabled={Boolean(build)}>
                <Hammer size={14} />
                Build it
              </button>
              <button type="button" className="patch-button" onClick={startTimelapse}>
                {timelapse ? <Square size={13} /> : <Play size={13} />}
                Time-lapse
              </button>
              <button type="button" className="patch-button" onClick={hearStage}>
                <Volume2 size={14} />
                Hear stage
              </button>
            </div>
          </div>
          <p className="md-note">{stageInfo[shownStage].note}</p>

          <div className="md-plot">
            <span className="md-plot-label">Waveform · {cycles} cycles of {noteName}</span>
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
