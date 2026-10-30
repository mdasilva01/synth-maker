import { useEffect, useRef } from "react";
import { detectPeriod } from "../lib/dsp.js";

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

const flatScopePath = "M 0,110 L 720,110";
const scopePoints = 280;
const scopeCycles = 1;
const scopeFreeRunSamples = 2048;
// Older traces drawn behind the live one, stepped back into the screen.
const trailCount = 4;
const trailEvery = 4; // frames between trail snapshots

// Draws the output waveform and publishes a smoothed output level as the
// --level CSS variable (0..1) so the rest of the page can react to sound.
// When the signal repeats, the trace is locked to the repeating portion:
// it starts on a rising zero crossing and shows exactly one cycle.
export function Oscilloscope({ analyserRef }) {
  const glowPathRef = useRef(null);
  const tracePathRef = useRef(null);
  const trailRefs = useRef([]);
  const readoutRef = useRef(null);

  useEffect(() => {
    let frameId;
    let data;
    let level = 0;
    let lockedPeriod = 0;
    let frameCount = 0;
    const trail = [];
    const root = document.documentElement;

    function draw() {
      const analyser = analyserRef.current;
      let path = flatScopePath;
      let rms = 0;
      let readout = "";

      if (analyser) {
        if (!data || data.length !== analyser.fftSize) data = new Float32Array(analyser.fftSize);
        analyser.getFloatTimeDomainData(data);

        // Level and the free-running view use only the most recent samples.
        const recentStart = data.length - scopeFreeRunSamples;
        let sumSquares = 0;
        for (let i = recentStart; i < data.length; i++) sumSquares += data[i] * data[i];
        rms = Math.sqrt(sumSquares / scopeFreeRunSamples);

        const sampleRate = analyser.context.sampleRate;
        const period = detectPeriod(data, sampleRate);
        // Hold the previous period through small wobbles so the trace stays still.
        if (period && (!lockedPeriod || Math.abs(period - lockedPeriod) / lockedPeriod > 0.03)) lockedPeriod = period;
        if (!period) lockedPeriod = 0;

        let start = recentStart;
        let span = scopeFreeRunSamples - 1;

        if (lockedPeriod && lockedPeriod * (scopeCycles + 1) < data.length) {
          // Show the newest complete cycles, starting on a rising zero crossing.
          span = lockedPeriod * scopeCycles;
          const searchFrom = Math.floor(data.length - 1 - span - lockedPeriod);
          start = searchFrom;
          for (let i = searchFrom + 1; i < searchFrom + lockedPeriod; i++) {
            if (data[i - 1] < 0 && data[i] >= 0) {
              start = i;
              break;
            }
          }
          readout = `${Math.round(sampleRate / lockedPeriod)} Hz · 1 cycle`;
        }

        const points = [];
        for (let i = 0; i <= scopePoints; i++) {
          const position = start + (i / scopePoints) * span;
          const index = Math.floor(position);
          const fraction = position - index;
          const sample = data[index] + ((data[Math.min(index + 1, data.length - 1)] ?? 0) - data[index]) * fraction;
          points.push(`${((i / scopePoints) * 720).toFixed(1)},${clamp(110 - sample * 86, 4, 216).toFixed(1)}`);
        }

        path = `M ${points.join(" L ")}`;
      }

      // Fast attack, slower release so the glow breathes rather than flickers.
      const target = clamp(rms * 1.6, 0, 1);
      level += (target - level) * (target > level ? 0.35 : 0.06);
      root.style.setProperty("--level", level.toFixed(3));

      glowPathRef.current?.setAttribute("d", path);
      tracePathRef.current?.setAttribute("d", path);
      frameCount++;
      if (frameCount % trailEvery === 0) {
        trail.unshift(path);
        trail.length = Math.min(trail.length, trailCount);
        trail.forEach((d, i) => trailRefs.current[i]?.setAttribute("d", d));
      }
      if (readoutRef.current && readoutRef.current.textContent !== readout) readoutRef.current.textContent = readout;
      frameId = requestAnimationFrame(draw);
    }

    frameId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frameId);
      root.style.removeProperty("--level");
    };
  }, [analyserRef]);

  return (
    <div className="scope">
      <div className="scope-topbar">
        <div className="scope-lights">
          <span />
          <span />
          <span />
        </div>
        <span ref={readoutRef} className="scope-readout" />
        <div className="scope-label">OSCILLOSCOPE · AUDIO OUTPUT</div>
      </div>

      <div className="scope-screen">
        <svg viewBox="0 0 720 220" preserveAspectRatio="none" className="wave-svg">
          <defs>
            <linearGradient id="scope-trace" x1="0" x2="1" y1="0" y2="0">
              <stop offset="0%" stopColor="#7cff6b" />
              <stop offset="55%" stopColor="#69e6ff" />
              <stop offset="100%" stopColor="#ff5fd2" />
            </linearGradient>
          </defs>

          {[1, 2, 3, 4, 5].map((line) => (
            <line key={`v-${line}`} x1={(line / 6) * 720} x2={(line / 6) * 720} y1="0" y2="220" className="scope-grid" />
          ))}
          {[1, 3].map((line) => (
            <line key={`h-${line}`} x1="0" x2="720" y1={(line / 4) * 220} y2={(line / 4) * 220} className="scope-grid" />
          ))}

          <line x1="0" x2="720" y1="110" y2="110" className="axis" />
          {Array.from({ length: trailCount }, (_, i) => (
            <path
              key={i}
              ref={(node) => (trailRefs.current[i] = node)}
              d={flatScopePath}
              className="wave-path trail-path"
              transform={`translate(${(i + 1) * 9} ${-(i + 1) * 7})`}
              style={{ opacity: 0.32 - i * 0.07 }}
            />
          ))}
          <path ref={glowPathRef} d={flatScopePath} className="wave-path glow-path" />
          <path ref={tracePathRef} d={flatScopePath} className="wave-path" />
        </svg>
      </div>
    </div>
  );
}
