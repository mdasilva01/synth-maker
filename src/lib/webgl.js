// 3D views use WebGL, which a browser can refuse: graphics acceleration
// switched off, the GPU blocked after a driver crash, or too many 3D views
// open at once. These helpers let a view notice that and show a 2D stand-in
// instead of throwing (an error there would take the whole app down).
import * as THREE from "three";

// A renderer, or null when the browser won't make a WebGL context.
export function createRenderer(options) {
  try {
    return new THREE.WebGLRenderer(options);
  } catch {
    return null;
  }
}

// A short note shown in place of a 3D view that couldn't start.
export function showNoWebGlNote(container, text) {
  const note = document.createElement("p");
  note.className = "no-webgl-note";
  note.textContent = text;
  container.appendChild(note);
  return note;
}
