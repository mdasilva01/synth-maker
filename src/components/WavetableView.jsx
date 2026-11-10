// 3D waterfall of a wavetable: every frame drawn as a line, stacked back
// into the screen from the first frame (front) to the last (back), with the
// wave at the current Position highlighted. Dragging up or down over the
// view moves Position (the front is 0, the back 1).
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { createRenderer } from "../lib/webgl.js";
import { Line2 } from "three/examples/jsm/lines/Line2.js";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";

const width = 3.2;
const height = 0.7;
const depth = 2.4;
const low = new THREE.Color("#3f8f5a");
const mid = new THREE.Color("#ba682e");
const high = new THREE.Color("#c99252");

function frameColor(t) {
  return t < 0.5 ? low.clone().lerp(mid, t * 2) : mid.clone().lerp(high, (t - 0.5) * 2);
}

function lineFor(values, z, color, opacity) {
  const points = Array.from(values, (value, i) => new THREE.Vector3((i / (values.length - 1) - 0.5) * width, value * height, z));
  const geometry = new THREE.BufferGeometry().setFromPoints(points);
  return new THREE.Line(geometry, new THREE.LineBasicMaterial({ color, transparent: true, opacity }));
}

// The highlighted wave: a thick line (WebGL lines are always 1 px).
function thickLineFor(values, z, color, resolution) {
  const positions = [];
  Array.from(values).forEach((value, i) => positions.push((i / (values.length - 1) - 0.5) * width, value * height, z));
  const geometry = new LineGeometry();
  geometry.setPositions(positions);
  const material = new LineMaterial({ color, linewidth: 3, resolution });
  return new Line2(geometry, material);
}

