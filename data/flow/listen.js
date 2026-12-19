// Plays the flow test's paths (data/flow/listen.mjs writes out/listen.json).
import { renderPatch } from "/src/audio/batch.js";
import { readPatch } from "/src/lib/patchFile.js";
import { typePhrase } from "/src/lib/phrases.js";

// The audit's phrase: a quick run, a held note, a held chord.
const phrase = [
  { at: 0, keys: [-7], length: 0.2, velocity: 1 },
  { at: 0.25, keys: [-5], length: 0.2, velocity: 0.7 },
  { at: 0.5, keys: [-3], length: 0.2, velocity: 0.85 },
  { at: 0.8, keys: [0], length: 1, velocity: 0.9 },
  { at: 2, keys: [-7, -5, -3], length: 1.6, velocity: 0.9 },
];
// Other types play their own phrase (the render checks' typePhrase, a fifth down as there).
const phraseFor = (kind) => (kind === "lead" ? phrase : typePhrase(kind).map((e) => ({ ...e, keys: e.keys.map((k) => k - 7) })));
const $ = (id) => document.getElementById(id);
// Which training run: ?run=<name>, from out/runs/index.json.
const runs = await (await fetch("./out/runs/index.json")).json();
const run = new URLSearchParams(location.search).get("run") ?? runs.at(-1);
$("run").innerHTML = runs.map((name) => `<option${name === run ? " selected" : ""}>${name}</option>`).join("");
$("run").onchange = () => (location.search = `?run=${$("run").value}`);
$("run").closest("label").hidden = runs.length < 2;
const { sounds, report, guidance, model, type: savedType = "lead" } = await (await fetch(`./out/runs/${run}/listen.json`)).json();
// The run's stops, in order: 0, ¼, ½, ¾, 90%, end (100%), then any past it.
const names = { 0: "0", 0.25: "¼", 0.5: "½", 0.75: "¾", 0.9: "90%", 1: "end" };
const stops = Object.keys(sounds[0].points).sort((a, b) => a - b).map((t) => [t, names[t] ?? `${Math.round(t * 100)}%`]);
document.documentElement.style.setProperty("--stops", stops.length);

const audio = new AudioContext();
const cache = new Map();
let playing = null;
function stop() {
  playing?.source.stop();
  playing?.button.classList.remove("is-playing");
  playing = null;
}
async function play(button, patch, key, kind = savedType) {
  const again = playing?.button === button;
  stop();
  if (again) return;
  await audio.resume();
  $("status").textContent = "Rendering…"; $("status").classList.add("busy"); button.classList.add("is-loading");
  if (!cache.has(key)) cache.set(key, renderPatch(readPatch(patch), { phrase: phraseFor(kind) }).then((result) => result.buffer));
  const buffer = await cache.get(key);
  $("status").textContent = ""; $("status").classList.remove("busy"); button.classList.remove("is-loading");
  const source = audio.createBufferSource();
  source.buffer = buffer;
  source.connect(audio.destination);
  source.onended = () => playing?.source === source && stop();
  source.start();
  playing = { source, button };
  button.classList.add("is-playing");
}

// One track of stops for one Chaos roll; under each circle, that sound's own judge score. Searched rolls were
// chosen by their best spot between 90% and 125%, but every circle still plays its own stop.
const pct = (p) => `${Math.round(p * 100)}%`;
function track(sound, name) {
  const row = document.createElement("div");
  row.className = "path";
  row.innerHTML = `<div class="roll"${sound.best ? ` title="chosen for its best spot: ${pct(sound.best.score)} at ${pct(sound.best.t)}"` : ""}>${name}</div>`;
  for (const [t, label] of stops) {
    const patch = sound.points[t], p = sound.scores?.[t];
    const button = document.createElement("button");
    button.className = "stop";
    button.style.setProperty("--t", Math.min(t, 1));
    if (t > 1) button.classList.add("past");
    button.title = `Chaos roll ${name}, ${label === "end" ? "the whole way" : t > 1 ? `kept going to ${label}` : `stopped at ${label}`}`;
    button.textContent = label === "0" ? "" : label;
    button.onclick = () => play(button, patch, `${sound.type}|${sound.chaos}|${sound.axis}:${sound.word}|${t}`, sound.type);
    const cell = document.createElement("div");
    cell.className = "cell";
    cell.append(button);
    if (p !== undefined) cell.insertAdjacentHTML("beforeend", `<span class="p" style="--p:${p}">${pct(p)}</span>`);
    row.append(cell);
  }
  row.append(document.createElement("div"));
  return row;
}

