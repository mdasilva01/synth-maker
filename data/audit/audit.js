// The blind sound audit (data/audit/make.mjs makes the sounds): one sound at
// a time, every one playing the same phrase (so the phrase gives nothing
// away). For each
// category you rank up to three options (or say you can't tell), then rate
// it. The sound's real categories are never shown; they're only in the
// export, next to your labels.
import { renderPatch } from "/src/audio/batch.js";
import { readPatch } from "/src/lib/patchFile.js";
import { characterOptions, densityOptions, motionOptions, qualityOptions, synthTypeOptions } from "/src/lib/patchDefaults.js";

const axes = [
  { id: "type", label: "Type", options: synthTypeOptions },
  { id: "character", label: "Character", options: characterOptions },
  { id: "motion", label: "Motion", options: motionOptions },
  { id: "quality", label: "Quality", options: qualityOptions },
  { id: "density", label: "Density", options: densityOptions },
];
// The one phrase: a quick run, a held note, then a held chord, from C3 (keys
// are C major steps from C4, as in lib/phrases.js). An FX plays each note
// for its own length, so its notes overlap.
const phrase = [
  { at: 0, keys: [-7], length: 0.2, velocity: 1 },
  { at: 0.25, keys: [-5], length: 0.2, velocity: 0.7 },
  { at: 0.5, keys: [-3], length: 0.2, velocity: 0.85 },
  { at: 0.8, keys: [0], length: 1, velocity: 0.9 },
  { at: 2, keys: [-7, -5, -3], length: 1.6, velocity: 0.9 },
];
const ratings = [["good", "Good", "g"], ["ok", "OK", "o"], ["bad", "Bad", "x"]];
const storeKey = "foliage-audit-v1";
const $ = (id) => document.getElementById(id);

// The sounds: gzip, unpacked here unless the server already did.
const bytes = new Uint8Array(await (await fetch("./sounds.json.gz")).arrayBuffer());
const text = bytes[0] === 0x1f && bytes[1] === 0x8b ? await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).text() : new TextDecoder().decode(bytes);
const sounds = JSON.parse(text);
const perRound = sounds.filter((sound) => sound.round === 1).length;

// Saved state: { labels: { id: { ranks, unsure, rating, at } }, index }.
const state = { labels: {}, index: 0, ...JSON.parse(localStorage.getItem(storeKey) ?? "{}") };
const save = () => localStorage.setItem(storeKey, JSON.stringify(state));
let draft;

// --- Audio: render with the check-ups' renderer, keep the next one ready ---
const audio = new AudioContext();
const cache = new Map();
let source = null;
let rendersSinceLoad = 0;
function rendered(index) {
  const sound = sounds[index];
  if (!sound) return null;
  if (!cache.has(sound.id)) {
    rendersSinceLoad++;
    cache.set(sound.id, renderPatch(readPatch(sound.patch), { phrase }).then((result) => result.buffer));
  }
  return cache.get(sound.id);
}
function stop() {
  source?.stop();
  source = null;
  $("play").classList.remove("is-playing");
  $("play").textContent = "▶ Play";
}
async function play() {
  stop();
  await audio.resume();
  $("status").textContent = "Rendering…";
  const buffer = await rendered(state.index);
  $("status").textContent = "";
  source = audio.createBufferSource();
  source.buffer = buffer;
  source.connect(audio.destination);
  source.onended = () => source && stop();
  source.start();
  $("play").classList.add("is-playing");
  $("play").textContent = "■ Stop";
}

// --- The labelling form ---------------------------------------------------
function freshDraft(id) {
  const saved = state.labels[id];
  return saved ? { words: [], ...structuredClone(saved) } : { ranks: Object.fromEntries(axes.map((axis) => [axis.id, []])), unsure: {}, rating: null, words: [] };
}
const complete = () => axes.every((axis) => draft.unsure[axis.id] || draft.ranks[axis.id].length) && draft.rating;

function renderForm() {
  $("axes").innerHTML = "";
  for (const axis of axes) {
    const ranks = draft.ranks[axis.id];
    const unsure = !!draft.unsure[axis.id];
    const block = document.createElement("div");
    block.className = `panel axis${unsure ? " is-unsure" : ""}`;
    block.innerHTML = `<div class="axis-head"><h2>${axis.label}</h2><small>${unsure ? "can't tell" : ranks.length ? `${ranks.length} of 3 ranked` : "rank up to 3"}</small></div>`;
    const chips = document.createElement("div");
    chips.className = "chips";
    for (const option of axis.options) {
      const chip = document.createElement("button");
      chip.className = "chip";
      chip.textContent = option.label;
      chip.title = option.note ?? "";
      const rank = ranks.indexOf(option.id);
      if (rank >= 0) {
        chip.dataset.rank = rank + 1;
        chip.style.setProperty("--r", rank);
      }
      chip.onclick = () => {
        delete draft.unsure[axis.id];
        if (rank >= 0) ranks.splice(rank, 1);
        else if (ranks.length < 3) ranks.push(option.id);
        renderForm();
      };
      chips.append(chip);
    }
    const unsureButton = document.createElement("button");
    unsureButton.className = `unsure${unsure ? " is-on" : ""}`;
    unsureButton.textContent = "Can't tell";
    unsureButton.onclick = () => {
      if (unsure) delete draft.unsure[axis.id];
      else {
        draft.unsure[axis.id] = true;
        draft.ranks[axis.id] = [];
      }
      renderForm();
    };
    chips.append(unsureButton);
    block.append(chips);
    $("axes").append(block);
  }
  $("rating").innerHTML = "";
  for (const [id, label, key] of ratings) {
    const button = document.createElement("button");
    button.textContent = `${label} (${key.toUpperCase()})`;
    button.className = draft.rating === id ? "is-on" : "";
    button.onclick = () => {
      draft.rating = id;
      renderForm();
    };
    $("rating").append(button);
  }
  renderWords();
  $("save").disabled = !complete();
}

