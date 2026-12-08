import { useEffect, useMemo, useRef, useState } from "react";
import { Download, MessageSquare, Play, Save, Trash2 } from "lucide-react";
import {
  buildCheckupExport,
  checkupPasses,
  checkupProgress,
  checkupRatings,
  checkupKeyShift,
  checkupRound,
  checkupScope,
  checkupScopeLabel,
  checkupSeeds,
  checkupSound,
  checkupSoundId,
  checkupTags,
  checkupTotal,
  columnLabel,
  columnNumber,
  fingerprintOf,
  loadCheckupComments,
  loadCheckupRatings,
  newCheckupComment,
  saveCheckupComments,
  saveCheckupRatings,
} from "../lib/checkup.js";
import { synthTypeOptions } from "../lib/patchDefaults.js";
import { buildPatchDownload, writePatch } from "../lib/patchFile.js";
import { typePhrase } from "../lib/phrases.js";
import { downloadFile } from "../lib/download.js";
import { isTextEntry } from "../lib/dom.js";
import { renderPatch } from "../audio/batch.js";

const typeLabel = (id) => synthTypeOptions.find((option) => option.id === id)?.label ?? id;

// --- Playback -----------------------------------------------------------------
// Each sound is rendered offline through the engine (audio/batch.js) playing
// its Type's phrase, then played from the buffer. Every render has its own
// short-lived audio context, so nothing builds up in a live one. Renders run
// one at a time, and only the next couple are rendered ahead. A rendered
// sound (a few MB) is let go `keepSeconds` after it was last asked for or
// played, and at most `maxKept` are held at once.

const maxKept = 8;
const keepSeconds = 10;
const renders = new Map(); // sound id -> Promise<AudioBuffer>, oldest first
const lastUsed = new Map(); // sound id -> when it was last asked for or finished playing

function forget(id) {
  renders.delete(id);
  lastUsed.delete(id);
  const index = queue.findIndex((queued) => queued.sound.id === id);
  if (index >= 0) queue.splice(index, 1);
}

// Every few seconds, let go of what hasn't been used for a while (but not
// what's playing).
setInterval(() => {
  const cutoff = Date.now() - keepSeconds * 1000;
  for (const [id, at] of lastUsed) if (at < cutoff && id !== playingId) forget(id);
}, 2000);
const queue = [];
let rendering = false;
let playContext = null;
let playing = null;
let playingId = null;

async function pump() {
  if (rendering) return;
  rendering = true;
  while (queue.length) {
    const job = queue.shift();
    try {
      const phrase = typePhrase(job.sound.type).map((event) => ({ ...event, keys: event.keys.map((key) => key + checkupKeyShift) }));
      const { buffer } = await renderPatch(job.sound.patch, { phrase });
      job.resolve(buffer);
    } catch (error) {
      renders.delete(job.sound.id);
      job.reject(error);
    }
  }
  rendering = false;
}

// The sound's rendered buffer, rendering it if needed (`first` puts it at
// the front of the queue).
function rendered(sound, first = false) {
  lastUsed.set(sound.id, Date.now());
  if (renders.has(sound.id)) {
    // Recently used: move to the newest end, and to the queue's front.
    const job = renders.get(sound.id);
    renders.delete(sound.id);
    renders.set(sound.id, job);
    if (first) {
      const index = queue.findIndex((item) => item.sound.id === sound.id);
      if (index > 0) queue.unshift(...queue.splice(index, 1));
    }
    return job;
  }
  let resolve;
  let reject;
  const job = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  job.catch(() => {});
  renders.set(sound.id, job);
  const item = { sound, resolve, reject };
  if (first) queue.unshift(item);
  else queue.push(item);
  // Forget the oldest, and drop it from the queue if it hadn't started.
  while (renders.size > maxKept) forget(renders.keys().next().value);
  pump();
  return job;
}

function stopPlaying() {
  try {
    playing?.stop();
  } catch {
    // Already ended.
  }
  playing = null;
  playingId = null;
}

// Plays the sound once rendered, unless another was asked for meanwhile.
let wanted = null;
async function playSound(sound, onStatus) {
  wanted = sound.id;
  stopPlaying();
  playContext ??= new AudioContext();
  playContext.resume();
  onStatus("rendering");
  let buffer;
  try {
    buffer = await rendered(sound, true);
  } catch {
    if (wanted === sound.id) onStatus("failed");
    return;
  }
  if (wanted !== sound.id) return;
  const source = playContext.createBufferSource();
  source.buffer = buffer;
  source.connect(playContext.destination);
  source.onended = () => {
    source.disconnect();
    // The ten seconds start when it stops playing.
    lastUsed.set(sound.id, Date.now());
    if (playing === source) {
      playing = null;
      playingId = null;
      onStatus("idle");
    }
  };
  source.start();
  playing = source;
  playingId = sound.id;
  onStatus("playing");
}

