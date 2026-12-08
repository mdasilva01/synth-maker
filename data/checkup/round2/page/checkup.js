// The sound check-up, round 2 (December 2026): Randomize's sounds laid out
// to be heard and rated one choice at a time, as in round 1 (its data is in
// data/checkup/), with more variety:
// - Each column draws its own other two choices (in the Character pass,
//   its Motion and Quality), where round 1 held them plain (Still,
//   Balanced, Neutral). A row still compares one choice fairly: a column
//   has the same other choices and the same seed all the way down.
// - Each pass has its own seeds, so the three passes don't share sounds.
// - Drums get 3 columns, everything else 5: the longer, more melodic sounds
//   vary more between rolls.
//
// Every sound is a seeded roll, so it's the same sound every time. Ratings
// and comments are kept in localStorage; the export rolls each sound again
// and flags any that came out different (the randomizer changed since).

import { characterOptions, initialPatchState, motionOptions, qualityOptions, synthTypeOptions } from "./patchDefaults.js";
import { writePatch } from "./patchFile.js";
import { soundFingerprint } from "./keptSounds.js";
import { rollPatch } from "./randomizer/rollPatch.js";
import { seededRandom } from "./randomizer/rollKit.js";

export const checkupRound = 2;

// Each Type's phrase (lib/phrases.js) is played an octave down from round
// 1's, rooted on C3 instead of C4: keys are scale steps, 7 to an octave.
export const checkupKeyShift = -7;
export const checkupPhraseRoot = "C3";

// Impact is left out of round 2 altogether.
const allTypes = synthTypeOptions.map((option) => option.id).filter((type) => type !== "impact");
export const drumTypes = synthTypeOptions.filter((option) => option.group === "Drums").map((option) => option.id);
// The Motion pass leaves out every drum, and the Zap FX:
// Motion barely changes a hit (round 2 first left out only the five drums
// that never get an LFO).
const motionless = [...drumTypes, "zap"];

const axisOptions = { character: characterOptions, motion: motionOptions, quality: qualityOptions };

// `seedBase`: the pass's seeds are seedBase + 1, + 2, and so on.
export const checkupPasses = [
  {
    id: "character", label: "Character", axis: "character", options: characterOptions, types: allTypes, seedBase: 100,
    note: "Each column has its own Motion and Quality",
  },
  {
    id: "motion", label: "Motion", axis: "motion", options: motionOptions, types: allTypes.filter((type) => !motionless.includes(type)), seedBase: 200,
    note: "Each column has its own Character and Quality",
  },
  {
    id: "quality", label: "Quality", axis: "quality", options: qualityOptions, types: allTypes, seedBase: 300,
    note: "Each column has its own Character and Motion",
  },
];

const passOf = (passId) => checkupPasses.find((pass) => pass.id === passId);

// The columns (seeds) of one Type in a pass: 3 for drums, 5 for the rest.
export function checkupSeeds(passId, type) {
  const pass = passOf(passId);
  const count = drumTypes.includes(type) ? 3 : 5;
  return Array.from({ length: count }, (_, index) => pass.seedBase + index + 1);
}

// A column's place in its pass, from 1 (for labels: "#2").
export const columnNumber = (passId, seed) => seed - passOf(passId).seedBase;

// A column's other two choices. Each axis's options are shuffled once per
// pass and Type, and the columns take them in turn, so the columns of a
// Type differ from each other (Quality's 3 options repeat over 5 columns).
export function columnChoices(passId, type, seed) {
  const pass = passOf(passId);
  const index = seed - pass.seedBase - 1;
  // From the full Type list, so leaving a Type out doesn't reshuffle the rest.
  const typeIndex = synthTypeOptions.findIndex((option) => option.id === type);
  const choices = {};
  for (const axis of ["character", "motion", "quality"]) {
    if (axis === pass.axis) continue;
    const random = seededRandom(pass.seedBase * 1000 + typeIndex * 10 + Object.keys(axisOptions).indexOf(axis));
    const ids = axisOptions[axis].map((option) => option.id);
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [ids[i], ids[j]] = [ids[j], ids[i]];
    }
    choices[axis] = ids[index % ids.length];
  }
  return choices;
}

// A column's other choices in words: "Pulse · Industrial".
export function columnLabel(passId, type, seed) {
  return Object.entries(columnChoices(passId, type, seed))
    .map(([axis, id]) => axisOptions[axis].find((option) => option.id === id)?.label ?? id)
    .join(" · ");
}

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
  const pass = passOf(passId);
  const categories = { type, ...columnChoices(passId, type, seed), [pass.axis]: option };
  const picks = {};
  const patch = {
    ...initialPatchState,
    ...rollPatch(initialPatchState, { categories, random: seededRandom(seed), picks }),
    synthType: type,
    synthCharacter: categories.character,
    synthMotion: categories.motion,
    synthQuality: categories.quality,
  };
  return { id: checkupSoundId(passId, type, option, seed), pass: passId, type, option, seed, categories, picks, patch };
}