// Without WebGL: the same stack drawn flat on a 2D canvas, each frame a
// line stepping up and to the right, the wave at Position highlighted.
// Dragging up or down still moves Position.
function createFlatView(container, callbacksRef) {
  const canvas = document.createElement("canvas");
  container.appendChild(canvas);
  const ctx = canvas.getContext("2d");
  let last = { frames: [], position: 0 };
  const draw = (frames, position) => {
    last = { frames, position };
    const ratio = window.devicePixelRatio || 1;
    const { clientWidth: w, clientHeight: h } = container;
    if (!w || !h) return;
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, w, h);
    const count = frames.length;
    const trace = (values, t, style, lineWidth) => {
      const dx = t * w * 0.18;
      const baseY = h * 0.78 - t * h * 0.5;
      ctx.strokeStyle = style;
      ctx.lineWidth = lineWidth;
      ctx.beginPath();
      values.forEach((value, i) => {
        const x = w * 0.06 + dx + (i / (values.length - 1)) * w * 0.72;
        const y = baseY - value * h * 0.14;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    };
    for (let k = count - 1; k >= 0; k--) {
      const t = count > 1 ? k / (count - 1) : 0;
      trace(frames[k], t, `#${frameColor(t).getHexString()}38`, 1);
    }
    if (count) {
      const k = Math.round(Math.min(1, Math.max(0, position)) * (count - 1));
      trace(frames[k], count > 1 ? k / (count - 1) : 0, `#${frameColor(position).lerp(new THREE.Color("#ffffff"), 0.3).getHexString()}`, 2.5);
    }
  };
  const observer = new ResizeObserver(() => draw(last.frames, last.position));
  observer.observe(container);
  let dragging = false;
  const moveTo = (event) => {
    const rect = canvas.getBoundingClientRect();
    const next = Math.min(1, Math.max(0, 1 - (event.clientY - rect.top - rect.height * 0.15) / (rect.height * 0.7)));
    callbacksRef.current.onPosition?.(Number(next.toFixed(2)));
  };
  const down = (event) => {
    if (callbacksRef.current.disabled) return;
    dragging = true;
    canvas.setPointerCapture(event.pointerId);
    moveTo(event);
  };
  const move = (event) => dragging && moveTo(event);
  const up = () => {
    dragging = false;
  };
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  return {
    flat: true,
    draw,
    dispose: () => {
      observer.disconnect();
      canvas.remove();
    },
  };
}

export default function WavetableView({ frames, position, onPosition, disabled = false }) {
  const containerRef = useRef(null);
  const stateRef = useRef(null);
  const callbacksRef = useRef({ onPosition, disabled });

  useEffect(() => {
    callbacksRef.current = { onPosition, disabled };
  });

  // Renderer, camera and the drag handling live for the component's lifetime.
  useEffect(() => {
    const container = containerRef.current;
    const renderer = createRenderer({ antialias: true, alpha: true });
    if (!renderer) {
      stateRef.current = createFlatView(container, callbacksRef);
      return () => {
        stateRef.current.dispose();
        stateRef.current = null;
      };
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 50);
    camera.position.set(0.7, 1.7, 2.7);
    camera.lookAt(0, 0.05, -depth / 2);
    const group = new THREE.Group();
    scene.add(group);
    const resolution = new THREE.Vector2(1, 1);
    const state = { renderer, scene, camera, group, frameLines: [], current: null, resolution };
    stateRef.current = state;

    const resize = () => {
      const { clientWidth: w, clientHeight: h } = container;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      resolution.set(w, h);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.render(scene, camera);
    };
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    resize();

    let dragging = false;
    const moveTo = (event) => {
      const rect = renderer.domElement.getBoundingClientRect();
      const next = Math.min(1, Math.max(0, 1 - (event.clientY - rect.top - rect.height * 0.15) / (rect.height * 0.7)));
      callbacksRef.current.onPosition?.(Number(next.toFixed(2)));
    };
    const down = (event) => {
      if (callbacksRef.current.disabled) return;
      dragging = true;
      renderer.domElement.setPointerCapture(event.pointerId);
      moveTo(event);
    };
    const move = (event) => dragging && moveTo(event);
    const up = () => {
      dragging = false;
    };
    renderer.domElement.addEventListener("pointerdown", down);
    renderer.domElement.addEventListener("pointermove", move);
    renderer.domElement.addEventListener("pointerup", up);
    renderer.domElement.addEventListener("pointercancel", up);

    return () => {
      observer.disconnect();
      renderer.domElement.removeEventListener("pointerdown", down);
      renderer.domElement.removeEventListener("pointermove", move);
      renderer.domElement.removeEventListener("pointerup", up);
      renderer.domElement.removeEventListener("pointercancel", up);
      group.traverse((item) => {
        item.geometry?.dispose();
        item.material?.dispose();
      });
      renderer.dispose();
      renderer.domElement.remove();
      stateRef.current = null;
    };
  }, []);

  // Rebuild the stack when the table changes.
  useEffect(() => {
    const state = stateRef.current;
    // The flat view redraws everything in the Position effect below.
    if (!state || state.flat) return;
    state.frameLines.forEach((line) => {
      state.group.remove(line);
      line.geometry.dispose();
      line.material.dispose();
    });
    const count = frames.length;
    state.frameLines = frames.map((values, k) => {
      const t = count > 1 ? k / (count - 1) : 0;
      const line = lineFor(values, -t * depth, frameColor(t), 0.22);
      state.group.add(line);
      return line;
    });
  }, [frames]);

  // The wave at Position: blended between its two neighbouring frames.
  useEffect(() => {
    const state = stateRef.current;
    if (!state || frames.length === 0) return;
    if (state.flat) {
      state.draw(frames, position);
      return;
    }
    if (state.current) {
      state.group.remove(state.current);
      state.current.geometry.dispose();
      state.current.material.dispose();
    }
    const scan = Math.min(1, Math.max(0, position)) * (frames.length - 1);
    const f0 = Math.min(frames.length - 2, Math.floor(scan));
    const a = frames[Math.max(0, f0)];
    const b = frames[Math.min(frames.length - 1, Math.max(0, f0) + 1)];
    const between = frames.length > 1 ? scan - Math.max(0, f0) : 0;
    const values = Float32Array.from(a, (value, i) => value + (b[i] - value) * between);
    state.current = thickLineFor(values, -position * depth, frameColor(position).lerp(new THREE.Color("#ffffff"), 0.3), state.resolution);
    state.group.add(state.current);
    state.renderer.render(state.scene, state.camera);
  }, [frames, position]);

  return <div ref={containerRef} className={`wavetable-view ${disabled ? "is-disabled" : ""}`} aria-label="Wavetable frames; drag up or down to move Position" />;
}
