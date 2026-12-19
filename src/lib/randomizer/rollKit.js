// What every roll shares: a seeded random source, a way to roll with it,
// the draws the rolls and recipes make, and setters that collect changes
// instead of touching the app.

// A small seeded random number generator (mulberry32): the same seed always
// gives the same sequence, so the same roll. The seed is scrambled first:
// on its own, mulberry32's first draws from nearby seeds (1, 2, 3...) sit
// close together, so small seeds all picked the same variant.
export function seededRandom(seed) {
  // MurmurHash3's finalizer: every bit of the seed moves every bit of the state.
  let state = ((seed >>> 0) + 0x9e3779b9) >>> 0;
  state = Math.imul(state ^ (state >>> 16), 0x85ebca6b);
  state = Math.imul(state ^ (state >>> 13), 0xc2b2ae35);
  state = (state ^ (state >>> 16)) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Draws for the rolls and recipes, one Math.random call each: even across
// [min, max), or on a log scale (each doubling equally likely), and either
// one rounded to `decimals`.
export const round = (value, decimals = 3) => Number(value.toFixed(decimals));
export const uniform = (min, max) => min + Math.random() * (max - min);
export const logUniform = (min, max) => min * (max / min) ** Math.random();
export const roll = (min, max, decimals = 3) => round(uniform(min, max), decimals);
export const logRoll = (min, max, decimals = 0) => round(logUniform(min, max), decimals);

// One option, each as likely as its weight.
export function pickWeighted(options, weightOf) {
  const weights = options.map(weightOf);
  let left = Math.random() * weights.reduce((sum, weight) => sum + weight, 0);
  for (let i = 0; i < options.length; i++) {
    left -= weights[i];
    if (left <= 0) return options[i];
  }
  return options[options.length - 1];
}

// A roll and every helper it uses draw from Math.random. With a `random`
// source given, Math.random is that source for the (synchronous) roll, and
// is put back afterwards.
export function withRandom(random, run) {
  if (!random || random === Math.random) return run();
  const original = Math.random;
  Math.random = random;
  try {
    return run();
  } finally {
    Math.random = original;
  }
}

// Collects a roll's changes through app-like setters (setDrive, ...), each
// taking a value or an updater, so a roll reads like it sets the patch.
export function collectChanges(patch) {
  const changes = {};
  const setters = Object.fromEntries(
    Object.keys(patch).map((key) => [
      `set${key.charAt(0).toUpperCase()}${key.slice(1)}`,
      (value) => {
        changes[key] = typeof value === "function" ? value(key in changes ? changes[key] : patch[key]) : value;
      },
    ])
  );
  return { changes, setters };
}