// Walking new rolls in the browser (flowWorker.js), when the run's weights are exported: 20 fresh
// Chaos rolls spread over a few workers walk to 125% (50 of them); the judge scores each every 5% from 90% to 125%
// and the 3 rolls with the best score anywhere in there go on to the last stop.
const canWalk = model && (await fetch(`./out/runs/${model}/weights.json`, { method: "HEAD" })).ok;
const workers = canWalk ? Array.from({ length: Math.max(2, Math.min(6, (navigator.hardwareConcurrency || 4) - 2)) }, () => new Worker(new URL("./flowWorker.js", import.meta.url), { type: "module" })) : [];
const worker = workers.length > 0;
const waiting = new Map();
workers.forEach((w) => (w.onmessage = ({ data }) => { waiting.get(data.id)(data.rolls); waiting.delete(data.id); }));
let asks = 0;
const SEARCH = [0.9, 0.95, 1, 1.05, 1.1, 1.15, 1.2, 1.25];
const ask = (w, mix, rolls, upTo, search = []) => new Promise((done) => {
  const id = ++asks; waiting.set(id, done);
  w.postMessage({ id, model, mix, guidance, type: $("type").value, rolls, search, stops: stops.map(([t]) => Number(t)).filter((t) => t <= upTo + 1e-9) });
});
const spread = (items) => workers.map((_, i) => items.filter((_, j) => j % workers.length === i)).filter((part) => part.length);
// mix: [{ axis, word, weight }]. Returns the best `keep` of `tries` rolls, best first, every stop walked;
// progress(done, total) as rolls come back (sent in fives, so it moves steadily).
async function best(mix, progress = () => {}, tries = 50, keep = 3) {
  const seeds = Array.from({ length: tries }, () => ({ seed: Math.floor(Math.random() * 2 ** 31) }));
  const fives = Array.from({ length: Math.ceil(tries / 5) }, (_, i) => seeds.slice(i * 5, i * 5 + 5));
  let done = 0;
  const tried = (await Promise.all(fives.map((part, i) => ask(workers[i % workers.length], mix, part, Math.max(...SEARCH), SEARCH)
    .then((rolls) => (progress((done += rolls.length), tries), rolls))))).flat();
  const top = tried.sort((a, b) => b.best.score - a.best.score).slice(0, keep);
  const more = (await Promise.all(spread(top).map((part, i) => ask(workers[i], mix, part, Infinity)))).flat();
  return top.map((roll) => {
    const rest = more.find((r) => r.seed === roll.seed);
    return { ...roll, points: { ...roll.points, ...rest.points }, scores: { ...roll.scores, ...rest.scores } };
  });
}

// One card: pick a word, hear its saved Chaos roll, or shuffle for a new one.
const card = document.createElement("section");
card.className = "card";
const groups = [...new Set(sounds.map((sound) => sound.axis))];
card.innerHTML = `
  <form class="say" hidden><input id="say" placeholder="Or type anything: an angry bee, a warm pad that slowly wobbles…" autocomplete="off"><button>Make</button></form>
  <div class="mix" hidden></div>
  <div class="card-head">
    <select id="type" title="Type: the saved rolls and bars are ${savedType}s; other types are walked fresh">${(canWalk ? (await (await fetch(`./out/runs/${model}/weights.json`)).json()).options.type : [savedType]).sort((a, b) => (a === savedType ? -1 : b === savedType ? 1 : 0)).map((t) => `<option>${t}</option>`).join("")}</select>
    <select id="word">${groups.map((axis) => `<optgroup label="${axis}">${sounds.filter((x) => x.axis === axis).map((x) => `<option value="${x.axis}:${x.word}">${x.word}</option>`).join("")}</optgroup>`).join("")}</select>
    <div class="score">judge at the end <strong></strong></div>
  </div>
  <div class="climb"></div>
  <div class="labels"><div></div>${stops.map(([, label]) => `<div>${label}</div>`).join("")}<div class="real">real</div></div>
  <div class="path"></div>`;
