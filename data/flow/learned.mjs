// Reads data/flow/out/learned.json (learned.py) out in settings: what each
// word pushes, against no word, and one path step by step.
import { readFileSync } from "node:fs";
import { compact } from "../../src/lib/walk/positions.js";
import { chaosPatch, chaosSeed } from "./make.mjs";

const { coordinates, fromPositions, settingsOf } = compact;

const { metrics, chaos, starts, ends, path } = JSON.parse(readFileSync(new URL("./out/learned.json", import.meta.url), "utf8"));
console.log(JSON.stringify(metrics, null, 1));
const base = { ...chaosPatch(chaosSeed(chaos)), synthType: "lead" };
const read = (u) => settingsOf(fromPositions(base, u));
const fmt = (v) => (typeof v !== "number" ? v : Math.abs(v) >= 100 ? Math.round(v) : Number(v.toPrecision(2)));
const median = (a) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)];
const mode = (a) => {
  const counts = {};
  a.forEach((v) => (counts[v] = (counts[v] ?? 0) + 1));
  const [top, c] = Object.entries(counts).sort((x, y) => y[1] - x[1])[0];
  return [top, c / a.length, counts];
};

// The part a coordinate belongs to (its settings only matter while it's on).
const owners = [[/^osc(\d)\./, (m) => `osc${m[1]}`], [/^filter2/, () => "filter2"], [/^filter(Type|Cutoff|Resonance|Keytrack|Vowel)$/, () => "filter"], [/^noise/, () => "noise"], [/^object\./, () => "object"], [/^(drive|filterDrive|tone|distortion)/, () => "drive"], [/^bitcrush/, () => "crush"], [/^ringMod/, () => "ring"], [/^chorus/, () => "chorus"], [/^delay/, () => "delay"], [/^reverb/, () => "reverb"], [/^ott/, () => "ott"]];
const ownerIndex = Object.fromEntries(coordinates.map((c, k) => [c.part ? c.part[0] : c.name, k]).filter(([n]) => n));
const partK = coordinates.map((c) => {
  for (const [re, name] of owners) { const m = c.name.match(re); if (m) return ownerIndex[name(m)]; }
  return null;
});
const audible = (U, k) => (partK[k] == null || coordinates[k].part ? U : U.filter((u) => u[partK[k]] > 0));

// How one coordinate differs between two sets of ends, on one 0–1 scale:
// numbers by the change in mean position, choices by how different the
// option shares are, presences by the change in how often the part is on.
function describe(k, A0, B0) {
  const c = coordinates[k];
  const [A, B] = [audible(A0, k), audible(B0, k)];
  if (A.length < 25 || B.length < 25) return { size: 0, text: "" };
  const [ua, ub] = [A.map((u) => u[k]), B.map((u) => u[k])];
  const onA = ua.filter((u) => u > 0).length / ua.length, onB = ub.filter((u) => u > 0).length / ub.length;
  if (c.switchOnly) return { size: Math.abs(onA - onB), text: `${c.name} on ${Math.round(onB * 100)}% → ${Math.round(onA * 100)}%` };
  if (c.range.options) {
    const [va, vb] = [A.map((u) => read(u)[k]), B.map((u) => read(u)[k])];
    const [, , ca] = mode(va), [, , cb] = mode(vb);
    const tv = c.range.options.reduce((s, o) => s + Math.abs((ca[o] ?? 0) / va.length - (cb[o] ?? 0) / vb.length), 0) / 2;
    const share = (counts, n) => Object.entries(counts).sort((x, y) => y[1] - x[1]).slice(0, 2).map(([o, m]) => `${o} ${Math.round((m / n) * 100)}%`).join(", ");
    return { size: tv, text: `${c.name}: ${share(cb, vb.length)} → ${share(ca, va.length)}` };
  }
  const dm = ua.reduce((s, u) => s + Math.max(u, 0), 0) / ua.length - ub.reduce((s, u) => s + Math.max(u, 0), 0) / ub.length;
  const val = (U) => fmt(median(U.filter((u) => !c.part || u[k] > 0).map((u) => read(u)[k])));
  const on = c.part ? ` (on ${Math.round(onB * 100)}% → ${Math.round(onA * 100)}%)` : "";
  return { size: Math.max(Math.abs(dm), c.part ? Math.abs(onA - onB) : 0), text: `${c.name}: median ${val(B)} → ${val(A)}${on}` };
}
const top = (A, B, count) => coordinates.map((_, k) => describe(k, A, B)).sort((x, y) => y.size - x.size).slice(0, count);

console.log("\n== What Randomize-ness itself is: Chaos rolls → flowed with no word (500 leads)");
top(ends["(no word)"], starts, 10).forEach((d) => console.log(`  ${d.size.toFixed(2)}  ${d.text}`));
for (const word of Object.keys(ends).filter((w) => w !== "(no word)")) {
  console.log(`\n== ${word}: flowed with no word → with "${word}"`);
  top(ends[word], ends["(no word)"], 6).forEach((d) => console.log(`  ${d.size.toFixed(2)}  ${d.text}`));
}

// One path: the settings that moved most, at every 4th of 32 steps.
console.log("\n== One path, Chaos roll → Buzzy lead (t = 0, 1/8, ... 1)");
const steps = path.map(read);
const heard = (k) => partK[k] == null || coordinates[k].part || path.some((u) => u[partK[k]] > 0);
const change = (c, k) => (c.switchOnly ? ((path[0][k] > 0) !== (path.at(-1)[k] > 0)) * 1 : c.range.options ? new Set(steps.map((p) => p[k])).size > 1 : Math.abs(Math.max(path.at(-1)[k], 0) - Math.max(path[0][k], 0)));
const ranked = coordinates.map((c, k) => ({ c, k, size: heard(k) ? change(c, k) : 0 })).filter((d) => d.size > 0);
const moved = [...ranked.filter((d) => !d.c.range?.options).sort((x, y) => y.size - x.size).slice(0, 14), ...ranked.filter((d) => d.c.range?.options).slice(0, 12)];
for (const { c, k } of moved) {
  const show = (s, i) => (c.switchOnly ? (path[i][k] > 0 ? "on" : "off") : c.part && path[i][k] <= 0 ? "off" : fmt(s[k]));
  console.log(`  ${c.name.padEnd(20)} ${steps.filter((_, i) => i % 4 === 0).map((s, j) => String(show(s, j * 4)).padEnd(9)).join(" ")}`);
}