// A short hash of the sound's settings (cyrb53), kept with each rating so
// the export can tell when a sound has changed since it was rated.
function hashText(text) {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(16);
}

export const fingerprintOf = (patch) => hashText(soundFingerprint(writePatch(patch)));

// Ratings: { [soundId]: { rating, tags: [], fingerprint, at } }. Round 2
// keeps its own, apart from round 1's.
const storageKey = "foliage-checkup-2-ratings";
const commentsKey = "foliage-checkup-2-comments";

function load(key, fallback, valid) {
  try {
    const saved = JSON.parse(localStorage.getItem(key) || "null");
    return valid(saved) ? saved : fallback;
  } catch {
    return fallback;
  }
}

function save(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export const loadCheckupRatings = () => load(storageKey, {}, (saved) => saved && typeof saved === "object" && !Array.isArray(saved));
export const saveCheckupRatings = (ratings) => save(storageKey, ratings);

// Comments: [{ id, scope, text, at }], newest last. A scope says what the
// comment is about, from widest to narrowest: "general", a pass
// ("character"), a Type in it ("character:pad"), a row ("character:pad:
// hollow") or one sound ("character:pad:hollow:103", its sound id).
export const loadCheckupComments = () => load(commentsKey, [], Array.isArray);
export const saveCheckupComments = (comments) => save(commentsKey, comments);

export function newCheckupComment(scope, text) {
  return { id: `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`, scope, text, at: Date.now() };
}

export const checkupScope = {
  general: () => "general",
  pass: (passId) => passId,
  type: (passId, type) => `${passId}:${type}`,
  row: (passId, type, option) => `${passId}:${type}:${option}`,
  sound: (passId, type, option, seed) => checkupSoundId(passId, type, option, seed),
};

// A scope in words: "Character pass · Pad · Hollow · #3".
export function checkupScopeLabel(scope) {
  if (scope === "general") return "Whole check-up";
  const [passId, type, option, seed] = scope.split(":");
  const pass = passOf(passId);
  if (!pass) return scope;
  const parts = [`${pass.label} pass`];
  if (type) parts.push(synthTypeOptions.find((item) => item.id === type)?.label ?? type);
  if (option) parts.push(pass.options.find((item) => item.id === option)?.label ?? option);
  if (seed) parts.push(`#${columnNumber(passId, Number(seed))}`);
  return parts.join(" · ");
}

// How many of a pass (or one Type in it) are rated, and of how many.
export function checkupProgress(ratings, passId, type = null) {
  const pass = passOf(passId);
  const types = type ? [type] : pass.types;
  let done = 0;
  let total = 0;
  for (const t of types) {
    for (const option of pass.options) {
      for (const seed of checkupSeeds(passId, t)) {
        total++;
        if (ratings[checkupSoundId(passId, t, option.id, seed)]?.rating) done++;
      }
    }
  }
  return { done, total };
}

export function checkupTotal() {
  return checkupPasses.reduce((sum, pass) => sum + checkupProgress({}, pass.id).total, 0);
}

// Everything rated or commented on, with each sound rolled again: its
// categories (the column's other choices included), hidden picks and patch
// file, and `changed` if it no longer matches what was rated. Comments on
// wider scopes are listed on their own.
export function buildCheckupExport(ratings, comments = []) {
  const commentsOn = (scope) => comments.filter((comment) => comment.scope === scope).map(({ text, at }) => ({ text, at: new Date(at).toISOString() }));
  const commentedSounds = new Set(comments.map((comment) => comment.scope).filter((scope) => scope.split(":").length === 4));
  const ids = new Set([...Object.keys(ratings).filter((id) => ratings[id]?.rating || ratings[id]?.tags?.length), ...commentedSounds]);
  const sounds = [...ids]
    .map((id) => {
      const entry = ratings[id] ?? {};
      const [passId, type, option, seed] = id.split(":");
      if (!passOf(passId)) return null;
      const sound = checkupSound(passId, type, option, Number(seed));
      return {
        id,
        pass: passId,
        type,
        option,
        seed: Number(seed),
        column: columnNumber(passId, Number(seed)),
        categories: sound.categories,
        picks: sound.picks,
        rating: entry.rating ?? null,
        tags: entry.tags ?? [],
        comments: commentsOn(id),
        changed: Boolean(entry.fingerprint) && entry.fingerprint !== fingerprintOf(sound.patch),
        patch: writePatch(sound.patch),
      };
    })
    .filter(Boolean);
  const wider = comments
    .filter((comment) => comment.scope.split(":").length < 4)
    .map(({ scope, text, at }) => ({ scope, about: checkupScopeLabel(scope), text, at: new Date(at).toISOString() }));
  return {
    kind: "foliage-checkup",
    round: checkupRound,
    phraseRoot: checkupPhraseRoot,
    exportedAt: new Date().toISOString(),
    total: checkupTotal(),
    rated: sounds.filter((sound) => sound.rating).length,
    comments: wider,
    sounds,
  };
}
