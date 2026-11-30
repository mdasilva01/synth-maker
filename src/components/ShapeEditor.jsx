import { useEffect, useRef, useState } from "react";
import { MAX_SHAPE_POINTS, bendForMiddle, bendFraction, buildPreset, evaluateShape, samplesToPath, shapePresets } from "../lib/shapes.js";
import { clamp } from "../lib/helpers.js";

const WIDTH = 320;
const HEIGHT = 128;
const PAD = 8;

function toPx(point) {
  return { px: point.x * WIDTH, py: PAD + (1 - point.y) * (HEIGHT - PAD * 2) };
}

// Steps across a bent segment when drawing it.
const BEND_STEPS = 16;

function curvePath(shape) {
  const { points } = shape;
  const first = toPx(points[0]);
  let path = `M${first.px} ${first.py}`;

  points.slice(1).forEach((point, i) => {
    const { px, py } = toPx(point);
    const left = points[i];
    if (shape.curve === "step") {
      path += ` H${px} V${py}`;
    } else if (left.bend) {
      for (let step = 1; step <= BEND_STEPS; step++) {
        const t = step / BEND_STEPS;
        const along = toPx({ x: left.x + (point.x - left.x) * t, y: left.y + bendFraction(t, left.bend) * (point.y - left.y) });
        path += ` L${along.px} ${along.py}`;
      }
    } else {
      path += ` L${px} ${py}`;
    }
  });

  return path;
}

// The handle in the middle of a segment (from point `index` to the next),
// sitting on the curve.
function bendHandle(points, index) {
  const left = points[index];
  const right = points[index + 1];
  return toPx({ x: (left.x + right.x) / 2, y: left.y + bendFraction(0.5, left.bend) * (right.y - left.y) });
}

export function WavePreview({ values, className = "wave-preview", width = 48, height = 18 }) {
  return (
    <svg className={className} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
      <path className="wave-line" d={samplesToPath(values, width, height, 2)} />
    </svg>
  );
}

// Drag points to move them, click empty space to add one, double-click or
// right-click a point to remove it. The first and last points stay pinned to
// the left and right edges so loops and waveforms wrap cleanly. In a line
// shape, the small handle in the middle of each segment bends it: drag it up
// or down to curve the segment, double-click it to straighten it.
export function ShapeEditor({ shape, onChange, bipolar = false, disabled = false, getPlayhead, presets = Object.keys(shapePresets) }) {
  const svgRef = useRef(null);
  const dragIndexRef = useRef(null);
  const bendIndexRef = useRef(null);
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
    next[index] = { ...next[index], x, y: value.y };
    return next;
  }

  function handlePointerDown(event) {
    if (disabled || event.button === 2) return;
    event.preventDefault();
    svgRef.current.setPointerCapture(event.pointerId);

    const value = pointerToValue(event);
    const pointIndex = event.target.dataset.index;
    const bendIndex = event.target.dataset.bend;

    if (bendIndex !== undefined) {
      bendIndexRef.current = Number(bendIndex);
      return;
    }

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
    if (bendIndexRef.current !== null) {
      // Where the segment's middle is dragged sets its bend.
      const { points } = shapeRef.current;
      const index = bendIndexRef.current;
      const rise = points[index + 1].y - points[index].y;
      if (Math.abs(rise) < 0.01) return;
      const fraction = (pointerToValue(event).y - points[index].y) / rise;
      onChange({ ...shapeRef.current, points: points.map((point, i) => (i === index ? { ...point, bend: Number(bendForMiddle(fraction).toFixed(2)) } : point)) });
      return;
    }
    if (dragIndexRef.current === null) return;
    onChange({ ...shapeRef.current, points: movePoint(shapeRef.current.points, dragIndexRef.current, pointerToValue(event)) });
  }

  function handlePointerUp() {
    dragIndexRef.current = null;
    bendIndexRef.current = null;
  }

  function straighten(event, index) {
    event.preventDefault();
    if (disabled) return;
    onChange({ ...shape, points: shape.points.map((point, i) => (i === index ? { x: point.x, y: point.y } : point)) });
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
        <path className="shape-line" d={path} />
        <line ref={playheadLineRef} className="shape-playhead" y1={0} y2={HEIGHT} style={{ opacity: 0 }} />
        <circle ref={playheadDotRef} className="shape-playhead-dot" r={4} style={{ opacity: 0 }} />
        {shape.curve !== "step" &&
          shape.points.slice(0, -1).map((point, index) => {
            const { px, py } = bendHandle(shape.points, index);
            return (
              <rect
                key={`bend${index}`}
                data-bend={index}
                className={`shape-bend ${point.bend ? "bent" : ""}`}
                x={px - 3.5}
                y={py - 3.5}
                width={7}
                height={7}
                transform={`rotate(45 ${px} ${py})`}
                onDoubleClick={(event) => straighten(event, index)}
              >
                <title>Drag up or down to bend this segment; double-click to straighten it</title>
              </rect>
            );
          })}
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
