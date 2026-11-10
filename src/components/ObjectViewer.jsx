// 3D view of the struck object. At rest the surface is colored by how far
// each point swings when struck where the marker is (dark lines are nodes:
// places that stay still); after a note it plays the modes back in slow
// motion. Drag the marker over the surface to aim (the colors follow live);
// letting go strikes there. `motion` scales the animation only.
import { useEffect, useRef } from "react";
import * as THREE from "three";
import { createRenderer, showNoWebGlNote } from "../lib/webgl.js";
import { evaluateMode, getModes } from "../lib/modal.js";

const colorLow = new THREE.Color("#13301c");
const colorMid = new THREE.Color("#ba682e");
const colorHigh = new THREE.Color("#c99252");
const strikeColor = new THREE.Color("#8f7bff");

function wrapDistance(a, b) {
  const d = Math.abs(a - b) % 1;
  return Math.min(d, 1 - d);
}

// Flat polar grid (center vertex plus rings) so the membrane has interior detail.
function createDiskGeometry(rings = 26, segments = 80) {
  const positions = [0, 0, 0];
  const indices = [];
  for (let r = 1; r <= rings; r++) {
    for (let s = 0; s < segments; s++) {
      const angle = (s / segments) * Math.PI * 2;
      positions.push((Math.cos(angle) * r) / rings, (Math.sin(angle) * r) / rings, 0);
    }
  }
  const index = (r, s) => (r === 0 ? 0 : 1 + (r - 1) * segments + (s % segments));
  for (let s = 0; s < segments; s++) indices.push(0, index(1, s), index(1, s + 1));
  for (let r = 1; r < rings; r++) {
    for (let s = 0; s < segments; s++) {
      indices.push(index(r, s), index(r + 1, s), index(r + 1, s + 1), index(r, s), index(r + 1, s + 1), index(r, s + 1));
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setIndex(indices);
  return geometry;
}

// Geometry for a shape, the (u, v) surface coordinate of every vertex, and
// the direction each vertex moves when the object vibrates.
function buildObject(shape) {
  let geometry;
  let tilt = -1.05;
  const surface = (position) => {
    const { x, y, z } = position;
    if (shape === "bar") return [(x + 1.2) / 2.4, 0.5];
    if (shape === "string") return [(x + 1.3) / 2.6, 0.5];
    if (shape === "plate") return [(x + 1) / 2, (y + 0.7) / 1.4];
    if (shape === "membrane") return [Math.min(1, Math.hypot(x, y)), (Math.atan2(y, x) / (2 * Math.PI) + 1) % 1];
    return [(Math.atan2(z, x) / (2 * Math.PI) + 1) % 1, (0.75 - y) / 1.5];
  };

  if (shape === "bar") {
    geometry = new THREE.BoxGeometry(2.4, 0.09, 0.42, 120, 1, 4);
    tilt = 0.5;
  } else if (shape === "string") {
    geometry = new THREE.CylinderGeometry(0.035, 0.035, 2.6, 10, 160);
    geometry.rotateZ(Math.PI / 2);
    tilt = 0.35;
  } else if (shape === "plate") {
    geometry = new THREE.PlaneGeometry(2, 1.4, 70, 49);
  } else if (shape === "membrane") {
    geometry = createDiskGeometry();
  } else {
    // Bell profile from crown (top) to flared rim (bottom).
    const profile = [];
    for (let i = 0; i <= 40; i++) {
      const v = i / 40;
      const radius = 0.32 + 0.22 * v + 0.42 * v ** 3.2;
      profile.push(new THREE.Vector2(radius, 0.75 - v * 1.5));
    }
    geometry = new THREE.LatheGeometry(profile, 80);
    tilt = 0.3;
  }

  const position = geometry.getAttribute("position");
  const count = position.count;
  const uv = new Float32Array(count * 2);
  const direction = new Float32Array(count * 3);
  const vertex = new THREE.Vector3();

  for (let i = 0; i < count; i++) {
    vertex.fromBufferAttribute(position, i);
    const [u, v] = surface(vertex);
    uv[i * 2] = u;
    uv[i * 2 + 1] = v;
    if (shape === "bell") {
      const length = Math.hypot(vertex.x, vertex.z) || 1;
      direction.set([vertex.x / length, 0, vertex.z / length], i * 3);
    } else if (shape === "bar" || shape === "string") {
      direction.set([0, 1, 0], i * 3);
    } else {
      direction.set([0, 0, 1], i * 3);
    }
  }

  geometry.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(count * 3), 3));
  return { geometry, base: Float32Array.from(position.array), uv, direction, tilt };
}