// The page's JavaScript memory, where the browser says (Chrome only).
function useMemoryReadout() {
  const [megabytes, setMegabytes] = useState(null);
  useEffect(() => {
    if (!performance.memory) return undefined;
    const read = () => setMegabytes(Math.round(performance.memory.usedJSHeapSize / 1048576));
    read();
    const timer = setInterval(read, 2000);
    return () => clearInterval(timer);
  }, []);
  return megabytes;
}

function loadState() {
  return { ratings: loadCheckupRatings(), comments: loadCheckupComments() };
}

// Comments on one scope: the list, then a box to add one (Enter adds,
// Shift+Enter starts a new line).
function CommentThread({ comments, onAdd, onDelete, placeholder }) {
  const [draft, setDraft] = useState("");
  function add() {
    if (!draft.trim()) return;
    onAdd(draft.trim());
    setDraft("");
  }
  return (
    <div className="checkup-thread">
      {comments.length > 0 && (
        <ul className="checkup-comments">
          {comments.map((comment) => (
            <li key={comment.id}>
              <p>{comment.text}</p>
              <span className="checkup-comment-meta">
                {new Date(comment.at).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" })}
                <button type="button" className="checkup-icon" onClick={() => onDelete(comment.id)} aria-label="Delete comment" title="Delete comment">
                  <Trash2 size={12} />
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <textarea
        className="checkup-text"
        placeholder={placeholder}
        value={draft}
        rows={2}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && !event.shiftKey) {
            event.preventDefault();
            add();
          }
        }}
      />
      <button type="button" className="checkup-add" onClick={add} disabled={!draft.trim()}>
        Add comment
      </button>
    </div>
  );
}

// The sound check-up, round 2 (lib/checkup.js), on its own page
// (checkup.html; the File menu opens it in a new tab). Pick a pass and a
// Type; each row is one option, each column one seed with its own other
// choices. Clicking a cell plays it; rate it (G, O, B), tag it, and it moves
// to the next. Space plays it again, the arrow keys move. Comments go on the
// sound, its row, its Type, the pass or the whole check-up.
export function CheckupPage() {
  const [passId, setPassId] = useState(checkupPasses[0].id);
  const pass = checkupPasses.find((item) => item.id === passId);
  const [type, setType] = useState(pass.types[0]);
  const [selected, setSelected] = useState(null); // { option, seed }
  const [{ ratings, comments }, setState] = useState(loadState);
  const [saveFailed, setSaveFailed] = useState(false);
  const [commentTab, setCommentTab] = useState("sound");
  const [showAll, setShowAll] = useState(false);
  const [status, setStatus] = useState("idle");
  const memory = useMemoryReadout();

  const seeds = checkupSeeds(passId, type);
  const cells = useMemo(
    () => pass.options.flatMap((option) => checkupSeeds(passId, type).map((seed) => ({ option: option.id, seed }))),
    [pass, passId, type]
  );
  const selectedId = selected ? checkupSoundId(passId, type, selected.option, selected.seed) : null;
  const entry = selectedId ? ratings[selectedId] ?? {} : {};
  const commentsOn = (scope) => comments.filter((comment) => comment.scope === scope);
  const optionLabel = (id) => pass.options.find((option) => option.id === id)?.label ?? id;

  function setRatings(update) {
    setState((current) => {
      const next = update(current.ratings);
      setSaveFailed(!saveCheckupRatings(next));
      return { ...current, ratings: next };
    });
  }

  function setComments(update) {
    setState((current) => {
      const next = update(current.comments);
      setSaveFailed(!saveCheckupComments(next));
      return { ...current, comments: next };
    });
  }

  function choosePass(id) {
    const next = checkupPasses.find((item) => item.id === id);
    setPassId(id);
    if (!next.types.includes(type)) setType(next.types[0]);
    setSelected(null);
  }

  function chooseType(id) {
    setType(id);
    setSelected(null);
  }

  // Plays the cell, and renders the next two cells of the grid ahead.
  function select(cell, where = { passId, type }) {
    setSelected(cell);
    playSound(checkupSound(where.passId, where.type, cell.option, cell.seed), setStatus);
    const gridCells = checkupPasses
      .find((item) => item.id === where.passId)
      .options.flatMap((option) => checkupSeeds(where.passId, where.type).map((seed) => ({ option: option.id, seed })));
    const index = gridCells.findIndex((item) => item.option === cell.option && item.seed === cell.seed);
    for (const next of gridCells.slice(index + 1, index + 3)) rendered(checkupSound(where.passId, where.type, next.option, next.seed));
  }

  function replay() {
    if (selected) playSound(checkupSound(passId, type, selected.option, selected.seed), setStatus);
  }

  function update(changes) {
    if (!selected) return;
    const sound = checkupSound(passId, type, selected.option, selected.seed);
    setRatings((current) => ({
      ...current,
      [sound.id]: { tags: [], ...current[sound.id], ...changes, fingerprint: fingerprintOf(sound.patch), at: Date.now() },
    }));
  }

  // After a rating, on to the next unrated sound of this Type.
  function rate(rating) {
    if (!selected) return;
    update({ rating });
    const index = cells.findIndex((cell) => cell.option === selected.option && cell.seed === selected.seed);
    const rated = (cell) => ratings[checkupSoundId(passId, type, cell.option, cell.seed)]?.rating;
    const nextCell = cells.slice(index + 1).find((cell) => !rated(cell)) ?? cells.slice(0, index).find((cell) => !rated(cell));
    if (nextCell) select(nextCell);
  }

  function toggleTag(tag) {
    const tags = entry.tags ?? [];
    update({ tags: tags.includes(tag) ? tags.filter((item) => item !== tag) : [...tags, tag] });
  }

  function move(dRow, dCol) {
    const options = pass.options.map((option) => option.id);
    const row = selected ? options.indexOf(selected.option) : 0;
    const col = selected ? seeds.indexOf(selected.seed) : 0;
    const nextRow = Math.max(0, Math.min(options.length - 1, row + dRow));
    const nextCol = Math.max(0, Math.min(seeds.length - 1, col + dCol));
    select({ option: options[nextRow], seed: seeds[nextCol] });
  }

  // The selected sound as a patch file, to open in Foliage (File, Import).
  function savePatch() {
    if (!selected) return;
    const sound = checkupSound(passId, type, selected.option, selected.seed);
    const name = `${typeLabel(type)} ${optionLabel(selected.option)} ${columnNumber(passId, selected.seed)}`;
    const { blob, fileName } = buildPatchDownload({ json: { ...writePatch(sound.patch), name }, safeName: `checkup-${passId}-${type}-${selected.option}-${columnNumber(passId, selected.seed)}` });
    downloadFile(blob, fileName);
  }

  // Jumps to what a comment is about (from the list of all comments).
  function goToScope(scope) {
    const [scopePass, scopeType, option, seed] = scope.split(":");
    if (!checkupPasses.some((item) => item.id === scopePass)) {
      setCommentTab("general");
      setShowAll(false);
      return;
    }
    setPassId(scopePass);
    const nextType = scopeType ?? checkupPasses.find((item) => item.id === scopePass).types[0];
    setType(nextType);
    if (option && seed) {
      select({ option, seed: Number(seed) }, { passId: scopePass, type: nextType });
      setCommentTab("sound");
    } else {
      if (option) setSelected({ option, seed: checkupSeeds(scopePass, nextType)[0] });
      else setSelected(null);
      setCommentTab(option ? "row" : scopeType ? "type" : "pass");
    }
    setShowAll(false);
  }

  function exportRatings() {
    const json = buildCheckupExport(ratings, comments);
    const blob = new Blob([JSON.stringify(json, null, 2)], { type: "application/json" });
    downloadFile(blob, `foliage-checkup-${checkupRound}-${new Date().toISOString().slice(0, 10)}.json`);
  }

  const keyHandler = useRef(null);
  function handleKey(event) {
    if (event.metaKey || event.ctrlKey || event.altKey || isTextEntry(event.target)) return;
    const key = event.key.toLowerCase();
    const rating = checkupRatings.find((item) => item.key === key);
    if (rating) {
      event.preventDefault();
      rate(rating.id);
    } else if (key === " ") {
      event.preventDefault();
      if (selected) replay();
      else move(0, 0);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      move(0, 1);
    } else if (event.key === "ArrowLeft") {
      event.preventDefault();
      move(0, -1);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      move(1, 0);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      move(-1, 0);
    }
  }
  useEffect(() => {
    keyHandler.current = handleKey;
  });
  useEffect(() => {
    const handle = (event) => keyHandler.current?.(event);
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  }, []);

  const overall = checkupPasses.reduce((sum, item) => sum + checkupProgress(ratings, item.id).done, 0);
  const passProgress = checkupProgress(ratings, passId);

  // The comment scopes for what's selected, narrowest first.
  const scopes = [
    selected && { id: "sound", label: "This sound", scope: checkupScope.sound(passId, type, selected.option, selected.seed) },
    selected && { id: "row", label: `${optionLabel(selected.option)} row`, scope: checkupScope.row(passId, type, selected.option) },
    { id: "type", label: typeLabel(type), scope: checkupScope.type(passId, type) },
    { id: "pass", label: `${pass.label} pass`, scope: checkupScope.pass(passId) },
    { id: "general", label: "General", scope: checkupScope.general() },
  ].filter(Boolean);
  const activeScope = scopes.find((item) => item.id === commentTab) ?? scopes[0];
  const sortedComments = [...comments].sort((a, b) => b.at - a.at);
  const statusText = { rendering: "Rendering…", playing: "Playing", failed: "Couldn't render this one", idle: "" }[status];

  return (
    <div className="checkup-page" aria-label="Sound check-up">
      <header className="checkup-header">
        <h1>Sound check-up</h1>
        <span className="checkup-count">
          Round {checkupRound} · {overall} of {checkupTotal()} rated · {comments.length} comment{comments.length === 1 ? "" : "s"}
          {memory != null && <> · page memory {memory} MB</>}
        </span>
        <button type="button" className="checkup-button" onClick={exportRatings} title="Download ratings and comments (JSON)">
          <Download size={14} /> Export
        </button>
      </header>

      <nav className="checkup-sidebar" aria-label="Passes and Types">
        <div className="checkup-passes" role="tablist">
          {checkupPasses.map((item) => {
            const { done, total } = checkupProgress(ratings, item.id);
            return (
              <button key={item.id} type="button" role="tab" aria-selected={item.id === passId} className={item.id === passId ? "active" : ""} onClick={() => choosePass(item.id)}>
                <span>{item.label}</span> <small>{done}/{total}</small>
              </button>
            );
          })}
        </div>
        <p className="checkup-note">{pass.note}</p>
        <div className="checkup-types">
          {pass.types.map((id) => {
            const { done, total } = checkupProgress(ratings, passId, id);
            return (
              <button key={id} type="button" className={`${id === type ? "active" : ""} ${done === total ? "complete" : ""}`} onClick={() => chooseType(id)}>
                <span>{typeLabel(id)}</span> <small>{done}/{total}</small>
              </button>
            );
          })}
        </div>
      </nav>

      <main className="checkup-main">
        <h2>
          {typeLabel(type)} <small>· {pass.label} · {passProgress.done}/{passProgress.total} rated in this pass</small>
        </h2>
        <table className="checkup-grid">
          <thead>
            <tr>
              <th>{pass.label}</th>
              {seeds.map((seed) => (
                <th key={seed}>
                  #{columnNumber(passId, seed)}
                  <small className="checkup-column">{columnLabel(passId, type, seed)}</small>
                </th>
              ))}
              <th aria-label="Row comments" />
            </tr>
          </thead>
          <tbody>
            {pass.options.map((option) => {
              const rowComments = commentsOn(checkupScope.row(passId, type, option.id)).length;
              return (
                <tr key={option.id} className={selected?.option === option.id ? "is-current" : ""}>
                  <th title={option.note}>{option.label}</th>
                  {seeds.map((seed) => {
                    const id = checkupSoundId(passId, type, option.id, seed);
                    const cellEntry = ratings[id];
                    const cellComments = commentsOn(id).length;
                    const isSelected = selectedId === id;
                    return (
                      <td key={seed}>
                        <button
                          type="button"
                          className={`checkup-cell ${cellEntry?.rating ? `is-${cellEntry.rating}` : ""} ${isSelected ? "selected" : ""}`}
                          onClick={() => select({ option: option.id, seed })}
                          aria-label={`${option.label}, column ${columnNumber(passId, seed)}${cellEntry?.rating ? `, rated ${cellEntry.rating}` : ""}${cellComments ? `, ${cellComments} comments` : ""}`}
                          aria-pressed={isSelected}
                        >
                          {cellEntry?.tags?.length ? <span className="checkup-cell-tags">{cellEntry.tags.length}</span> : null}
                          {cellComments ? <MessageSquare size={11} /> : null}
                        </button>
                      </td>
                    );
                  })}
                  <td>
                    <button
                      type="button"
                      className={`checkup-icon ${rowComments ? "has-comments" : ""}`}
                      onClick={() => {
                        setSelected((current) => (current?.option === option.id ? current : { option: option.id, seed: seeds[0] }));
                        setCommentTab("row");
                        setShowAll(false);
                      }}
                      aria-label={`Comments on the ${option.label} row`}
                      title={`Comment on ${option.label} for ${typeLabel(type)}`}
                    >
                      <MessageSquare size={13} />
                      {rowComments ? <small>{rowComments}</small> : null}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className="checkup-note">Click a sound to hear it. G good, O OK, B bad, Space plays it again, arrows move.</p>
        {saveFailed && <p className="checkup-note checkup-warning">Couldn&apos;t save in this browser: export to keep your work.</p>}
      </main>

      <aside className="checkup-detail">
        {selected ? (
          <section className="checkup-sound">
            <div className="checkup-detail-head">
              <strong>
                {typeLabel(type)} · {optionLabel(selected.option)} · #{columnNumber(passId, selected.seed)}
              </strong>
              <span className="checkup-actions">
                <button type="button" className="checkup-button" onClick={replay} title="Play again (Space)">
                  <Play size={13} /> Play
                </button>
                <button type="button" className="checkup-button" onClick={savePatch} title="Download this sound as a patch file, to open in Foliage (File, Import)">
                  <Save size={13} /> Patch
                </button>
              </span>
            </div>
            <p className="checkup-note">
              {columnLabel(passId, type, selected.seed)}
              {statusText && <> · {statusText}</>}
            </p>
            <div className="checkup-rate">
              {checkupRatings.map((item) => (
                <button key={item.id} type="button" className={`is-${item.id} ${entry.rating === item.id ? "active" : ""}`} onClick={() => rate(item.id)} title={`${item.label} (${item.key.toUpperCase()})`}>
                  {item.label} <kbd>{item.key.toUpperCase()}</kbd>
                </button>
              ))}
            </div>
            <div className="checkup-tags">
              {checkupTags.map((tag) => (
                <button key={tag.id} type="button" className={(entry.tags ?? []).includes(tag.id) ? "active" : ""} onClick={() => toggleTag(tag.id)} aria-pressed={(entry.tags ?? []).includes(tag.id)}>
                  {tag.label}
                </button>
              ))}
            </div>
          </section>
        ) : (
          <p className="checkup-note">Pick a sound to rate and tag it.</p>
        )}

        <section className="checkup-comment-panel">
          <div className="checkup-comment-head">
            <h3>Comments</h3>
            <button type="button" className={`checkup-link ${showAll ? "active" : ""}`} onClick={() => setShowAll((value) => !value)}>
              {showAll ? "Back" : `All (${comments.length})`}
            </button>
          </div>
          {showAll ? (
            sortedComments.length ? (
              <ul className="checkup-comments checkup-all">
                {sortedComments.map((comment) => (
                  <li key={comment.id}>
                    <button type="button" className="checkup-link" onClick={() => goToScope(comment.scope)}>
                      {checkupScopeLabel(comment.scope)}
                    </button>
                    <p>{comment.text}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="checkup-note">No comments yet.</p>
            )
          ) : (
            <>
              <div className="checkup-scopes" role="tablist">
                {scopes.map((item) => {
                  const count = commentsOn(item.scope).length;
                  return (
                    <button key={item.id} type="button" role="tab" aria-selected={item.id === activeScope.id} className={item.id === activeScope.id ? "active" : ""} onClick={() => setCommentTab(item.id)}>
                      {item.label}
                      {count ? <small> {count}</small> : null}
                    </button>
                  );
                })}
              </div>
              <CommentThread
                key={activeScope.scope}
                comments={commentsOn(activeScope.scope)}
                placeholder={`Comment on ${checkupScopeLabel(activeScope.scope)}`}
                onAdd={(text) => setComments((current) => [...current, newCheckupComment(activeScope.scope, text)])}
                onDelete={(id) => setComments((current) => current.filter((comment) => comment.id !== id))}
              />
            </>
          )}
        </section>
      </aside>
    </div>
  );
}
