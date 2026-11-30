// Small number, random and text helpers shared across the app.

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function rand(min, max, decimals = 2) {
  return Number((min + Math.random() * (max - min)).toFixed(decimals));
}

export function randInt(min, max) {
  return Math.floor(min + Math.random() * (max - min + 1));
}

export function pick(array) {
  return array[Math.floor(Math.random() * array.length)];
}

export function sanitizeFileName(name) {
  return (
    name
      .trim()
      .replace(/[^a-z0-9-_ ]/gi, "")
      .replace(/\s+/g, "_")
      .slice(0, 48) || "Sound_Foliage_Synth"
  );
}

export function formatSeconds(seconds) {
  return seconds < 0.1 ? `${Math.round(seconds * 1000)}ms` : `${seconds.toFixed(2)}s`;
}