// The rest map and strike marker for a strike point. Mode amplitudes are
// already normalized (they sum to 1), so colors use one fixed scale: moving
// the strike changes where the color is, not the whole palette.
function applyStrike(state, modal) {
  const modes = getModes(modal);
  const { uv, base } = state.object;
  const count = uv.length / 2;
  const modeValues = new Float32Array(modes.length * count);
  const rest = new Float32Array(count);
  let largest = 1e-6;

  // At rest, show the shape the strike first pushes the object into (every
  // mode at its peak): its zero lines are where this strike leaves it still.
  for (let i = 0; i < count; i++) {
    let deflection = 0;
    modes.forEach((mode, k) => {
      const value = evaluateMode(modal, mode, uv[i * 2], uv[i * 2 + 1]);
      modeValues[k * count + i] = value;
      deflection += mode.amp * value;
    });
    rest[i] = Math.min(1, Math.abs(deflection) * 1.3) ** 0.7;
    largest = Math.max(largest, Math.abs(deflection));
  }

  // Strike marker on the vertex nearest the strike point.
  let nearest = 0;
  let best = Infinity;
  const wrapsU = modal.shape === "bell";
  const wrapsV = modal.shape === "membrane";
  for (let i = 0; i < count; i++) {
    const du = wrapsU ? wrapDistance(uv[i * 2], modal.strikeU) : uv[i * 2] - modal.strikeU;
    const dv = wrapsV ? wrapDistance(uv[i * 2 + 1], modal.strikeV) * modal.strikeU : uv[i * 2 + 1] - modal.strikeV;
    const distance = du * du + dv * dv;
    if (distance < best) {
      best = distance;
      nearest = i;
    }
  }
  // The marker sits in the object's group, so its position is local.
  const lift = new THREE.Vector3().fromArray(state.object.direction, nearest * 3).multiplyScalar(0.08);
  state.marker.position.fromArray(base, nearest * 3).add(lift);

  // Motion is scaled per strike so the slow-motion playback stays visible.
  Object.assign(state, { modes, modeValues, rest, scale: 0.22 / largest });
}

