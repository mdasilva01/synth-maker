import { useEffect, useRef } from "react";
import { detectPeriod } from "../lib/dsp.js";
import { pointsToPath } from "../lib/shapes.js";

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

const scopeFreeRunSamples = 2048;
// Each repeating cycle is drawn about this many times as wide as the scope
// is tall, so a wider scope shows more cycles instead of stretching one.
const cycleAspect = 1.1;
const maxCycles = 8;

// The trace's colors run along this scale, moss -> leaf -> sunlit amber.
const pitchColors = [
  [63, 143, 90],
  [143, 220, 138],
  [207, 232, 111],
  [240, 182, 90],
];
const lowHz = 55;
const highHz = 1760;

function colorAt(t) {
  const position = clamp(t, 0, 1) * (pitchColors.length - 1);
  const index = Math.min(pitchColors.length - 2, Math.floor(position));
  const f = position - index;
  const [a, b] = [pitchColors[index], pitchColors[index + 1]];
  return `rgb(${a.map((value, i) => Math.round(value + (b[i] - value) * f)).join(",")})`;
}

// Draws the output waveform, nothing else, and publishes a smoothed output
// level as the --level CSS variable (0..1) so the page can react to sound.
// When the signal repeats, the trace is locked to the repeating portion:
// it starts on a rising zero crossing and shows exactly one cycle. Its
// gradient slides along the moss-to-amber scale with the pitch: low notes
// run moss into leaf, high notes leaf into amber.
export function Oscilloscope({ analyserRef }) {
  const glowPathRef = useRef(null);
  const tracePathRef = useRef(null);
  const stopRefs = useRef([]);
  const svgRef = useRef(null);
  const gradientRef = useRef(null);

  useEffect(() => {
    let frameId;
    let data;
    let level = 0;
    let lockedPeriod = 0;
    let pitch = 0.4; // where the gradient sits on the color scale (0..1)
    // Smoothing for sudden period changes (new notes, glides, moments with
    // no clear period): the window length eases toward its target on a log
    // scale, and each point moves partway toward its new value per frame.
    let shownSpan = 0;
    let shownSamples = null;
    // A coarse copy of the last drawn window, for choosing the trigger point.
    const matchPoints = 64;
    let lastShape = null;
    const root = document.documentElement;
    // Drawn in the scope's real pixels (the viewBox follows its size), so the
    // wave is never stretched or squashed to fit.
    const size = { width: 720, height: 220 };
    const observer = new ResizeObserver(([entry]) => {
      size.width = Math.max(1, entry.contentRect.width);
      size.height = Math.max(1, entry.contentRect.height);
      svgRef.current?.setAttribute("viewBox", `0 0 ${size.width} ${size.height}`);
      gradientRef.current?.setAttribute("x2", String(size.width));
    });
    if (svgRef.current) observer.observe(svgRef.current);

    function draw() {
      const analyser = analyserRef.current;
      const { width, height } = size;
      let path = `M0 ${height / 2} L${width} ${height / 2}`;
      let rms = 0;
      let pitchHz = 0;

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

        const cycles = clamp(Math.round(width / (height * cycleAspect)), 1, maxCycles);
        if (lockedPeriod && lockedPeriod * (cycles + 1) < data.length) {
          // Show the newest complete cycles, starting on a rising zero crossing.
          span = lockedPeriod * cycles;
          const searchFrom = Math.floor(data.length - 1 - span - lockedPeriod);
          // Waves with several zero crossings per cycle (and noise) would
          // trigger on a different one each frame, so the cycle jumped about.
          // Of the rising crossings in one period, take the one whose window
          // best matches the last frame.
          const shapeAt = (from) => {
            const shape = new Float32Array(matchPoints);
            for (let k = 0; k < matchPoints; k++) shape[k] = data[Math.min(data.length - 1, Math.round(from + (k / (matchPoints - 1)) * span))];
            return shape;
          };
          start = searchFrom;
          let bestScore = Infinity;
          for (let i = searchFrom + 1; i < searchFrom + lockedPeriod; i++) {
            if (!(data[i - 1] < 0 && data[i] >= 0)) continue;
            if (!lastShape) {
              start = i;
              break;
            }
            let score = 0;
            for (let k = 0; k < matchPoints; k++) score += Math.abs(data[Math.min(data.length - 1, Math.round(i + (k / (matchPoints - 1)) * span))] - lastShape[k]);
            if (score < bestScore) {
              bestScore = score;
              start = i;
            }
          }
          lastShape = shapeAt(start);
          pitchHz = sampleRate / lockedPeriod;
        } else {
          lastShape = null;
        }

        shownSpan = shownSpan > 0 ? shownSpan * (span / shownSpan) ** 0.35 : span;
        const drawSpan = Math.min(shownSpan, data.length - 2);
        const drawStart = clamp(start, 0, data.length - 2 - drawSpan);

        // About one point per 2 px, the full height at +-1.
        const pointCount = Math.max(64, Math.round(width / 2));
        if (!shownSamples || shownSamples.length !== pointCount + 1) shownSamples = null;
        const nextSamples = new Float32Array(pointCount + 1);
        const tracePoints = [];
        for (let i = 0; i <= pointCount; i++) {
          const position = drawStart + (i / pointCount) * drawSpan;
          const index = Math.floor(position);
          const fraction = position - index;
          let sample = data[index] + ((data[Math.min(index + 1, data.length - 1)] ?? 0) - data[index]) * fraction;
          if (shownSamples) sample = shownSamples[i] + (sample - shownSamples[i]) * 0.5;
          nextSamples[i] = sample;
          tracePoints.push({ x: (i / pointCount) * width, y: clamp(height / 2 - sample * height * 0.45, 2, height - 2) });
        }
        shownSamples = nextSamples;

        path = pointsToPath(tracePoints);
      }

      // Fast attack, slower release so the glow breathes rather than flickers;
      // kept gentle so a loud note doesn't flood the page.
      const target = clamp(rms * 0.8, 0, 1);
      level += (target - level) * (target > level ? 0.35 : 0.06);
      root.style.setProperty("--level", level.toFixed(3));

      glowPathRef.current?.setAttribute("d", path);
      tracePathRef.current?.setAttribute("d", path);
      if (pitchHz) {
        const target = Math.log2(pitchHz / lowHz) / Math.log2(highHz / lowHz);
        pitch += (clamp(target, 0, 1) - pitch) * 0.12;
      }
      [pitch - 0.3, pitch, pitch + 0.3].forEach((t, i) => stopRefs.current[i]?.setAttribute("stop-color", colorAt(t)));
      frameId = requestAnimationFrame(draw);
    }

    frameId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frameId);
      observer.disconnect();
      root.style.removeProperty("--level");
    };
  }, [analyserRef]);

  return (
    <div className="scope" aria-label="Output waveform" role="img">
      <div className="scope-screen">
        <svg ref={svgRef} viewBox="0 0 720 220" className="wave-svg">
          <defs>
            {/* In the scope's own units: a gradient sized to the trace's box
                would vanish on a flat line, whose box has no height. */}
            <linearGradient ref={gradientRef} id="scope-trace" gradientUnits="userSpaceOnUse" x1="0" x2="720" y1="0" y2="0">
              {[0, 50, 100].map((offset, i) => (
                <stop key={offset} ref={(node) => (stopRefs.current[i] = node)} offset={`${offset}%`} stopColor={colorAt(0.1 + i * 0.3)} />
              ))}
            </linearGradient>
          </defs>

          <path ref={glowPathRef} d="" className="wave-path glow-path" />
          <path ref={tracePathRef} d="" className="wave-path" />
        </svg>
      </div>
    </div>
  );
}
