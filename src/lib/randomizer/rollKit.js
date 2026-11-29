// What every roll shares: a seeded random source, a way to roll with it,
// and setters that collect changes instead of touching the app.

// A small seeded random number generator (mulberry32): the same seed always
// gives the same sequence, so the same roll.
export function seededRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A roll, and the shared helpers it uses (pick, rand, and the shape,
// modulation and drum modules), draw from Math.random. With a `random`
// source given, Math.random is that source for the length of the roll, which
// is synchronous, and is put back afterwards.
export function withRandom(random, roll) {
  if (!random || random === Math.random) return roll();
  const original = Math.random;
  Math.random = random;
  try {
    return roll();
  } finally {
    Math.random = original;
  }
}

// Collects a roll's changes. Each field of the patch gets a setter like the
// app's own (setDrive, setOscillators, ...), taking a value or an updater
// function, so a roll reads like it sets the patch directly.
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
