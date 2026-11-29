import { useEffect, useRef, useState } from "react";
import { detectPeriod } from "../lib/dsp.js";
import { smoothPointsToPath } from "../lib/shapes.js";
import { scopeTrace } from "../lib/scopeTrace.js";
import { currentLookColors } from "../lib/looks.js";
import { clamp } from "../lib/helpers.js";

const scopeFreeRunSamples = 2048;
// Each repeating cycle is drawn about this many times as wide as the scope
// is tall, so a wider scope shows more cycles instead of stretching one.
const cycleAspect = 1.1;
const maxCycles = 8;

// The trace's colors run along this scale, ember -> orange -> gold.
// The trace's colour scale comes from the look (lib/looks.js).
const pitchColors = () => currentLookColors().trace;
const lowHz = 55;
const highHz = 1760;

function colorAt(t) {
  const colors = pitchColors();
  const position = clamp(t, 0, 1) * (colors.length - 1);
  const index = Math.min(colors.length - 2, Math.floor(position));
  const f = position - index;
  const [a, b] = [colors[index], colors[index + 1]];
  return `rgb(${a.map((value, i) => Math.round(value + (b[i] - value) * f)).join(",")})`;
}

// Draws the output waveform, nothing else, and publishes a smoothed output
// level as the --level CSS variable (0..1), and the pitch as --pitch (0 low
// to 1 high), so the page can react to sound.
// When the signal repeats, the trace is locked to the repeating portion:
// it starts on a rising zero crossing and shows exactly one cycle. Its
// gradient slides along the ember-to-gold scale with the pitch: low notes
// run ember into orange, high notes orange into gold.
// `on`: the screen is lit. It zaps on like an old TV, from a bright point
// in the middle that snaps out to a line and opens to the picture, and
// switched off it does the same backwards: the picture squeezes to a line,
// the line to a point in the middle, and the point fades (App.css). The
// power light on the bezel shows which.
const switchOffMs = 450;

// The page's sound-driven CSS variables are only rewritten when they move by
// at least this much: every write restyles everything that reads them.
const levelStep = 0.004;
const pitchStep = 0.003;

// The "hot" light: on while the output limiter is pulling the level down by
// more than this, and held a moment so short peaks still show.
const hotReductionDb = -1.5;
const hotHoldMs = 300;

