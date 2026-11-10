import { useEffect, useRef } from "react";
import { drawMaple, seeded } from "../lib/maple.js";

// Leaves drifting down behind the title screen, endlessly, in many layers
// of depth: lots of small, soft, faint ones far back, fewer big ones near.
// Once it's clicked (`stopping`), no new ones start; the far ones fade
// away with the sky, and the near ones carry on falling over the page
// until each has dropped out of sight. Then `onDone` is called.
//
// Each is a maple leaf with a fractal-toothed edge and branching veins (see
// lib/maple.js), and every one is its own: its own seed for the shape and
// its own autumn colour (gold through orange and red to brown). A leaf's
// sprites (front, and a darker back) are drawn when it appears; one that
// falls off the bottom comes back as a new leaf.
//
// The fall looks three-dimensional: each leaf sits at a depth (far ones
// are smaller, slower, fainter and soft), drifts side to side, spins, and
// tumbles over its long axis, showing its narrow edge and then its darker
// back as it turns.

const spriteSize = 160; // drawn at this size, scaled per leaf
// Leaves farther back than this fade out when the title goes; nearer ones
// fall the rest of the way.
const farFade = 0.6;

function drawLeafSprite(random, color, back) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = spriteSize;
  const ctx = canvas.getContext("2d");
  const pad = 8;
  const scale = spriteSize - pad * 2;
  ctx.setTransform(scale, 0, 0, scale, pad, pad);
  drawMaple(ctx, random, { color, back, veinColor: back ? undefined : "rgba(70, 25, 5, 0.4)" });
  return canvas;
}

// A softened copy, for the farthest leaves.
function blurred(sprite, amount) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = spriteSize;
  const ctx = canvas.getContext("2d");
  ctx.filter = `blur(${amount}px)`;
  ctx.drawImage(sprite, 0, 0);
  return canvas;
}

// An autumn colour of its own: mostly orange-browns and russets, now and
// then a deep red or a dry brown.
function fallColor(random) {
  const pick = random();
  if (pick < 0.12) return `hsl(${Math.round(random() * 8)} ${Math.round(60 + random() * 20)}% ${Math.round(30 + random() * 10)}%)`;
  if (pick < 0.24) return `hsl(${Math.round(20 + random() * 12)} ${Math.round(30 + random() * 20)}% ${Math.round(28 + random() * 10)}%)`;
  return `hsl(${Math.round(14 + random() * 26)} ${Math.round(45 + random() * 25)}% ${Math.round(34 + random() * 14)}%)`;
}

// `z` is its depth (1 nearest); a new leaf replacing one that fell keeps
// the old one's depth, so the drawing order (far to near) holds.
function makeLeaf(random, width, height, anywhere, z = 0.06 + 0.94 * random() ** 1.7) {
  const size = 12 + 98 * z;
  // The same seed for front and back, so both sides have the same edge.
  const seed = Math.floor(random() * 2 ** 31);
  const color = fallColor(random);
  const front = drawLeafSprite(seeded(seed), color, false);
  const back = drawLeafSprite(seeded(seed), color, true);
  // The farther back, the softer.
  const blur = z < 0.25 ? 5 : z < 0.45 ? 3 : z < 0.6 ? 1.5 : 0;
  return {
    front: blur ? blurred(front, blur) : front,
    back: blur ? blurred(back, blur) : back,
    fade: 1,
    z,
    size,
    x: random() * width,
    y: anywhere ? random() * height : -size - random() * height * 0.3,
    fall: 10 + 60 * z, // px per second
    sway: (8 + 70 * z) * (0.6 + random() * 0.8),
    swayRate: 0.12 + random() * 0.3,
    phase: random() * Math.PI * 2,
    spin: (random() - 0.5) * 1.1,
    angle: random() * Math.PI * 2,
    tumble: 0.5 + random() * 1.4,
    flip: random() * Math.PI * 2,
  };
}

