import { useEffect, useRef } from "react";
import { detectPeriod } from "../lib/dsp.js";
import { pointsToPath, ribbonFaces } from "../lib/shapes.js";

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

const flatScopePath = "M 0,110 L 720,110";
const flatScopePoints = [
  { x: 0, y: 110 },
  { x: 720, y: 110 },
];
const scopePoints = 280;
const scopeCycles = 1;
const scopeFreeRunSamples = 2048;
// The trace is drawn as a ribbon pushed back by this much (see ribbonFaces).
const depthX = 12;
const depthY = -9;

// Draws the output waveform and publishes a smoothed output level as the
// --level CSS variable (0..1) so the rest of the page can react to sound.
// When the signal repeats, the trace is locked to the repeating portion:
// it starts on a rising zero crossing and shows exactly one cycle.
// `getLimiting` returns the master limiter's gain reduction in dB (<= 0).
export function Oscilloscope({ analyserRef, getLimiting }) {
  const glowPathRef = useRef(null);
  const tracePathRef = useRef(null);
  const backPathRef = useRef(null);
  const faceRefs = useRef([]);
  const readoutRef = useRef(null);
  const meterFillRef = useRef(null);
  const meterTextRef = useRef(null);
  const limitRef = useRef(null);

  useEffect(() => {
    let frameId;
    let data;
    let level = 0;
    let lockedPeriod = 0;
    let peakHold = 0;
    const root = document.documentElement;

    function draw() {
      const analyser = analyserRef.current;
      let path = flatScopePath;
      let tracePoints = flatScopePoints;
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
        let peak = 0;
        for (let i = recentStart; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
        // Peak meter: jumps up, falls back at about 20 dB per second.
        peakHold = Math.max(peak, peakHold * 0.962);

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

        tracePoints = [];
        for (let i = 0; i <= scopePoints; i++) {
          const position = start + (i / scopePoints) * span;
          const index = Math.floor(position);
          const fraction = position - index;
          const sample = data[index] + ((data[Math.min(index + 1, data.length - 1)] ?? 0) - data[index]) * fraction;
          tracePoints.push({ x: (i / scopePoints) * 720, y: clamp(110 - sample * 86, 4, 216) });
        }

        path = pointsToPath(tracePoints);
      }

      // Fast attack, slower release so the glow breathes rather than flickers.
      const target = clamp(rms * 1.6, 0, 1);
      level += (target - level) * (target > level ? 0.35 : 0.06);
      root.style.setProperty("--level", level.toFixed(3));

      glowPathRef.current?.setAttribute("d", path);
      tracePathRef.current?.setAttribute("d", path);
      backPathRef.current?.setAttribute("d", pointsToPath(tracePoints, depthX, depthY));
      ribbonFaces(tracePoints, depthX, depthY).forEach((d, i) => faceRefs.current[i]?.setAttribute("d", d));
      if (readoutRef.current && readoutRef.current.textContent !== readout) readoutRef.current.textContent = readout;
      const peakDb = peakHold > 1e-5 ? 20 * Math.log10(peakHold) : -Infinity;
      if (meterFillRef.current) meterFillRef.current.style.width = `${clamp((peakDb + 48) / 48, 0, 1) * 100}%`;
      if (meterTextRef.current) {
        const text = Number.isFinite(peakDb) && peakDb > -60 ? `${peakDb.toFixed(1)} dB` : "−∞ dB";
        if (meterTextRef.current.textContent !== text) meterTextRef.current.textContent = text;
      }
      limitRef.current?.classList.toggle("on", (getLimiting?.() ?? 0) < -1);
      frameId = requestAnimationFrame(draw);
    }

    frameId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frameId);
      root.style.removeProperty("--level");
    };
  }, [analyserRef, getLimiting]);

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
      <div className="scope-meter" title="Output peak level. LIMIT lights when the master limiter is turning the sound down to stop clipping.">
        <div className="scope-meter-bar">
          <div ref={meterFillRef} className="scope-meter-fill" />
        </div>
        <span ref={meterTextRef} className="scope-meter-text">−∞ dB</span>
        <span ref={limitRef} className="scope-limit">LIMIT</span>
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
          <g className="ribbon">
            <path ref={backPathRef} className="ribbon-back" d="" />
            {[0, 1, 2, 3].map((shade) => (
              <path key={shade} ref={(node) => (faceRefs.current[shade] = node)} className={`ribbon-face shade-${shade}`} d="" />
            ))}
          </g>
          <path ref={glowPathRef} d={flatScopePath} className="wave-path glow-path" />
          <path ref={tracePathRef} d={flatScopePath} className="wave-path" />
        </svg>
      </div>
    </div>
  );
}
