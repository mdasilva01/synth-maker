import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { scopeTrace } from "../lib/scopeTrace.js";
import { currentLookColors } from "../lib/looks.js";

// Lightning among the header's trees, in the shape of the sound: the
// scope's current wave, turned on its side, runs down from the top of the
// header as the bolt, somewhere in the middle third, with a glow lighting
// the sky around it. It sits between the tree layers (LeafyWaves'
// children): the nearest trees stand in front of it.
//
// App calls `strike(key)` when the key's root note starts and
// `release(key)` when that note ends (`key`: the note's voice). It flashes
// in, and while the note is held it stays, its shape following the scope
// frame by frame; once no root note is held it fades out. A tap flashes
// once. It shows nothing while the scope shows a flat line, and is skipped
// if the system asks for reduced motion. Nothing is drawn between strikes.

// A moment after the note starts, so the scope already shows its wave.
const waveDelayMs = 90;
const flatPeak = 0.04;
// Redraws while held, at most this often (the scope itself runs faster).
const frameMs = 33;
// How bright it stays while held, after the flash.
const heldOpacity = 0.85;

// Where the bolt goes, chosen once per strike: somewhere in the middle
// third, its swing and lean kept inside it.
function chooseBolt(box) {
  const third = box.width / 3;
  const reach = Math.min(30, third * 0.12);
  const length = box.height * (0.55 + Math.random() * 0.35);
  const lean = (Math.random() - 0.5) * Math.min(0.35, (third * 0.3) / length);
  const margin = reach + Math.abs(lean) * length;
  const x0 = third + margin + Math.random() * Math.max(0, third - margin * 2);
  return { x0, length, lean, reach };
}

// Draws the bolt in the scope's current shape. False on a flat line.
function drawBolt(canvas, bolt, box) {
  const ctx = canvas.getContext("2d");
  const ratio = window.devicePixelRatio || 1;
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, box.width, box.height);
  const samples = scopeTrace.samples;
  if (!samples || scopeTrace.peak < flatPeak) return false;

  const { x0, length, lean, reach } = bolt;
  // Colours from the look (lib/looks.js).
  const { core, halo, sky } = currentLookColors().lightning;
  // Quiet waves still swing a little; loud ones no wider than `reach`.
  const swing = reach / Math.max(scopeTrace.peak, 0.2);
  const points = [];
  const step = Math.max(1, Math.floor(samples.length / 90));
  for (let i = 0; i < samples.length; i += step) {
    const t = i / (samples.length - 1);
    points.push([x0 + lean * t * length + samples[i] * swing, t * length]);
  }

  // The sky lit around the bolt.
  const glow = ctx.createRadialGradient(x0, length * 0.4, 0, x0, length * 0.4, length * 0.9);
  glow.addColorStop(0, `rgba(${sky}, 0.3)`);
  glow.addColorStop(1, `rgba(${sky}, 0)`);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, box.width, box.height);

  // The bolt: a soft wide stroke under a thin bright core, thinning as it
  // goes down.
  const stroke = (width, color, blur) => {
    ctx.shadowColor = `rgba(${halo}, 1)`;
    ctx.shadowBlur = blur;
    ctx.strokeStyle = color;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (let i = 1; i < points.length; i++) {
      ctx.lineWidth = width * (1 - (i / points.length) * 0.65);
      ctx.beginPath();
      ctx.moveTo(...points[i - 1]);
      ctx.lineTo(...points[i]);
      ctx.stroke();
    }
  };
  stroke(6, `rgba(${halo}, 0.6)`, 20);
  stroke(2, `rgba(${core}, 1)`, 8);
  ctx.shadowBlur = 0;
  return true;
}

export const Lightning = forwardRef(function Lightning(_, ref) {
  const canvasRef = useRef(null);
  // Everything about the current strike, kept outside React state: it
  // changes every frame.
  const live = useRef({ held: new Set(), bolt: null, box: null, frame: 0, last: 0, fading: null });

  useEffect(() => {
    const state = live.current;
    return () => cancelAnimationFrame(state.frame);
  }, []);

  useImperativeHandle(ref, () => {
    const state = live.current;

    const stopLoop = () => {
      cancelAnimationFrame(state.frame);
      state.frame = 0;
    };

    // While held: redraw from the scope every frame or two.
    const loop = (now) => {
      state.frame = requestAnimationFrame(loop);
      if (now - state.last < frameMs || !state.bolt) return;
      state.last = now;
      drawBolt(canvasRef.current, state.bolt, state.box);
    };

    const fadeOut = () => {
      const canvas = canvasRef.current;
      if (!canvas || !state.bolt) return;
      const from = getComputedStyle(canvas).opacity;
      canvas.getAnimations().forEach((animation) => animation.cancel());
      const fade = canvas.animate([{ opacity: from }, { opacity: 0 }], { duration: 380, easing: "ease-in", fill: "forwards" });
      state.fading = fade;
      fade.onfinish = () => {
        if (state.fading !== fade) return;
        stopLoop();
        state.bolt = null;
        state.fading = null;
      };
    };

    return {
      strike(key) {
        const canvas = canvasRef.current;
        if (!canvas || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
        state.held.add(key);
        setTimeout(() => {
          // A root note already holding the bolt keeps its place; a new
          // strike re-flashes it there.
          if (!state.bolt) {
            const box = (canvas.closest(".topbar-backdrop") ?? canvas.parentElement).getBoundingClientRect();
            const ratio = window.devicePixelRatio || 1;
            canvas.style.height = `${box.height}px`;
            canvas.width = Math.round(box.width * ratio);
            canvas.height = Math.round(box.height * ratio);
            state.box = box;
            state.bolt = chooseBolt(box);
          }
          state.fading = null;
          // A flat line: no strike.
          if (!drawBolt(canvas, state.bolt, state.box)) {
            if (!state.held.size) state.bolt = null;
            return;
          }
          canvas.getAnimations().forEach((animation) => animation.cancel());
          const stays = state.held.size > 0;
          // A flash, a dip, a second flash, then it holds (or, for a tap, goes).
          canvas.animate(
            [
              { opacity: 0 },
              { opacity: 1, offset: 0.06 },
              { opacity: 0.3, offset: 0.2 },
              { opacity: 1, offset: 0.3 },
              { opacity: stays ? heldOpacity : 0, offset: 1 },
            ],
            { duration: stays ? 450 : 700, easing: "ease-out", fill: "forwards" }
          );
          if (stays) {
            if (!state.frame) state.frame = requestAnimationFrame(loop);
          } else {
            state.bolt = null;
          }
        }, waveDelayMs);
      },
      release(key) {
        if (!state.held.delete(key) || state.held.size) return;
        fadeOut();
      },
      // Every root note stops at once (the sound was switched).
      releaseAll() {
        if (!state.held.size) return;
        state.held.clear();
        fadeOut();
      },
    };
  }, []);

  return <canvas ref={canvasRef} className="lightning" aria-hidden="true" />;
});
