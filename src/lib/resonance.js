// Resonance is 0–100 % on every filter (Filter 1 and 2, the noise filter,
// Tone). Each filter type turns it into its own units here, so the same
// percentage means a similar amount of ring whichever type is chosen:
//
//   lowpass, highpass   a peak of 0–24 dB at the cutoff (Web Audio's Q is dB)
//   bandpass, notch     Q 0.5–20, on a log scale (Web Audio's Q is linear)
//   formant             its bands' Q, 4–29 (native 0–18: Q = 4 + 1.4 × native)
//   comb                feedback 0–0.95 (native 0–18: feedback = native / 19)
//
// "Native" is a value in the type's own units. The engine works in those;
// the randomizer and the drum and FX recipes write theirs that way too and
// convert with resonanceFromNative.

import { clamp } from "./helpers.js";

const bandpassMinQ = 0.5;
const bandpassRange = 40; // 0.5 × 40 = 20

function family(type) {
  if (type === "bandpass" || type === "notch") return "band";
  if (type === "formant" || type === "comb") return "special";
  return "peak";
}

// Percent (0–100) to the type's own units.
export function resonanceToNative(type, percent) {
  const amount = clamp(Number(percent) || 0, 0, 100) / 100;
  const kind = family(type);
  if (kind === "band") return bandpassMinQ * bandpassRange ** amount;
  if (kind === "special") return amount * 18;
  return amount * 24;
}

// The type's own units to percent (0–100).
export function resonanceFromNative(type, native) {
  const value = Number(native) || 0;
  const kind = family(type);
  let amount;
  if (kind === "band") amount = Math.log(Math.max(value, bandpassMinQ) / bandpassMinQ) / Math.log(bandpassRange);
  else if (kind === "special") amount = value / 18;
  else amount = value / 24;
  return clamp(Math.round(amount * 1000) / 10, 0, 100);
}

// How far one percent moves the type's units at `percent` (for routes to
// resonance, which add in the type's units).
export function nativePerPercent(type, percent) {
  const kind = family(type);
  if (kind === "band") return (resonanceToNative(type, percent) * Math.log(bandpassRange)) / 100;
  if (kind === "special") return type === "formant" ? (18 * 1.4) / 100 : 18 / 100;
  return 24 / 100;
}

// The ear guard: the most resonance the rolls give a filter at this cutoff.
// Full resonance up to 2.5 kHz, falling to a gentle peak by 9 kHz, since a
// sharp peak at 5–10 kHz is where ears hurt. In the type's own units.
export function maxNativeResonanceAt(cutoff) {
  return clamp(18 - (15 * Math.log2(Math.max(cutoff, 1) / 2500)) / Math.log2(9000 / 2500), 3, 18);
}

// The ear guard in percent, for a filter type.
export function maxResonanceAt(type, cutoff) {
  return resonanceFromNative(type, maxNativeResonanceAt(cutoff));
}
