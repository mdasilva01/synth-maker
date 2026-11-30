// The Sample section's body: load a file or resample the synth, pick the
// region of the recording that becomes the wavetable on its waveform, and
// set how it is cut. The table itself is built in lib/sampleTables.js.
import { control, ranges } from "../lib/ranges.js";
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { AudioLines, FileAudio, Scissors, Wand2 } from "lucide-react";
import { SliderControl } from "./Controls.jsx";
import { ViewBoundary } from "./ViewBoundary.jsx";
import { ChoiceLabel, InfoTip } from "./Explain.jsx";
import { channelModes, cutMethods, getDetectedPitch, getSample, getSampleOverview, maxFrames, maxRegionSeconds, minFrames, minRegionSeconds } from "../lib/sampleTables.js";
import { getTablePreview } from "../lib/wavetables.js";
import { clamp } from "../lib/helpers.js";

const WavetableView = lazy(() => import("./WavetableView.jsx"));

const seconds = (value) => `${value.toFixed(value < 10 ? 2 : 1)} s`;

// The recording with the region shaded, a tick for every frame, and a line
// at Position. Drag the edges to resize, the middle to move, or anywhere
// outside to draw a new region (inside too, when it already spans it all).
function RegionView({ sample, settings, onChange, disabled }) {
  const canvasRef = useRef(null);
  const dragRef = useRef(null);
  const overview = getSampleOverview(settings.sampleId);
  const { start, end, frames, position } = settings;
  const total = sample.seconds;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !overview) return;
    const ratio = window.devicePixelRatio || 1;
    const { width, height } = canvas.getBoundingClientRect();
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext("2d");
    ctx.scale(ratio, ratio);
    const x = (t) => (t / total) * width;
    const points = overview.mins.length;

    ctx.fillStyle = "rgba(0, 0, 0, 0.25)";
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = "rgba(186,104,46, 0.14)";
    ctx.fillRect(x(start), 0, x(end) - x(start), height);
    for (let p = 0; p < points; p++) {
      const t = (p / points) * total;
      const inside = t >= start && t <= end;
      ctx.fillStyle = inside ? "#ba682e" : "rgba(232, 246, 220, 0.25)";
      const top = height / 2 - overview.maxs[p] * (height / 2 - 4);
      const bottom = height / 2 - overview.mins[p] * (height / 2 - 4);
      ctx.fillRect((p / points) * width, top, Math.max(1, width / points), Math.max(1, bottom - top));
    }
    // A tick for each frame, at the spot it is cut from.
    ctx.fillStyle = "rgba(201, 146, 82, 0.55)";
    for (let f = 0; f < frames; f++) ctx.fillRect(x(start + ((f + 0.5) / frames) * (end - start)), height - 6, 1, 6);
    // Position (where the scan is now; reversed tables run end to start).
    const along = settings.reverse ? 1 - position : position;
    ctx.fillStyle = "#c99252";
    ctx.fillRect(x(start + along * (end - start)) - 1, 0, 2, height);
    // Region edges.
    ctx.fillStyle = "#c99252";
    [start, end].forEach((t) => ctx.fillRect(x(t) - 1.5, 0, 3, height));
  }, [overview, start, end, frames, position, total, settings.reverse]);

  function timeAt(event) {
    const rect = canvasRef.current.getBoundingClientRect();
    return clamp(((event.clientX - rect.left) / rect.width) * total, 0, total);
  }

  function fit(nextStart, nextEnd) {
    let a = clamp(Math.min(nextStart, nextEnd), 0, total);
    let b = clamp(Math.max(nextStart, nextEnd), 0, total);
    if (b - a < minRegionSeconds) b = Math.min(total, a + minRegionSeconds);
    if (b - a > maxRegionSeconds) b = a + maxRegionSeconds;
    return { start: a, end: b };
  }

  function onPointerDown(event) {
    if (disabled) return;
    const rect = canvasRef.current.getBoundingClientRect();
    const t = timeAt(event);
    const near = (edge) => Math.abs(((edge - t) / total) * rect.width) < 8;
    // Inside a region that already spans (nearly) everything there is no
    // room to move it, so a drag there draws a new one.
    const movable = end - start < total * 0.95;
    const mode = near(start) ? "start" : near(end) ? "end" : movable && t > start && t < end ? "move" : "new";
    dragRef.current = { mode, from: t, start, end };
    canvasRef.current.setPointerCapture(event.pointerId);
    if (mode === "new") onChange(fit(t, t + minRegionSeconds));
  }

  function onPointerMove(event) {
    const drag = dragRef.current;
    if (!drag) return;
    const t = timeAt(event);
    if (drag.mode === "start") onChange(fit(t, drag.end));
    else if (drag.mode === "end") onChange(fit(drag.start, t));
    else if (drag.mode === "new") onChange(fit(drag.from, t));
    else {
      const length = drag.end - drag.start;
      const nextStart = clamp(drag.start + (t - drag.from), 0, total - length);
      onChange({ start: nextStart, end: nextStart + length });
    }
  }

  return (
    <canvas
      ref={canvasRef}
      className={`sample-region ${disabled ? "is-disabled" : ""}`}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={() => (dragRef.current = null)}
      onPointerCancel={() => (dragRef.current = null)}
      aria-label="Recording: drag to choose the region that becomes the wavetable"
      role="img"
    />
  );
}

