// Cohesion score. Built from known per-candidate fits (see sounds.js), so the
// extremes are reachable: picking every track's best-fit candidate scores
// exactly 100%, picking every clash scores exactly 0%.
import { traitDistance } from "./sounds.js";

const fitWeight = 0.8;
const togetherWeight = 0.2;
const curveSteepness = 6;

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

// How alike the picked sounds are to each other (1 = same character).
function togetherness(picks) {
  if (picks.length < 2) return 1;
  let total = 0;
  let pairs = 0;
  for (let i = 0; i < picks.length; i++) {
    for (let j = i + 1; j < picks.length; j++) {
      total += 1 - Math.min(1, traitDistance(picks[i].traits, picks[j].traits) / 0.75);
      pairs++;
    }
  }
  return total / pairs;
}

function rawScore(picks) {
  const fit = picks.reduce((sum, pick) => sum + pick.fit, 0) / picks.length;
  return fitWeight * fit + togetherWeight * togetherness(picks);
}

// An S-curve pinned to 0 -> 0 and 1 -> 1: flat near the ends, steep in the
// middle, so most rounds land mid-range and the extremes feel earned.
function sCurve(x) {
  const sigmoid = (t) => 1 / (1 + Math.exp(-curveSteepness * (t - 0.5)));
  const low = sigmoid(0);
  const high = sigmoid(1);
  return (sigmoid(x) - low) / (high - low);
}

function reasonFor(track, pick, palette) {
  if (pick.tier === "best") return "Great fit";
  const notes = [];
  if (pick.octaveShift !== 0) notes.push(pick.octaveShift > 0 ? "sits too high and crowds the parts above it" : "sits too low and muddies the low end");
  if (pick.envFit < 0.5) notes.push(track.kind === "drum" ? "rings too long for the groove" : "its envelope doesn't suit this part");
  const away = Object.keys(palette.traits)
    .map((key) => ({ key, gap: pick.traits[key] - palette.traits[key] }))
    .sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap))[0];
  if (Math.abs(away.gap) > 0.25) {
    const words = { bright: ["too dark", "too bright"], grit: ["too clean", "too gritty"], space: ["too dry", "too washy"], width: ["too narrow", "too wide"], motion: ["too static", "too busy"] };
    notes.push(`${words[away.key][away.gap > 0 ? 1 : 0]} for this song`);
  }
  if (notes.length === 0) notes.push("close, but not quite the song's character");
  return notes.join("; ").replace(/^./, (c) => c.toUpperCase());
}

// `choices` maps track id -> the chosen candidate; `offers` maps track id ->
// all three candidates (for the best/worst bounds).
export function scoreSong(song, choices, offers) {
  const tracks = song.tracks;
  const picked = tracks.map((track) => choices[track.id]);
  const best = tracks.map((track) => offers[track.id].find((candidate) => candidate.tier === "best"));
  const worst = tracks.map((track) => offers[track.id].find((candidate) => candidate.tier === "clash"));

  const raw = rawScore(picked);
  const rawBest = rawScore(best);
  const rawWorst = rawScore(worst);
  const normalized = clamp((raw - rawWorst) / Math.max(rawBest - rawWorst, 1e-6), 0, 1);

  return {
    percent: Math.round(sCurve(normalized) * 100),
    breakdown: tracks.map((track) => {
      const pick = choices[track.id];
      return {
        trackId: track.id,
        label: track.label,
        name: pick.name,
        verdict: pick.tier === "best" ? "great" : pick.tier === "middle" ? "okay" : "clash",
        reason: reasonFor(track, pick, song.palette),
      };
    }),
  };
}