$("tables").append(card);
// The card's sound area: one saved roll, the best three new ones, or (while new ones are made) a loading panel
// in place of all of them, with nothing left to play and every control held until it's done.
const clear = () => { stop(); card.querySelectorAll(".path, .loading").forEach((row) => row.remove()); };
// Saved rolls (and the bars) are all one type; for the others there's only Shuffle.
function nothingSaved(kind) {
  clear();
  const panel = document.createElement("div");
  panel.className = "loading";
  panel.innerHTML = `<div class="what">No saved <b>${kind}</b> rolls: ${worker ? "press Shuffle to walk 50 new ones" : "export this run's weights to walk new ones"}.</div>`;
  card.append(panel);
}
const show = (rows) => { clear(); card.append(...rows.map(([sound, name]) => track(sound, name))); };
async function making(what, work) {
  clear();
  const panel = document.createElement("div");
  panel.className = "loading";
  panel.innerHTML = `<div class="what">${what}</div><div class="bar-track"><div class="bar-fill"></div></div><div class="count">starting…</div>`;
  card.append(panel);
  const controls = card.querySelectorAll("button, select, input");
  controls.forEach((c) => (c.disabled = true));
  try {
    return await work((n, total) => {
      panel.querySelector(".bar-fill").style.width = `${(n / total) * 100}%`;
      panel.querySelector(".count").textContent = n < total ? `${n} of ${total} rolls walked and judged` : "taking the best 3 the rest of the way…";
    });
  } finally {
    controls.forEach((c) => (c.disabled = false));
  }
}
const places = ["1st", "2nd", "3rd"];
function pick() {
  const key = $("word").value, [axis, word] = key.split(":");
  const { stops: at, rolls } = report[key];
  const top = Math.max(rolls, ...Object.values(at), 0.01);
  const bar = (p, cls = "") => `<div class="bar ${cls}" style="height:${(p / top) * 100}%"><span>${pct(p)}</span></div>`;
  card.querySelector(".mix").hidden = true;
  const other = $("type").value !== savedType;
  card.querySelector(".score").hidden = card.querySelector(".climb").hidden = other;
  if (other) return nothingSaved($("type").value);
  card.querySelector(".score strong").textContent = pct(at["1"]);
  card.querySelector(".climb").innerHTML = `<div></div>${stops.map(([t]) => bar(at[t])).join("")}${bar(rolls, "real")}`;
  show([[{ ...sounds.find((x) => x.axis === axis && x.word === word), type: savedType }, "saved"]]);
}
$("word").onchange = $("type").onchange = pick;
pick();
if (worker) {
  const button = document.createElement("button");
  button.className = "shuffle";
  button.textContent = "Shuffle";
  button.title = "Walk 50 new Chaos rolls to this word and keep the judge's best 3";
  button.onclick = async () => {
    const [axis, word] = $("word").value.split(":");
    const kind = $("type").value;
    const rolls = await making(`Walking 50 new Chaos rolls to <b>${word}</b>, as a <b>${kind}</b>`, (progress) => best([{ axis, word, weight: 1 }], progress));
    show(rolls.map((r, i) => [{ chaos: `new${r.seed}`, type: kind, axis, word, points: r.points, scores: r.scores, best: r.best }, places[i]]));
  };
  card.querySelector(".card-head").append(button);
}
$("status").classList.remove("busy");
$("status").textContent = `${sounds.length} words · guidance ${guidance}`;

// The sentence box: words_server.py turns the sentence into a weighted mix of the anchor words,
// and the walk follows all of them at once (flowWorker.js). Shown when the helper is running.
const helper = "http://127.0.0.1:8788/";
if (worker && (await fetch(helper).then((r) => r.ok, () => false))) {
  const form = card.querySelector(".say"), box = card.querySelector(".mix");
  form.hidden = false;
  form.onsubmit = async (event) => {
    event.preventDefault();
    const text = $("say").value.trim();
    if (!text) return;
    const rolls = await making(`Walking 50 new Chaos rolls to <b>“${text.replace(/[<&]/g, "")}”</b>`, async (progress) => {
      const { mix, type: said } = await (await fetch(helper, { method: "POST", body: JSON.stringify({ text }) })).json();
      // The sentence picks the Type only when it clearly names one; otherwise the picker's stays.
      if (said.sure) $("type").value = said.word;
      box.innerHTML = `<span class="chip type"><b>${$("type").value}</b> ${said.sure ? "from the sentence" : "(kept)"}</span>`;
      box.innerHTML += mix.filter(({ weight }) => weight >= 0.02).map(({ word, weight }) => `<span class="chip"><b>${word}</b> ${pct(weight)}</span>`).join("")
      + `<span class="chip" style="text-transform: none">+${mix.filter(({ weight }) => weight < 0.02).length} more under 2%</span>`;
      box.hidden = false;
      card.querySelector(".score").hidden = card.querySelector(".climb").hidden = true;
      return best(mix, progress);
    });
    show(rolls.map((r, i) => [{ chaos: `say${r.seed}`, type: $("type").value, axis: "say", word: text, points: r.points, scores: r.scores, best: r.best }, places[i]]));
  };
}
