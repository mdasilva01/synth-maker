// Draws spread evenly in how much the sound changes, not in the setting's
// own units.
//
// The step-sensitivity test (data/sweep) measured how much each step along a
// slider changes the sound: in quarters across the whole slider (run
// "main"), then in fifths across the stretch Randomize draws in (run
// "fine"). audibleScales.json (data/sweep/export.mjs) holds, per setting,
// the share of that change reached at each measured point along the slider.
// audibleRand draws a value between low and high with every slice of change
// equally likely; a setting without a scale is drawn evenly. `lean` (-1 to 1)
// tilts the draw toward the high end (positive) or the low end, keeping the
// whole range possible: 0.4 moves the median from half to about 0.66.

import scales from "./audibleScales.json" with { type: "json" };

// Straight lines between points (xs rising): y at x.
function lerp(x, xs, ys) {
  let k = 0;
  while (k < xs.length - 2 && xs[k + 1] < x) k++;
  const span = xs[k + 1] - xs[k];
  return ys[k] + (span > 0 ? (x - xs[k]) / span : 0) * (ys[k + 1] - ys[k]);
}

// Slider position (0 to 1) of a value and back, placed as the sweep placed
// it: log ranges starting at 0 are floored at 1/1000 of their top.
const floorOf = ({ min, max }) => (min > 0 ? min : max / 1000);
const position = (v, s) => (s.log ? Math.log(Math.max(v, floorOf(s)) / floorOf(s)) / Math.log(s.max / floorOf(s)) : (v - s.min) / (s.max - s.min));
const valueAt = (a, s) => (s.log ? floorOf(s) * (s.max / floorOf(s)) ** a : s.min + a * (s.max - s.min));

export function audibleRand(setting, low, high, decimals = 3, lean = 0) {
  const s = scales.settings[setting];
  const [a, b] = [Math.min(low, high), Math.max(low, high)];
  const r = Math.random();
  const u = lean >= 0 ? r ** (1 - lean) : 1 - (1 - r) ** (1 + lean);
  if (!s || !(b > a)) return Number((a + u * (b - a)).toFixed(decimals));
  const [from, to] = [a, b].map((v) => lerp(Math.min(1, Math.max(0, position(v, s))), s.points, s.cum));
  const value = valueAt(lerp(from + u * (to - from), s.cum, s.points), s);
  return Number(Math.min(b, Math.max(a, value)).toFixed(decimals));
}