export function SamplerPanel({ settings, tableIds, onChange, onLoadFile, onResample, onAutoTrim, resampling, resampleNote, disabled }) {
  const fileRef = useRef(null);
  const [dragOver, setDragOver] = useState(false);
  const [error, setError] = useState("");
  const sample = getSample(settings.sampleId);
  const stereoFile = sample?.channels.length > 1;
  // Known once the tables for these settings are built (tableIds changes
  // then, which renders this again).
  const pitchHz = getDetectedPitch(settings);
  const frames = useMemo(() => (tableIds[0] ? getTablePreview({ kind: "custom", id: tableIds[0] }) : []), [tableIds]);

  async function load(file) {
    if (!file) return;
    setError("");
    try {
      await onLoadFile(file);
    } catch {
      setError("That file couldn't be read as audio. Try a wav, mp3, m4a or ogg.");
    }
  }

  const loader = (
    <div
      className={`sample-drop ${dragOver ? "is-over" : ""}`}
      onDragOver={(event) => {
        event.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragOver(false);
        load(event.dataTransfer.files?.[0]);
      }}
    >
      <p>
        {settings.sampleId && !sample
          ? `This sound used "${settings.sampleName || "a recording"}", which isn't loaded. Load it again to hear it.`
          : "Drop an audio file here, or:"}
      </p>
      <div className="sample-actions">
        <button type="button" className="patch-button" onClick={() => fileRef.current?.click()} disabled={disabled}>
          <FileAudio size={14} />
          Choose a file
        </button>
        <button type="button" className="patch-button" onClick={onResample} disabled={disabled || resampling} title={`Record the synth playing ${resampleNote} and use that`}>
          <Wand2 size={14} />
          {resampling ? "Recording…" : "Resample the synth"}
        </button>
      </div>
      {error && <p className="sample-error">{error}</p>}
    </div>
  );

  const fileInput = (
    <input
      ref={fileRef}
      className="hidden-file-input"
      type="file"
      accept="audio/*,.wav,.mp3,.m4a,.aac,.ogg,.flac"
      onChange={(event) => {
        load(event.target.files?.[0]);
        event.target.value = "";
      }}
    />
  );

  if (!sample) {
    return (
      <>
        {loader}
        {fileInput}
      </>
    );
  }

  const length = settings.end - settings.start;
  return (
    <div className="sampler">
      <div className="sample-head">
        <AudioLines size={14} />
        <span className="sample-name">{sample.name}</span>
        <span className="sample-meta">
          {seconds(sample.seconds)} · {stereoFile ? "stereo" : "mono"}
        </span>
        <span className="sample-head-actions">
          <button type="button" className="patch-button" onClick={onAutoTrim} disabled={disabled} title="Fit the region to where the recording is audible">
            <Scissors size={13} />
            Trim
          </button>
          <button type="button" className="patch-button" onClick={() => fileRef.current?.click()} disabled={disabled}>
            <FileAudio size={13} />
            Replace
          </button>
          <button type="button" className="patch-button" onClick={onResample} disabled={disabled || resampling} title={`Record the synth playing ${resampleNote} and use that instead`}>
            <Wand2 size={13} />
            {resampling ? "Recording…" : "Resample"}
          </button>
        </span>
      </div>
      {error && <p className="sample-error">{error}</p>}

      <div className="choice-label">
        <InfoTip id="sampleRegion">Region</InfoTip>
        <span className="sample-region-readout">
          {seconds(settings.start)} – {seconds(settings.end)} ({seconds(length)})
        </span>
      </div>
      <RegionView sample={sample} settings={settings} onChange={onChange} disabled={disabled} />

      <div className="param-grid">
        <SliderControl info="sampleFrames" label="Frames" value={settings.frames} min={minFrames} max={maxFrames} step={1} decimals={0} disabled={disabled} onChange={(value) => onChange({ frames: Math.round(value) })} />
        <SliderControl info="samplePosition" {...control(ranges.sample.position)} label="Position" value={settings.position} disabled={disabled} onChange={(position) => onChange({ position })} />
        <SliderControl info="sampleLevel" {...control(ranges.sample.level)} label="Level" value={settings.level} disabled={disabled} onChange={(level) => onChange({ level })} />
        <SliderControl info="octave" {...control(ranges.sample.octave)} label="Octave" value={settings.octave} disabled={disabled} onChange={(octave) => onChange({ octave: Math.round(octave) })} />
      </div>

      <ChoiceLabel id="sampleCut" choice={settings.method} />
      <div className="segmented">
        {cutMethods.map(([id, label]) => (
          <button key={id} type="button" className={settings.method === id ? "active" : ""} onClick={() => onChange({ method: id })} disabled={disabled}>
            {label}
          </button>
        ))}
      </div>
      {settings.method === "pitch" && pitchHz !== null && (
        <p className="section-note">{pitchHz ? `Found a pitch of about ${Math.round(pitchHz)} Hz: each frame is one cycle of it.` : "No clear pitch in this region, so it is cut in chunks instead."}</p>
      )}

      {stereoFile && (
        <>
          <ChoiceLabel id="sampleChannels" choice={settings.channel} />
          <div className="segmented">
            {channelModes.map(([id, label]) => (
              <button key={id} type="button" className={settings.channel === id ? "active" : ""} onClick={() => onChange({ channel: id })} disabled={disabled}>
                {label}
              </button>
            ))}
          </div>
        </>
      )}

      <div className="sample-toggles">
        <button type="button" className={settings.reverse ? "toggle active" : "toggle"} onClick={() => onChange({ reverse: !settings.reverse })} disabled={disabled}>
          Reverse
        </button>
        <InfoTip id="sampleReverse" />
        <button type="button" className={settings.normalize ? "toggle active" : "toggle"} onClick={() => onChange({ normalize: !settings.normalize })} disabled={disabled}>
          Even out
        </button>
        <InfoTip id="sampleNormalize" />
      </div>

      {frames.length > 0 && (
        <ViewBoundary name="Sample wavetable view">
          <Suspense fallback={null}>
            <WavetableView frames={frames} position={settings.position} disabled={disabled} onPosition={(position) => onChange({ position })} />
          </Suspense>
        </ViewBoundary>
      )}
      {fileInput}
    </div>
  );
}
