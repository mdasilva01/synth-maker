import { useEffect, useId, useRef, useState } from "react";
import { MAX_SHAPE_POINTS, buildPreset, evaluateShape, samplesToPath, shapePresets } from "../lib/shapes.js";

const WIDTH = 320;
const HEIGHT = 128;
const PAD = 8;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function toPx(point) {
  return { px: point.x * WIDTH, py: PAD + (1 - point.y) * (HEIGHT - PAD * 2) };
}

function curvePath(shape) {
  const [first, ...rest] = shape.points.map(toPx);
  let path = `M${first.px} ${first.py}`;

  rest.forEach((point) => {
    path += shape.curve === "step" ? ` H${point.px} V${point.py}` : ` L${point.px} ${point.py}`;
  });

  return path;
}

// Depth echoes: faint copies of a curve stepped up and to the right, so a
// flat line reads as a ribbon receding into the screen. Cheap: just paths.
const echoSteps = [3, 2, 1];

export function WavePreview({ values, className = "wave-preview", width = 48, height = 18 }) {
  const gradientId = useId();
  const path = samplesToPath(values, width, height, 2);
  const depth = Math.max(0.9, height * 0.045);
  return (
    <svg className={className} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <defs>
        <linearGradient id={gradientId} x1="0" x2="0" y1="0" y2="1">
          <stop offset="0%" stopColor="currentColor" stopOpacity="0.28" />
          <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
        </linearGradient>
      </defs>
      <path className="wave-fill" d={`${path} L${width - 2} ${height} L2 ${height} Z`} fill={`url(#${CSS.escape(gradientId)})`} />
      {echoSteps.map((step) => (
        <path key={step} className="wave-echo" d={path} transform={`translate(${step * depth * 0.9} ${-step * depth})`} style={{ opacity: 0.34 - step * 0.09 }} />
      ))}
      <path className="wave-line" d={path} />
    </svg>
  );
}

