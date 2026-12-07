// The sound check-up: Randomize's sounds laid out to be heard and rated, one
// choice at a time, so patterns show (a Character that does nothing, a Type
// that doesn't sound like itself, a Quality that swings).
//
// Each pass changes one choice and holds the others plain. Every sound is a
// seeded roll from the starting sound, so it's the same sound every time,
// and the same seeds run across a row (same seed, same hidden Density, for a
// fair comparison). Ratings are kept in localStorage with each sound's
// fingerprint; the export rolls the sounds again and flags any that came out
// different (the randomizer changed since they were rated).

import { characterOptions, initialPatchState, motionOptions, qualityOptions, synthTypeOptions } from "./patchDefaults.js";
import { writePatch } from "./patchFile.js";
import { soundFingerprint } from "./keptSounds.js";
import { rollPatch } from "./randomizer/rollPatch.js";
import { seededRandom } from "./randomizer/rollKit.js";

const allTypes = synthTypeOptions.map((option) => option.id);
// Motion only scales these drums' pitch drop (they never get an LFO), so
// they'd all sound alike across Motions.
const motionlessDrums = ["kick", "clap", "hat", "rim", "tom"];

export const checkupPasses = [
  {
    id: "character", label: "Character", axis: "character", options: characterOptions,
    fixed: { motion: "still", quality: "balanced" }, types: allTypes,
    note: "Motion Still, Quality Balanced",
  },
  {
    id: "motion", label: "Motion", axis: "motion", options: motionOptions,
    fixed: { character: "neutral", quality: "balanced" }, types: allTypes.filter((type) => !motionlessDrums.includes(type)),
    note: "Character Neutral, Quality Balanced",
  },
  {
    id: "quality", label: "Quality", axis: "quality", options: qualityOptions,
    fixed: { character: "neutral", motion: "still" }, types: allTypes,
    note: "Character Neutral, Motion Still",
  },
];

export const checkupSeeds = [1, 2, 3, 4, 5];

export const checkupRatings = [
  { id: "good", label: "Good", key: "g" },
  { id: "ok", label: "OK", key: "o" },
  { id: "bad", label: "Bad", key: "b" },
];

export const checkupTags = [
  { id: "notType", label: "Not its Type" },
  { id: "weakAxis", label: "Choice barely heard" },
  { id: "quiet", label: "Too quiet" },
  { id: "loud", label: "Too loud" },
  { id: "harsh", label: "Harsh" },
  { id: "muddy", label: "Muddy" },
  { id: "thin", label: "Thin" },
  { id: "clicks", label: "Clicks" },
  { id: "long", label: "Too long" },
  { id: "short", label: "Too short" },
  { id: "great", label: "Keeper" },
];

export function checkupSoundId(passId, type, option, seed) {
  return `${passId}:${type}:${option}:${seed}`;
}

// One check-up sound: its categories, the full patch, and the hidden picks.
export function checkupSound(passId, type, option, seed) {
  const pass = checkupPasses.find((item) => item.id === passId);
  const categories = { type, character: "neutral", motion: "still", quality: "balanced", ...pass.fixed, [pass.axis]: option };
  const picks = {};
  const patch = { ...initialPatchState, ...rollPatch(initialPatchState, { categories, random: seededRandom(seed), picks }), synthType: type, synthCharacter: categories.character, synthMotion: categories.motion, synthQuality: categories.quality };
  return { id: checkupSoundId(passId, type, option, seed), pass: passId, type, option, seed, categories, picks, patch };
}

export const fingerprintOf = (patch) => soundFingerprint(writePatch(patch));

// Ratings: { [soundId]: { rating, tags: [], note, fingerprint, at } }.
const storageKey = "foliage-checkup-v1";

export function loadCheckupRatings() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) || "{}");
    return saved && typeof saved === "object" ? saved : {};
  } catch {
    return {};
  }
}

export function saveCheckupRatings(ratings) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(ratings));
    return true;
  } catch {
    return false;
  }
}

// How many of a pass (or one Type in it) are rated, and of how many.
export function checkupProgress(ratings, passId, type = null) {
  const pass = checkupPasses.find((item) => item.id === passId);
  const types = type ? [type] : pass.types;
  let done = 0;
  let total = 0;
  for (const t of types) {
    for (const option of pass.options) {
      for (const seed of checkupSeeds) {
        total++;
        if (ratings[checkupSoundId(passId, t, option.id, seed)]?.rating) done++;
      }
    }
  }
  return { done, total };
}

export function checkupTotal() {
  return checkupPasses.reduce((sum, pass) => sum + pass.types.length * pass.options.length * checkupSeeds.length, 0);
}

// Everything rated, with each sound rolled again: its categories, hidden
// picks and patch file, and `changed` if it no longer matches what was rated.
export function buildCheckupExport(ratings) {
  const sounds = Object.entries(ratings)
    .filter(([, entry]) => entry?.rating || entry?.tags?.length || entry?.note)
    .map(([id, entry]) => {
      const [passId, type, option, seed] = id.split(":");
      if (!checkupPasses.some((pass) => pass.id === passId)) return null;
      const sound = checkupSound(passId, type, option, Number(seed));
      return {
        id,
        pass: passId,
        type,
        option,
        seed: Number(seed),
        categories: sound.categories,
        picks: sound.picks,
        rating: entry.rating ?? null,
        tags: entry.tags ?? [],
        note: entry.note ?? "",
        changed: Boolean(entry.fingerprint) && entry.fingerprint !== fingerprintOf(sound.patch),
        patch: writePatch(sound.patch),
      };
    })
    .filter(Boolean);
  return { kind: "foliage-checkup", exportedAt: new Date().toISOString(), total: checkupTotal(), rated: sounds.length, sounds };
}