// Your own words (optional): typed with commas or Enter, or picked from the
// ones you've used before (most used first).
const usedWords = () => {
  const counts = {};
  for (const label of Object.values(state.labels)) for (const word of label.words ?? []) counts[word] = (counts[word] ?? 0) + 1;
  return Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
};
function addWords(text) {
  for (const word of text.split(",").map((w) => w.trim().toLowerCase()).filter(Boolean)) if (!draft.words.includes(word)) draft.words.push(word);
  $("wordInput").value = "";
  renderWords();
}
function renderWords() {
  $("words").innerHTML = "";
  for (const word of draft.words) {
    const chip = Object.assign(document.createElement("button"), { className: "chip is-word", textContent: `${word} ×`, title: "Remove" });
    chip.onclick = () => {
      draft.words = draft.words.filter((w) => w !== word);
      renderWords();
    };
    $("words").append(chip);
  }
  $("suggestions").innerHTML = "";
  for (const word of usedWords().filter((w) => !draft.words.includes(w)).slice(0, 24)) {
    const chip = Object.assign(document.createElement("button"), { className: "chip", textContent: `+ ${word}` });
    chip.onclick = () => addWords(word);
    $("suggestions").append(chip);
  }
}

function renderProgress() {
  const done = Object.keys(state.labels).length;
  const sound = sounds[state.index];
  $("progress").textContent = sound
    ? `Sound ${state.index + 1} of ${sounds.length} · round ${sound.round} of 3 (${(state.index % perRound) + 1} of ${perRound})`
    : "All done";
  $("bar").style.width = `${(100 * done) / sounds.length}%`;
  $("back").disabled = state.index === 0;
  $("count").textContent = `${done} labelled of ${sounds.length}${done ? `, ${Object.values(state.labels).filter((l) => l.rating === "good").length} rated Good` : ""}.`;
  // Tallies: how often each option was ranked 1st.
  $("tallies").innerHTML = "";
  for (const axis of axes) {
    const counts = Object.fromEntries(axis.options.map((option) => [option.id, 0]));
    for (const label of Object.values(state.labels)) {
      const first = label.ranks[axis.id]?.[0];
      if (first) counts[first]++;
    }
    const most = Math.max(1, ...Object.values(counts));
    const block = document.createElement("div");
    block.className = "tally";
    block.innerHTML = `<h2>${axis.label}</h2>` + axis.options.map((option) => `<div><span>${option.label}</span><b style="width:${(100 * counts[option.id]) / most}%"></b><em>${counts[option.id]}</em></div>`).join("");
    $("tallies").append(block);
  }
}

function show(index) {
  stop();
  state.index = Math.max(0, Math.min(sounds.length, index));
  save();
  // Rendering many sounds slowly fills memory, so the page starts over now
  // and then; it comes back to the same sound.
  if (rendersSinceLoad >= 80) return location.reload();
  const sound = sounds[state.index];
  draft = sound ? freshDraft(sound.id) : null;
  renderProgress();
  if (!sound) {
    $("axes").innerHTML = '<div class="panel">Every sound is labelled. Export your labels.</div>';
    return;
  }
  renderForm();
  // Browsers only start sound after a click or key, so the first sound
  // waits for Play; after that each one plays as it comes up.
  if (audio.state === "running") play().then(() => rendered(state.index + 1));
  else {
    $("status").textContent = "Press Play (or Space) to start";
    rendered(state.index);
  }
}

function saveAndNext() {
  if (!draft || !complete()) return;
  state.labels[sounds[state.index].id] = { ...draft, at: new Date().toISOString() };
  show(state.index + 1);
}

$("play").onclick = () => (source ? stop() : play());
$("save").onclick = saveAndNext;
$("skip").onclick = () => show(state.index + 1);
$("back").onclick = () => show(state.index - 1);
$("wordInput").addEventListener("keydown", (event) => {
  // Enter adds what's typed; Enter on an empty box saves.
  if (event.key !== "Enter") return;
  event.preventDefault();
  if ($("wordInput").value.trim()) addWords($("wordInput").value);
  else saveAndNext();
});
$("wordInput").addEventListener("blur", () => $("wordInput").value.trim() && addWords($("wordInput").value));
document.addEventListener("keydown", (event) => {
  if (event.target instanceof HTMLInputElement) return;
  const key = event.key.toLowerCase();
  if (key === " ") {
    event.preventDefault();
    source ? stop() : play();
  } else if (key === "enter") saveAndNext();
  else {
    const rating = ratings.find(([, , k]) => k === key);
    if (rating && draft) {
      draft.rating = rating[0];
      renderForm();
    }
  }
});

// Export: each labelled sound with its seed, real categories, Randomize's
// hidden picks and its patch, so the labels stand on their own.
$("export").onclick = () => {
  const rows = sounds.filter((sound) => state.labels[sound.id]).map((sound) => ({ ...sound, label: state.labels[sound.id] }));
  const blob = new Blob([JSON.stringify({ exported: new Date().toISOString(), count: rows.length, rows })], { type: "application/json" });
  const link = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: `audit-labels-${new Date().toISOString().slice(0, 10)}.json` });
  link.click();
  URL.revokeObjectURL(link.href);
};
$("import").onclick = () => $("importFile").click();
$("importFile").onchange = async () => {
  const file = $("importFile").files[0];
  if (!file) return;
  const { rows = [] } = JSON.parse(await file.text());
  for (const row of rows) state.labels[row.id] ??= row.label;
  save();
  renderProgress();
};

show(state.index);
