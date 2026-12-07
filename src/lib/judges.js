// Judges: scores for a rendered sound's measures (audio/measures.js), for
// picking among candidates with no one listening.
//
// - notGoodChance: how likely the sound check-up's ratings say a sound is
//   not Good (tasteModel.json, made by data/checkup/scripts/export_judge.py).
//   It mostly hears brightness and hiss: within one Type it ranks a not-Good
//   sound above a Good one about two times in three. It doesn't know a
//   favourite: the presets (every Keeper) score no better than ordinary
//   rolls of their Type. A filter for the worst candidates, not a verdict.
// - wordScore: how strongly a sound has a timbre word ("bright", "thin",
//   "rough"), as a plain number to rank candidates of one prompt by (higher
//   is more of it). Words with no measure here are for another judge.

import taste from "./tasteModel.json" with { type: "json" };

const measureOf = {
  centroid_oct: (m) => (m.centroid == null ? null : Math.log2(Math.max(m.centroid, 20))),
  hfShare: (m) => m.hfShare,
  flatness: (m) => m.flatness,
  lateHfShare: (m) => m.lateHfShare,
  ringOut: (m) => m.ringOut,
};

/**
 * The chance (0 to 1) the check-up's ratings put on a sound being not Good.
 * Each measure is read against the rated sounds of the same Type, so it's
 * only for Types that were rated (null for tom and rim, which weren't).
 */
export function notGoodChance(type, measures) {
  if (!taste.types.includes(type)) return null;
  const typeInputs = taste.types.map((t) => (t === type ? 1 : 0));
  const measureInputs = taste.measures.map((name) => {
    const value = measureOf[name](measures);
    const [mean, sd] = taste.typeStats[type][name];
    // A missing measure reads as the Type's average; extremes are capped.
    if (value == null || !(sd > 0)) return 0;
    return Math.min(6, Math.max(-6, (value - mean) / sd));
  });
  const inputs = [...typeInputs, ...measureInputs];
  const z = inputs.reduce((sum, value, i) => sum + ((value - taste.center[i]) / taste.scale[i]) * taste.weights[i], taste.bias);
  return 1 / (1 + Math.exp(-z));
}

// Timbre words and the measure each is heard in, with its direction: the
// score is the measure (signed), so a higher score is more of the word.
// Opposites share a measure.
const body = (m) => (m.b120_250 ?? 0) + (m.b250_500 ?? 0);
export const timbreWords = {
  bright: (m) => Math.log2(Math.max(m.centroid ?? 20, 20)),
  dark: (m) => -Math.log2(Math.max(m.centroid ?? 20, 20)),
  thick: body,
  warm: body,
  thin: (m) => -body(m),
  noisy: (m) => m.flatness ?? 0,
  airy: (m) => m.hfFlatness ?? 0,
  clean: (m) => -(m.flatness ?? 0) - (m.roughness ?? 0),
  rough: (m) => m.roughness ?? 0,
  buzzy: (m) => m.roughness ?? 0,
  smooth: (m) => -(m.roughness ?? 0),
  harsh: (m) => (m.hfShare ?? 0) + (m.peakiness ?? 0) + (m.roughness ?? 0),
  punchy: (m) => (m.crestDb ?? 0) - 10 * (m.attack ?? 0),
  soft: (m) => 10 * (m.attack ?? 0) - (m.crestDb ?? 0),
  long: (m) => m.ringOut ?? 0,
  short: (m) => -(m.ringOut ?? 0),
  moving: (m) => (m.flux ?? 0) + (m.heldCentStd ?? 0),
  still: (m) => -((m.flux ?? 0) + (m.heldCentStd ?? 0)),
  wide: (m) => m.width ?? 0,
};

// A word's score for a sound's measures, or null for a word not listed.
export function wordScore(word, measures) {
  const judge = timbreWords[word.toLowerCase()];
  return judge ? judge(measures) : null;
}