export default function ObjectViewer({ modal, getHit, onStrike, motion = 1 }) {
  const containerRef = useRef(null);
  const modalRef = useRef(modal);
  const motionRef = useRef(motion);
  const callbacksRef = useRef({ getHit, onStrike });
  const sceneRef = useRef(null);

  useEffect(() => {
    callbacksRef.current = { getHit, onStrike };
    motionRef.current = motion;
  });

  // Renderer, camera and lights live for the component's lifetime.
  useEffect(() => {
    const container = containerRef.current;
    const renderer = createRenderer({ antialias: true, alpha: true });
    // No 3D in this browser: a note you can click to strike the object
    // where it is set to be struck.
    if (!renderer) {
      const note = showNoWebGlNote(container, "The 3D view needs graphics acceleration, which this browser has switched off. Click here to strike the object.");
      const strike = () => callbacksRef.current.onStrike?.(modalRef.current.strikeU, modalRef.current.strikeV);
      note.addEventListener("click", strike);
      return () => {
        note.removeEventListener("click", strike);
        note.remove();
      };
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 50);
    camera.position.set(0, 0.3, 3.3);
    camera.lookAt(0, 0, 0);
    scene.add(new THREE.HemisphereLight("#e3f2cf", "#0b1810", 1.1));
    const key = new THREE.DirectionalLight("#ffffff", 1.4);
    key.position.set(2, 3, 4);
    scene.add(key);

    const group = new THREE.Group();
    scene.add(group);
    const marker = new THREE.Mesh(new THREE.SphereGeometry(0.07, 20, 14), new THREE.MeshBasicMaterial({ color: strikeColor }));
    group.add(marker);
    const vertexColor = new THREE.Color();

    const state = { renderer, scene, camera, group, marker, object: null, mesh: null, wire: null, modeValues: null, modes: [], scale: 1, rest: null };
    sceneRef.current = state;

    const resize = () => {
      const { clientWidth: width, clientHeight: height } = container;
      if (width === 0 || height === 0) return;
      renderer.setSize(width, height, false);
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    resize();

    const raycaster = new THREE.Raycaster();
    function toNdc(event) {
      const rect = renderer.domElement.getBoundingClientRect();
      return new THREE.Vector2(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
    }

    // The surface point under the pointer, in surface coordinates, or null.
    function surfaceAt(ndc) {
      if (!state.mesh) return null;
      raycaster.setFromCamera(ndc, camera);
      const hit = raycaster.intersectObject(state.mesh)[0];
      if (!hit?.face) return null;
      // Nearest corner of the hit triangle.
      const local = state.mesh.worldToLocal(hit.point.clone());
      const corner = [hit.face.a, hit.face.b, hit.face.c]
        .map((index) => ({ index, distance: new THREE.Vector3().fromArray(state.object.base, index * 3).distanceTo(local) }))
        .sort((a, b) => a.distance - b.distance)[0].index;
      return [state.object.uv[corner * 2], state.object.uv[corner * 2 + 1]];
    }

    // While dragging: the surface point whose marker position lands nearest
    // to `ndc` on screen. Unlike a raycast this keeps tracking when the
    // pointer slips past a thin bar or string, or rides on the raised ball.
    const projected = new THREE.Vector3();
    function nearestOnScreen(ndc) {
      const { base, direction, uv } = state.object;
      const matrix = state.mesh.matrixWorld;
      let best = Infinity;
      let index = 0;
      for (let i = 0; i < uv.length / 2; i++) {
        projected
          .set(base[i * 3] + direction[i * 3] * 0.08, base[i * 3 + 1] + direction[i * 3 + 1] * 0.08, base[i * 3 + 2] + direction[i * 3 + 2] * 0.08)
          .applyMatrix4(matrix)
          .project(camera);
        const distance = (projected.x - ndc.x) ** 2 + (projected.y - ndc.y) ** 2;
        if (distance < best) {
          best = distance;
          index = i;
        }
      }
      return [uv[index * 2], uv[index * 2 + 1]];
    }

    // Aiming: grab the ball (or press anywhere on the object) and drag; the
    // marker and colors follow, and the strike happens on release.
    let aim = null;
    let grabOffset = new THREE.Vector2();
    function handlePointerDown(event) {
      if (!state.mesh) return;
      const ndc = toNdc(event);
      raycaster.setFromCamera(ndc, camera);
      if (raycaster.intersectObject(state.marker).length > 0) {
        // Grabbed the ball: keep it under the same spot of the pointer.
        const ball = state.marker.getWorldPosition(new THREE.Vector3()).project(camera);
        grabOffset = new THREE.Vector2(ndc.x - ball.x, ndc.y - ball.y);
        aim = [modalRef.current.strikeU, modalRef.current.strikeV];
      } else {
        aim = surfaceAt(ndc);
        grabOffset = new THREE.Vector2();
        if (!aim) return;
        applyStrike(state, { ...modalRef.current, strikeU: aim[0], strikeV: aim[1] });
      }
      renderer.domElement.setPointerCapture(event.pointerId);
      renderer.domElement.classList.add("is-aiming");
    }
    function handlePointerMove(event) {
      if (!aim) return;
      aim = nearestOnScreen(toNdc(event).sub(grabOffset));
      applyStrike(state, { ...modalRef.current, strikeU: aim[0], strikeV: aim[1] });
    }
    function handlePointerUp() {
      if (!aim) return;
      renderer.domElement.classList.remove("is-aiming");
      callbacksRef.current.onStrike?.(aim[0], aim[1]);
      aim = null;
      // Back in step with the patch (a locked object keeps its strike point).
      requestAnimationFrame(() => state.object && applyStrike(state, modalRef.current));
    }
    renderer.domElement.addEventListener("pointerdown", handlePointerDown);
    renderer.domElement.addEventListener("pointermove", handlePointerMove);
    renderer.domElement.addEventListener("pointerup", handlePointerUp);
    renderer.domElement.addEventListener("pointercancel", handlePointerUp);

    let frame = 0;
    const clock = new THREE.Clock();
    function animate() {
      frame = requestAnimationFrame(animate);
      const { object, mesh, modeValues, modes } = state;
      if (!object || !modeValues) return;

      const elapsed = clock.getElapsedTime();
      group.rotation.y = Math.sin(elapsed * 0.25) * 0.18 + (modalRef.current.shape === "bell" ? elapsed * 0.12 : 0);

      const hit = callbacksRef.current.getHit?.();
      const t = hit ? (performance.now() - hit.time) / 1000 : Infinity;
      const count = object.uv.length / 2;
      const position = mesh.geometry.getAttribute("position");
      const color = mesh.geometry.getAttribute("color");

      // Slow-motion playback: real mode frequencies are far too fast to see.
      const weights = modes.map((mode) => {
        if (!Number.isFinite(t)) return 0;
        const visualDecay = Math.min(mode.decay, 4) * 1.4;
        return mode.amp * Math.exp((-t * 3) / visualDecay) * Math.cos(2 * Math.PI * 1.4 * mode.ratio ** 0.75 * t) * (hit.velocity ?? 1);
      });
      const moving = weights.some((weight) => Math.abs(weight) > 1e-4);

      for (let i = 0; i < count; i++) {
        let displacement = 0;
        if (moving) for (let k = 0; k < modes.length; k++) displacement += weights[k] * modeValues[k * count + i];
        const offset = displacement * state.scale * motionRef.current;
        for (let axis = 0; axis < 3; axis++) {
          position.array[i * 3 + axis] = object.base[i * 3 + axis] + object.direction[i * 3 + axis] * offset;
        }
        // The strike's deflection map stays visible; motion lights it up.
        const level = Math.min(1, state.rest[i] * 0.85 + Math.abs(offset) * 9);
        if (level < 0.5) vertexColor.lerpColors(colorLow, colorMid, level * 2);
        else vertexColor.lerpColors(colorMid, colorHigh, (level - 0.5) * 2);
        color.setXYZ(i, vertexColor.r, vertexColor.g, vertexColor.b);
      }
      position.needsUpdate = true;
      color.needsUpdate = true;
      mesh.geometry.computeVertexNormals();
      renderer.render(scene, camera);
    }
    animate();

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      renderer.domElement.removeEventListener("pointerdown", handlePointerDown);
      renderer.domElement.removeEventListener("pointermove", handlePointerMove);
      renderer.domElement.removeEventListener("pointerup", handlePointerUp);
      renderer.domElement.removeEventListener("pointercancel", handlePointerUp);
      state.mesh?.geometry.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      sceneRef.current = null;
    };
  }, []);

  // Rebuild the mesh when the shape changes.
  useEffect(() => {
    const state = sceneRef.current;
    if (!state) return;
    if (state.mesh) {
      state.group.remove(state.mesh, state.wire);
      state.mesh.geometry.dispose();
    }
    const object = buildObject(modal.shape);
    const mesh = new THREE.Mesh(object.geometry, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.25, side: THREE.DoubleSide }));
    const wire = new THREE.Mesh(object.geometry, new THREE.MeshBasicMaterial({ color: "#ba682e", wireframe: true, transparent: true, opacity: 0.08 }));
    state.group.rotation.set(object.tilt, 0, 0);
    state.group.add(mesh, wire);
    Object.assign(state, { object, mesh, wire });
  }, [modal.shape]);

  // Recompute mode shapes, the rest map and the strike marker when the
  // sound's modes or the strike point change.
  useEffect(() => {
    modalRef.current = modal;
    const state = sceneRef.current;
    if (state?.object) applyStrike(state, modal);
  }, [modal]);

  return <div ref={containerRef} className="object-viewer" />;
}
