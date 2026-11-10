import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { drawMaple, seeded } from "../lib/maple.js";
import { currentLookColors } from "../lib/looks.js";

// Leaves knocked out of the header's bush: `drop(x, y)` (screen pixels)
// sends three maple leaves tumbling down from around that spot, each its
// own shape and shade, in the colours of the trees they fell from (the
// look's middle and near layers, lib/looks.js), falling the way the title screen's leaves do
// (swaying, spinning, turning over) until they leave the bottom of the
// screen. Drawn on one canvas over the page that never blocks a click, and
// only animated while leaves are in the air.

const spriteSize = 128;
// The colours of the leaves on the trees right now.
function treeLeafColors() {
  const { leaves } = currentLookColors();
  return [...leaves.mid, ...leaves.near];
}

function sprite(seed, color, back) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = spriteSize;
  const ctx = canvas.getContext("2d");
  const pad = 6;
  const scale = spriteSize - pad * 2;
  ctx.setTransform(scale, 0, 0, scale, pad, pad);
  drawMaple(ctx, seeded(seed), { color, back });
  return canvas;
}

function makeLeaf(x, y) {
  const seed = Math.floor(Math.random() * 2 ** 31);
  const colors = treeLeafColors();
  const color = colors[Math.floor(Math.random() * colors.length)];
  return {
    front: sprite(seed, color, false),
    back: sprite(seed, color, true),
    x: x + (Math.random() - 0.5) * 70,
    y: y + (Math.random() - 0.5) * 30,
    size: 28 + Math.random() * 22,
    fall: 55 + Math.random() * 45,
    sway: 18 + Math.random() * 30,
    swayRate: 0.2 + Math.random() * 0.3,
    phase: Math.random() * Math.PI * 2,
    spin: (Math.random() - 0.5) * 1.6,
    angle: Math.random() * Math.PI * 2,
    tumble: 0.8 + Math.random() * 1.6,
    flip: Math.random() * Math.PI * 2,
    age: 0,
  };
}

export const LeafDrops = forwardRef(function LeafDrops(_, ref) {
  const canvasRef = useRef(null);
  const state = useRef({ leaves: [], frame: 0, last: 0 });

  useEffect(() => {
    const canvas = canvasRef.current;
    const resize = () => {
      const ratio = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = Math.round(window.innerWidth * ratio);
      canvas.height = Math.round(window.innerHeight * ratio);
    };
    resize();
    window.addEventListener("resize", resize);
    const current = state.current;
    return () => {
      window.removeEventListener("resize", resize);
      cancelAnimationFrame(current.frame);
    };
  }, []);

  useImperativeHandle(ref, () => ({
    drop(x, y) {
      if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
      const current = state.current;
      for (let i = 0; i < 3; i++) current.leaves.push(makeLeaf(x, y));
      if (current.frame) return;
      current.last = performance.now();
      const canvas = canvasRef.current;
      const ctx = canvas.getContext("2d");
      const tick = (now) => {
        const dt = Math.min(0.05, (now - current.last) / 1000);
        current.last = now;
        const ratio = canvas.width / window.innerWidth;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        current.leaves = current.leaves.filter((leaf) => leaf.y < window.innerHeight + leaf.size);
        current.leaves.forEach((leaf) => {
          leaf.age += dt;
          // A quick start, as if shaken loose, easing into the drift.
          leaf.y += leaf.fall * dt * (1 + Math.max(0, 0.6 - leaf.age));
          leaf.angle += leaf.spin * dt;
          leaf.flip += leaf.tumble * dt;
          const swing = Math.sin(now / 1000 * leaf.swayRate * Math.PI * 2 + leaf.phase);
          const turn = Math.cos(leaf.flip);
          const angle = leaf.angle + swing * 0.5;
          const cos = Math.cos(angle) * ratio;
          const sin = Math.sin(angle) * ratio;
          const across = Math.max(0.08, Math.abs(turn));
          ctx.setTransform(cos * across, sin * across, -sin, cos, (leaf.x + swing * leaf.sway) * ratio, leaf.y * ratio);
          ctx.drawImage(turn >= 0 ? leaf.front : leaf.back, -leaf.size / 2, -leaf.size / 2, leaf.size, leaf.size);
        });
        current.frame = current.leaves.length ? requestAnimationFrame(tick) : 0;
        if (!current.frame) {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, canvas.width, canvas.height);
        }
      };
      current.frame = requestAnimationFrame(tick);
    },
  }));

  return <canvas ref={canvasRef} className="leaf-drops" aria-hidden="true" />;
});