// `onToggle`: the power button on the bezel was pressed.
// `getHeldNotes()`: { count, lowestHz } of the notes being held, so chords
// and pitchless sounds stay zoomed to the played note.
// `getLimiter()`: the output limiter, for the hot light.
export function Oscilloscope({ analyserRef, getHeldNotes, getLimiter, on = true, onToggle }) {
  // Read inside the drawing loop, which starts once.
  const getHeldNotesRef = useRef(getHeldNotes);
  const getLimiterRef = useRef(getLimiter);
  useEffect(() => {
    getHeldNotesRef.current = getHeldNotes;
    getLimiterRef.current = getLimiter;
  });
  // Toggled from the drawing loop, so on an element React leaves alone.
  const hotRef = useRef(null);
  // Switching off plays for a moment before the screen is dark.
  const [wasOn, setWasOn] = useState(on);
  const [switchingOff, setSwitchingOff] = useState(false);
  if (wasOn !== on) {
    setWasOn(on);
    setSwitchingOff(!on);
  }
  useEffect(() => {
    if (!switchingOff) return undefined;
    const timer = setTimeout(() => setSwitchingOff(false), switchOffMs);
    return () => clearTimeout(timer);
  }, [switchingOff]);
  const glowPathRef = useRef(null);
  const tracePathRef = useRef(null);
  const stopRefs = useRef([]);
  const svgRef = useRef(null);
  const gradientRef = useRef(null);
  // Whether the trace is showing (on, or playing its switch-off). While it is
  // dark the wave is still measured, for the lightning and the page's glow,
  // but not drawn.
  const showingRef = useRef(on || switchingOff);
  useEffect(() => {
    showingRef.current = on || switchingOff;
  }, [on, switchingOff]);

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
    // What was last written, so unchanged values are not written again.
    let drawnPath = "";
    let writtenLevel = -1;
    let writtenPitch = -1;
    let coloredFor = null; // the look (and pitch) the gradient was last colored for
    let hotUntil = 0;
    let hotShown = false;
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
      const showing = showingRef.current;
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
        // A chord repeats only over a long, shifting span, so the detected
        // period jumps about; while several notes are held the view follows
        // the lowest of them instead. A single note goes by what is heard
        // (its oscillators may sit an octave or more away from the key).
        const held = getHeldNotesRef.current?.() ?? { count: 0, lowestHz: 0 };
        const notePeriod = held.lowestHz ? sampleRate / held.lowestHz : 0;
        const period = held.count > 1 ? notePeriod : detectPeriod(data, sampleRate);
        // Hold the previous period through small wobbles so the trace stays still.
        if (period && (!lockedPeriod || Math.abs(period - lockedPeriod) / lockedPeriod > 0.03)) lockedPeriod = period;
        // With no clear pitch (noise, a dense sound), stay zoomed to the note
        // being played. In silence keep the last period, so the next note
        // starts from there instead of from the zoomed-out free-running
        // view. Only an unpitched sound with no note held lets it go.
        if (!period && rms > 0.003) lockedPeriod = notePeriod;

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
        // Both ends sit on the centre line: over the outer edge the
        // trace eases (raised cosine) from the wave into the middle, so the
        // ends stay put whatever the wave does there. About 1.5% each side.
        const edgePoints = Math.max(3, Math.round(pointCount * 0.015));
        const edgeWeight = (i) => {
          const fromEdge = Math.min(i, pointCount - i);
          return fromEdge >= edgePoints ? 1 : 0.5 - 0.5 * Math.cos((Math.PI * fromEdge) / edgePoints);
        };
        for (let i = 0; i <= pointCount; i++) {
          const position = drawStart + (i / pointCount) * drawSpan;
          const index = Math.floor(position);
          const fraction = position - index;
          let sample = data[index] + ((data[Math.min(index + 1, data.length - 1)] ?? 0) - data[index]) * fraction;
          if (shownSamples) sample = shownSamples[i] + (sample - shownSamples[i]) * 0.5;
          nextSamples[i] = sample;
          if (showing) tracePoints.push({ x: (i / pointCount) * width, y: clamp(height / 2 - sample * edgeWeight(i) * height * 0.45, 2, height - 2) });
        }
        shownSamples = nextSamples;
        let peak = 0;
        for (let i = 0; i < nextSamples.length; i++) peak = Math.max(peak, Math.abs(nextSamples[i]));
        scopeTrace.samples = nextSamples;
        scopeTrace.peak = peak;

        if (showing) path = smoothPointsToPath(tracePoints);
      }

      // Fast attack, slower release so the glow breathes rather than flickers;
      // kept gentle so a loud note doesn't flood the page.
      const target = clamp(rms * 0.8, 0, 1);
      level += (target - level) * (target > level ? 0.35 : 0.06);
      // Settles to exactly 0 in silence, so the glow goes fully out.
      if (level < 0.001 && target === 0) level = 0;
      if (Math.abs(level - writtenLevel) >= levelStep || (level === 0 && writtenLevel !== 0)) {
        writtenLevel = level;
        root.style.setProperty("--level", level.toFixed(3));
      }

      if (pitchHz) {
        const target = Math.log2(pitchHz / lowHz) / Math.log2(highHz / lowHz);
        pitch += (clamp(target, 0, 1) - pitch) * 0.12;
      }
      const pitchMoved = Math.abs(pitch - writtenPitch) >= pitchStep;
      if (pitchMoved) {
        writtenPitch = pitch;
        root.style.setProperty("--pitch", pitch.toFixed(3));
      }

      // Hot: the limiter is squashing the output (it sums too loud).
      const reduction = getLimiterRef.current?.()?.reduction ?? 0;
      const now = performance.now();
      if (reduction < hotReductionDb) hotUntil = now + hotHoldMs;
      const hot = now < hotUntil;
      if (hot !== hotShown) {
        hotShown = hot;
        hotRef.current?.classList.toggle("is-hot", hot);
      }

      if (showing) {
        // In silence the path is the same flat line frame after frame.
        if (path !== drawnPath) {
          drawnPath = path;
          glowPathRef.current?.setAttribute("d", path);
          tracePathRef.current?.setAttribute("d", path);
        }
        // Recolored when the pitch moves or the look changes.
        const look = currentLookColors();
        if (pitchMoved || coloredFor !== look) {
          coloredFor = look;
          [pitch - 0.3, pitch, pitch + 0.3].forEach((t, i) => stopRefs.current[i]?.setAttribute("stop-color", colorAt(t)));
        }
      } else {
        // Redraw everything when it comes back on.
        drawnPath = "";
        coloredFor = null;
      }
      frameId = requestAnimationFrame(draw);
    }

    frameId = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frameId);
      observer.disconnect();
      root.style.removeProperty("--level");
      root.style.removeProperty("--pitch");
    };
  }, [analyserRef]);

  return (
    <div className={`scope ${on ? "is-on" : ""} ${switchingOff ? "is-switching-off" : ""}`}>
      <span ref={hotRef} className="scope-hot" title="Lit while the output is too loud and the limiter is squashing it" aria-hidden="true" />
      <button type="button" className="scope-power" onClick={onToggle} aria-pressed={on} aria-label={on ? "Turn the scope off" : "Turn the scope on"} title={on ? "Turn the scope off" : "Turn the scope on"}>
        <span />
      </button>
      <div className="scope-screen" aria-label="Output waveform" role="img">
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
