import assert from "node:assert/strict";
import test from "node:test";

import { measureAudio } from "./measures.js";

// Test signals: 1.5 s, a note held 1.2 s with a 10 ms fade in and 100 ms out.
const sampleRate = 44100;
const length = sampleRate * 1.5;
const fade = (t) => Math.min(1, t / 0.01) * (t < 1.2 ? 1 : Math.max(0, 1 - (t - 1.2) / 0.1));
const signal = (fn) => Float32Array.from({ length }, (_, i) => fade(i / sampleRate) * fn(i / sampleRate));
const sine = (hz) => (t) => Math.sin(2 * Math.PI * hz * t);
const measure = (x) => measureAudio({ channels: [x], sampleRate, notes: [{ at: 0, hold: 1.2 }], phraseEnd: 1.2, releaseSeconds: 0.1 });
let seed = 1;
const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;

test("a pure tone: brightness on its pitch, clean, smooth, no clicks", () => {
  const m = measure(signal((t) => 0.3 * sine(1000)(t)));
  assert.ok(Math.abs(m.centroid - 1000) < 5, `centroid ${m.centroid}`);
  assert.ok(m.flatness < 0.01);
  assert.equal(m.roughness, 0);
  assert.equal(m.clicks, 0);
  assert.equal(m.hfShare, 0);
});

test("white noise is noisy and bright", () => {
  const m = measure(signal(() => 0.2 * noise()));
  assert.ok(m.flatness > 0.4, `flatness ${m.flatness}`);
  assert.ok(m.centroid > 8000);
  assert.ok(m.hfShare > 0.4);
});

test("a high tone is all high end", () => {
  assert.equal(measure(signal((t) => 0.3 * sine(8000)(t))).hfShare, 1);
});

test("roughness: close partials beat, an octave doesn't", () => {
  const beating = measure(signal((t) => 0.15 * (sine(440)(t) + sine(470)(t)))).roughness;
  const octave = measure(signal((t) => 0.15 * (sine(440)(t) + sine(880)(t)))).roughness;
  // Vassilakis' model gives 0.089 for this pair.
  assert.ok(Math.abs(beating - 0.089) < 0.01, `beating ${beating}`);
  assert.ok(octave < 0.01, `octave ${octave}`);
  // Level doesn't change it.
  const quiet = measure(signal((t) => 0.015 * (sine(440)(t) + sine(470)(t)))).roughness;
  assert.ok(Math.abs(quiet - beating) < 0.005);
});

test("a sudden jump mid-note is a click", () => {
  const x = signal((t) => 0.3 * sine(440)(t));
  x[Math.round(0.6 * sampleRate)] += 0.5;
  assert.equal(measure(x).clicks, 1);
});

test("loudness, envelope and ring-out", () => {
  const loud = measure(signal((t) => 0.3 * sine(1000)(t)));
  const quiet = measure(signal((t) => 0.03 * sine(1000)(t)));
  assert.ok(Math.abs(loud.loudness - quiet.loudness - 20) < 0.5, "a tenth of the level is 20 dB quieter");
  assert.ok(loud.attack <= 0.02);
  assert.ok(loud.ringOut > 0 && loud.ringOut < 0.15, `ringOut ${loud.ringOut}`);
  assert.equal(loud.spectrum.length, 40);
});