// Drag points to move them, click empty space to add one, double-click or
// right-click a point to remove it. The first and last points stay pinned to
// the left and right edges so loops and waveforms wrap cleanly.
export function ShapeEditor({ shape, onChange, bipolar = false, disabled = false, getPlayhead, presets = Object.keys(shapePresets) }) {
  const svgRef = useRef(null);
  const dragIndexRef = useRef(null);
  const shapeRef = useRef(shape);
  const playheadLineRef = useRef(null);
  const playheadDotRef = useRef(null);
  const [snap, setSnap] = useState(false);

  useEffect(() => {
    shapeRef.current = shape;
  }, [shape]);

  useEffect(() => {
    if (!getPlayhead) return undefined;
    let frameId;

    function draw() {
      const x = getPlayhead();
      const line = playheadLineRef.current;
      const dot = playheadDotRef.current;

      if (line && dot) {
        const visible = x !== null && x !== undefined;
        line.style.opacity = visible ? 1 : 0;
        dot.style.opacity = visible ? 1 : 0;

        if (visible) {
          const { px, py } = toPx({ x, y: evaluateShape(shapeRef.current, x) });
          line.setAttribute("x1", px);
          line.setAttribute("x2", px);
          dot.setAttribute("cx", px);
          dot.setAttribute("cy", py);
        }
      }

      frameId = requestAnimationFrame(draw);
    }

    frameId = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frameId);
  }, [getPlayhead]);

  function pointerToValue(event) {
    const rect = svgRef.current.getBoundingClientRect();
    let x = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    let y = clamp(1 - ((event.clientY - rect.top) / rect.height - PAD / HEIGHT) / (1 - (PAD * 2) / HEIGHT), 0, 1);

    if (snap) {
      x = Math.round(x * 16) / 16;
      y = Math.round(y * 8) / 8;
    }

    return { x, y };
  }

  function movePoint(points, index, value) {
    const next = points.map((point) => ({ ...point }));
    const isEdge = index === 0 || index === points.length - 1;
    const x = isEdge ? points[index].x : clamp(value.x, points[index - 1].x, points[index + 1].x);
    next[index] = { x, y: value.y };
    return next;
  }

  function handlePointerDown(event) {
    if (disabled || event.button === 2) return;
    event.preventDefault();
    svgRef.current.setPointerCapture(event.pointerId);

    const value = pointerToValue(event);
    const pointIndex = event.target.dataset.index;

    if (pointIndex !== undefined) {
      dragIndexRef.current = Number(pointIndex);
      return;
    }

    if (shape.points.length >= MAX_SHAPE_POINTS) return;

    const insertAt = shape.points.findIndex((point) => point.x > value.x);
    const index = insertAt === -1 ? shape.points.length - 1 : Math.max(1, insertAt);
    const points = [...shape.points.slice(0, index), value, ...shape.points.slice(index)];
    dragIndexRef.current = index;
    onChange({ ...shape, points });
  }

  function handlePointerMove(event) {
    if (dragIndexRef.current === null) return;
    onChange({ ...shapeRef.current, points: movePoint(shapeRef.current.points, dragIndexRef.current, pointerToValue(event)) });
  }

  function handlePointerUp() {
    dragIndexRef.current = null;
  }

  function removePoint(event, index) {
    event.preventDefault();
    if (disabled || index === 0 || index === shape.points.length - 1) return;
    onChange({ ...shape, points: shape.points.filter((_, i) => i !== index) });
  }

  const baselineY = bipolar ? HEIGHT / 2 : HEIGHT - PAD;
  const path = curvePath(shape);
  const gridColumns = snap ? 16 : 4;

  return (
    <div className={`shape-editor ${disabled ? "disabled" : ""}`}>
      <svg
        ref={svgRef}
        className="shape-canvas"
        viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        onContextMenu={(event) => event.preventDefault()}
      >
        {Array.from({ length: gridColumns - 1 }, (_, i) => (
          <line key={i} className="shape-grid" x1={((i + 1) / gridColumns) * WIDTH} x2={((i + 1) / gridColumns) * WIDTH} y1={0} y2={HEIGHT} />
        ))}
        <line className="shape-baseline" x1={0} x2={WIDTH} y1={baselineY} y2={baselineY} />
        <path className="shape-fill" d={`${path} L${WIDTH} ${baselineY} L0 ${baselineY} Z`} />
        {echoSteps.map((step) => (
          <path key={step} className="shape-echo" d={path} transform={`translate(${step * 4} ${-step * 3})`} style={{ opacity: 0.3 - step * 0.08 }} />
        ))}
        <path className="shape-line" d={path} />
        <line ref={playheadLineRef} className="shape-playhead" y1={0} y2={HEIGHT} style={{ opacity: 0 }} />
        <circle ref={playheadDotRef} className="shape-playhead-dot" r={4} style={{ opacity: 0 }} />
        {shape.points.map((point, index) => {
          const { px, py } = toPx(point);
          return (
            <circle
              key={index}
              data-index={index}
              className="shape-point"
              cx={px}
              cy={py}
              r={5}
              onDoubleClick={(event) => removePoint(event, index)}
              onContextMenu={(event) => removePoint(event, index)}
            />
          );
        })}
      </svg>

      <div className="shape-toolbar">
        {presets.map((name) => (
          <button key={name} type="button" disabled={disabled} onClick={() => onChange(buildPreset(name))}>
            {shapePresets[name].label}
          </button>
        ))}
        <span className="shape-toolbar-spacer" />
        <button
          type="button"
          className={shape.curve === "step" ? "active" : ""}
          disabled={disabled}
          onClick={() => onChange({ ...shape, curve: shape.curve === "step" ? "line" : "step" })}
          title="Hold each point's value until the next point"
        >
          Step
        </button>
        <button type="button" className={snap ? "active" : ""} disabled={disabled} onClick={() => setSnap((v) => !v)} title="Snap points to a grid">
          Snap
        </button>
      </div>
    </div>
  );
}