export function FallingLeaves({ stopping = false, onDone }) {
  const canvasRef = useRef(null);
  const stoppingRef = useRef(stopping);
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    stoppingRef.current = stopping;
    onDoneRef.current = onDone;
  });
  // With reduced motion the leaves are a still picture: they simply go.
  useEffect(() => {
    if (stopping && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) onDone?.();
  }, [stopping, onDone]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return undefined;
    const ctx = canvas.getContext("2d");
    const random = Math.random;
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    let width = 0;
    let height = 0;
    let ratio = 1;
    let leaves = [];
    let frame = 0;
    let last = performance.now();

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      ratio = Math.min(2, window.devicePixelRatio || 1);
      width = rect.width;
      height = rect.height;
      canvas.width = Math.round(width * ratio);
      canvas.height = Math.round(height * ratio);
      const count = Math.round(Math.min(110, Math.max(30, (width * height) / 13000)));
      leaves = Array.from({ length: count }, () => makeLeaf(random, width, height, true)).sort((a, b) => a.z - b.z);
    };

    const draw = (time, dt) => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      leaves.forEach((leaf, index) => {
        if (!leaf) return;
        // When the title goes, everything but the near layers fades out,
        // quickly (0.25 s), before the page starts to fade in.
        if (stoppingRef.current && leaf.z < farFade && dt) {
          leaf.fade -= dt / 0.25;
          if (leaf.fade <= 0) {
            leaves[index] = null;
            return;
          }
        }
        if (dt) {
          leaf.y += leaf.fall * dt;
          leaf.angle += leaf.spin * dt;
          leaf.flip += leaf.tumble * dt;
          // Off the bottom: a new leaf at the top, at the same depth, or,
          // once stopping, none.
          if (leaf.y > height + leaf.size) leaves[index] = stoppingRef.current ? null : makeLeaf(random, width, height, false, leaf.z);
        }
        // Side to side as it falls, tilting into each swing.
        const swing = Math.sin(time * leaf.swayRate * Math.PI * 2 + leaf.phase);
        const x = leaf.x + swing * leaf.sway;
        const turn = Math.cos(leaf.flip); // -1..1: which side faces us, and how squashed
        const sprite = turn >= 0 ? leaf.front : leaf.back;
        // The near leaves (the ones that stay and fall over the page) are
        // solid; only the far layers are faint, more so the farther back.
        ctx.globalAlpha = leaf.z >= farFade ? 1 : (0.22 + 0.73 * leaf.z) * (0.6 + 0.4 * Math.abs(turn)) * leaf.fade;
        const angle = leaf.angle + swing * 0.5;
        const cos = Math.cos(angle) * ratio;
        const sin = Math.sin(angle) * ratio;
        // Rotate, then squash across the leaf by the tumble (never quite
        // flat, so it reads as a thin edge rather than vanishing).
        const across = Math.max(0.08, Math.abs(turn));
        ctx.setTransform(cos * across, sin * across, -sin, cos, x * ratio, leaf.y * ratio);
        const s = leaf.size;
        ctx.drawImage(sprite, -s / 2, -s / 2, s, s);
      });
      ctx.globalAlpha = 1;
      leaves = leaves.filter(Boolean);
    };

    let culled = false;
    const tick = (now) => {
      // At the click, leaves not yet on screen (still above the top, about
      // to drift in) are dropped: only the ones you could see carry on.
      if (stoppingRef.current && !culled) {
        culled = true;
        leaves = leaves.filter((leaf) => leaf && leaf.y + leaf.size / 2 > 0);
      }
      if (!stoppingRef.current) culled = false;
      if (stoppingRef.current && leaves.length === 0) {
        onDoneRef.current?.();
        return;
      }
      frame = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      draw(now / 1000, dt);
    };

    resize();
    if (still) draw(0, 0);
    else frame = requestAnimationFrame(tick);
    const observer = new ResizeObserver(() => {
      if (stoppingRef.current) return;
      resize();
      if (still) draw(0, 0);
    });
    observer.observe(canvas);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  return <canvas ref={canvasRef} className="falling-leaves" aria-hidden="true" />;
}
