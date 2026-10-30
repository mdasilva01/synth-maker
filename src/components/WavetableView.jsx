// 3D waterfall of a wavetable: every frame drawn as a line, stacked back
// into the screen from the first frame (front) to the last (back), with the
// wave at the current Position highlighted. Dragging up or down over the
// view moves Position (the front is 0, the back 1).
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { Line2 } from "three/examples/jsm/lines/Line2.js";
import { LineGeometry } from "three/examples/jsm/lines/LineGeometry.js";
import { LineMaterial } from "three/examples/jsm/lines/LineMaterial.js";

const width = 3.2;
const height = 0.7;
const depth = 2.4;
const low = new THREE.Color("#3f8f5a");
const mid = new THREE.Color("#8fdc8a");
const high = new THREE.Color("#f0b65a");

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
    const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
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
    if (!state) return;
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
