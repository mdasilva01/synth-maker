import { useEffect, useRef, useState } from "react";
import JSZip from "jszip";
import { ArrowLeft, Check, Download, Ear, Music, Play, RefreshCw, Square, Waves } from "lucide-react";
import { measureSoundCalibration } from "../audio/render.js";
import { audioBufferToWav } from "../audio/wav.js";
import { Oscilloscope } from "../components/Oscilloscope.jsx";
import { generateSong, TOTAL_STEPS } from "./generate.js";
import { measureTrackLevel, renderSongOffline, SongPlayer, trimFor } from "./player.js";
import { scoreSong } from "./score.js";
import { createCandidates } from "./sounds.js";
import "./song.css";


function newRound() {
  const song = generateSong();
  const offers = Object.fromEntries(song.tracks.map((track) => [track.id, createCandidates(song, track)]));
  return { song, offers };
}

function previewMidi(track) {
  const notes = track.pattern.notes.map((note) => note.midi).sort((a, b) => a - b);
  return notes[Math.floor(notes.length / 2)] ?? 60;
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// The track's part, drawn as a step grid (drums) or note blocks (melodic),
// with a playhead while it is audible.
function PatternView({ track, getPlayhead }) {
  const width = 640;
  const height = 46;
  const stepWidth = width / TOTAL_STEPS;
  const playheadRef = useRef(null);
  const notes = track.pattern.notes;
  const pitches = notes.map((note) => note.midi);
  const low = Math.min(...pitches);
  const high = Math.max(...pitches);
  const rowHeight = track.kind === "drum" ? height - 8 : Math.max(3, (height - 6) / Math.max(1, high - low + 1));

  useEffect(() => {
    let frame;
    function draw() {
      const position = getPlayhead?.();
      const line = playheadRef.current;
      if (line) {
        line.style.opacity = position === null || position === undefined ? 0 : 1;
        if (position !== null && position !== undefined) {
          line.setAttribute("x1", position * width);
          line.setAttribute("x2", position * width);
        }
      }
      frame = requestAnimationFrame(draw);
    }
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [getPlayhead]);

  return (
    <svg className="pattern-view" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
      {Array.from({ length: TOTAL_STEPS / 4 }, (_, beat) => (
        <rect key={beat} className={beat % 4 === 0 ? "pattern-beat bar" : "pattern-beat"} x={beat * 4 * stepWidth} y={0} width={4 * stepWidth - 1} height={height} />
      ))}
      {notes.map((note, i) =>
        track.kind === "drum" ? (
          <rect key={i} className="pattern-hit" x={note.step * stepWidth + 1} y={4 + (1 - note.velocity) * 10} width={Math.max(2, stepWidth - 2)} height={height - 8 - (1 - note.velocity) * 10} rx={2} />
        ) : (
          <rect
            key={i}
            className="pattern-note"
            x={note.step * stepWidth + 0.5}
            y={height - 3 - (note.midi - low + 1) * rowHeight}
            width={Math.max(2, note.length * stepWidth - 1)}
            height={rowHeight - 1}
            rx={1.5}
          />
        )
      )}
      <line ref={playheadRef} className="pattern-playhead" y1={0} y2={height} style={{ opacity: 0 }} />
    </svg>
  );
}

export default function SongApp() {
  const [{ song, offers }, setRound] = useState(newRound);
  // The sound the player last listened to, per track (0-2).
  const [selected, setSelected] = useState({});
  const [choices, setChoices] = useState({});
  const [partsOff, setPartsOff] = useState({});
  const [activeTrackId, setActiveTrackId] = useState(() => null);
  const [playing, setPlaying] = useState(null);
  const [revealed, setRevealed] = useState(false);
  const [score, setScore] = useState(null);
  const [shownPercent, setShownPercent] = useState(0);
  const [exporting, setExporting] = useState(null);
  const [preparing, setPreparing] = useState(false);
  const [player] = useState(() => new SongPlayer());
  const analyserRef = useRef(null);
  const calibrations = useRef(new Map());

  // Parts the player turned off are left out of the song, score and export.
  const partsOn = song.tracks.filter((track) => !partsOff[track.id]);
  const playedSong = { ...song, tracks: partsOn };
  const currentTrackId =
    (activeTrackId && !partsOff[activeTrackId] ? activeTrackId : null) ?? partsOn.find((track) => !choices[track.id])?.id ?? null;
  const allChosen = partsOn.length > 0 && partsOn.every((track) => choices[track.id]);

  useEffect(() => () => player.stop(), [player]);

  // Measure the open track's three sounds while the player looks at them, so
  // listening starts right away.
  useEffect(() => {
    if (!currentTrackId || revealed) return;
    const track = song.tracks.find((item) => item.id === currentTrackId);
    offers[currentTrackId].forEach((candidate) => entryFor(track, candidate));
  });

  // Count the score up when it appears.
  useEffect(() => {
    if (!score) return undefined;
    let frame;
    const started = performance.now();
    function step() {
      const t = Math.min(1, (performance.now() - started) / 1400);
      setShownPercent(Math.round(score.percent * (1 - (1 - t) ** 3)));
      if (t < 1) frame = requestAnimationFrame(step);
    }
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [score]);

  // A candidate's playback settings: its per-pitch calibration (drum-machine
  // hits are normalized when rendered) and a trim that matches how loud its
  // part plays to the role's level. Cached as promises, so work started
  // ahead of time is shared.
  function entryFor(track, candidate) {
    if (!calibrations.current.has(candidate)) {
      calibrations.current.set(
        candidate,
        (async () => {
          const calibration = candidate.sound.drum ? null : await measureSoundCalibration(candidate.sound, { perVoiceCompressor: false, light: true });
          const entry = { track, sound: candidate.sound, calibration };
          return { ...entry, trim: trimFor(track.role, await measureTrackLevel(song, entry)) };
        })()
      );
    }
    return calibrations.current.get(candidate);
  }

  async function connectScope() {
    await player.init(song);
    analyserRef.current = player.analyser;
  }

  async function hear(track, candidate, index) {
    setSelected({ ...selected, [track.id]: index });
    setPreparing(true);
    const entry = await entryFor(track, candidate);
    setPreparing(false);
    await connectScope();
    setPlaying({ kind: "preview", trackId: track.id, index });
    // Hold long enough to reach the sound's sustain (slow pads included);
    // the release and reverb then ring out on their own.
    const { attack, decay, release } = candidate.sound;
    const seconds = track.kind === "drum" ? 0.8 : Math.min(3, Math.max(1.8, attack + decay + 1));
    await player.preview(song, entry, { midi: previewMidi(track), seconds });
    setTimeout(() => setPlaying((current) => (current?.kind === "preview" ? null : current)), (seconds + release + 0.6) * 1000);
  }

  function choose(track, candidate) {
    setChoices({ ...choices, [track.id]: candidate });
    setActiveTrackId(null);
    // Nothing plays on choose; get the sound's level ready for the reveal.
    entryFor(track, candidate);
  }

  // Before the reveal, an Off part is left out of the song and the score.
  // After it, On/Off just mutes for listening (and export); the score stays
  // as revealed. A part left out before the reveal has no sound to turn on.
  function canToggle(track) {
    const isOff = Boolean(partsOff[track.id]);
    if (isOff) return !revealed || Boolean(choices[track.id]);
    return partsOn.length > 1;
  }

  function togglePart(track) {
    if (!canToggle(track)) return;
    const turningOff = !partsOff[track.id];
    setPartsOff({ ...partsOff, [track.id]: turningOff });
    if (revealed) player.setMuted(track.id, turningOff);
    if (turningOff && activeTrackId === track.id) setActiveTrackId(null);
  }

  // After the reveal, every chosen part plays, with Off parts muted, so any
  // part can come back in without restarting.
  async function playRevealed(muted) {
    const chosen = song.tracks.filter((track) => choices[track.id]);
    const entries = await Promise.all(chosen.map((track) => entryFor(track, choices[track.id])));
    await connectScope();
    setPlaying({ kind: "song" });
    await player.play({ ...song, tracks: chosen }, entries, { loop: true, muted: chosen.filter((track) => muted[track.id]).map((track) => track.id) });
  }

  async function reveal() {
    setPreparing(true);
    await Promise.all(partsOn.map((track) => entryFor(track, choices[track.id])));
    setPreparing(false);
    setRevealed(true);
    setScore(scoreSong(playedSong, choices, offers));
    await playRevealed(partsOff);
  }

  async function toggleSong() {
    if (playing?.kind === "song") {
      player.stop();
      setPlaying(null);
      return;
    }
    await playRevealed(partsOff);
  }

  function startNewSong() {
    player.stop();
    calibrations.current = new Map();
    setRound(newRound());
    setSelected({});
    setChoices({});
    setPartsOff({});
    setActiveTrackId(null);
    setPlaying(null);
    setRevealed(false);
    setScore(null);
    setShownPercent(0);
  }

  async function exportSong(stems) {
    setExporting(stems ? "stems" : "mix");
    try {
      const entries = await Promise.all(partsOn.map((track) => entryFor(track, choices[track.id])));
      const baseName = `fourier-song-${song.keyName.replace("#", "s")}-${song.scaleId}-${song.bpm}bpm`;
      if (!stems) {
        const buffer = await renderSongOffline(playedSong, entries, { passes: 2 });
        downloadBlob(audioBufferToWav(buffer, 60), `${baseName}.wav`);
      } else {
        const zip = new JSZip();
        for (const track of partsOn) {
          const buffer = await renderSongOffline(playedSong, entries, { passes: 2, soloTrackId: track.id });
          zip.file(`${baseName}-${track.id}.wav`, audioBufferToWav(buffer, 60));
        }
        downloadBlob(await zip.generateAsync({ type: "blob" }), `${baseName}-stems.zip`);
      }
    } finally {
      setExporting(null);
    }
  }

  const songPlayhead = () => (playing?.kind === "song" ? player.getPosition() : null);

  return (
    <main className="song-app">
      <header className="topbar song-topbar">
        <div className="topbar-row">
          <a className="patch-button" href="./" title="Back to the synth">
            <ArrowLeft size={14} />
            Synth
          </a>
          <div className="brand-inline">
            <Waves size={18} />
            <h1>Fourier Foundry · Song</h1>
          </div>
          <span className="topbar-spacer" />
          <button className="randomize-button" onClick={startNewSong}>
            <RefreshCw size={15} />
            New song
          </button>
        </div>

        <div className="song-facts">
          <span className="fact">
            <b>{song.keyName}</b> {song.scaleLabel}
          </span>
          <span className="fact">
            <b>{song.bpm}</b> BPM
          </span>
          <span className="fact">
            <b>{partsOn.length}</b>
            {partsOn.length === song.tracks.length ? "" : ` of ${song.tracks.length}`} tracks
          </span>
        </div>
      </header>

      <section className="song-stage">
        <div className="song-tracks">
          {song.tracks.map((track) => {
            const choice = choices[track.id];
            const isOff = Boolean(partsOff[track.id]);
            const isCurrent = !revealed && !isOff && track.id === currentTrackId;
            const picked = selected[track.id];
            const audible = playing?.kind === "song";
            const result = score?.breakdown.find((item) => item.trackId === track.id);

            return (
              <article key={track.id} className={`song-track ${choice ? "chosen" : ""} ${isCurrent ? "current" : ""} ${isOff ? "off" : ""} ${result ? `verdict-${result.verdict}` : ""}`}>
                <div className="song-track-head" onClick={() => !revealed && !isOff && setActiveTrackId(track.id)}>
                  <span className="song-track-role">{track.label}</span>
                  <span className="topbar-spacer" />
                  {isOff ? (
                    <span className="song-track-pending">{revealed && choice ? "muted" : "left out of the song"}</span>
                  ) : choice ? (
                    <span className="song-track-choice">
                      <Check size={13} />
                      Sound {offers[track.id].indexOf(choice) + 1}
                    </span>
                  ) : (
                    <span className="song-track-pending">{isCurrent ? "choosing…" : "needs a sound"}</span>
                  )}
                  <button
                    type="button"
                    className={isOff ? "toggle" : "toggle active"}
                    onClick={(event) => {
                      event.stopPropagation();
                      togglePart(track);
                    }}
                    disabled={!canToggle(track)}
                    title={
                      revealed
                        ? isOff && !choice
                          ? "Left out before the reveal"
                          : "Mute or unmute (doesn't change the score)"
                        : isOff
                          ? "Put this part back in the song"
                          : "Leave this part out of the song"
                    }
                  >
                    {isOff ? "Off" : "On"}
                  </button>
                </div>

                <PatternView track={track} getPlayhead={audible ? songPlayhead : null} />


                {isCurrent && (
                  <div className="candidate-card">
                    <div className="candidate-picks">
                      {offers[track.id].map((candidate, i) => {
                        const isPlaying = playing?.kind === "preview" && playing.trackId === track.id && playing.index === i;
                        return (
                          <button
                            key={i}
                            type="button"
                            className={`candidate-pick ${picked === i ? "selected" : ""} ${isPlaying ? "playing" : ""} ${choice === candidate ? "chosen" : ""}`}
                            onClick={() => hear(track, candidate, i)}
                            disabled={preparing}
                          >
                            <Ear size={16} />
                            Sound {i + 1}
                          </button>
                        );
                      })}
                    </div>
                    <button className="export-button choose-button" onClick={() => choose(track, offers[track.id][picked])} disabled={picked === undefined || preparing}>
                      <Check size={14} />
                      {picked === undefined ? "Listen, then choose" : `Choose sound ${picked + 1}`}
                    </button>
                  </div>
                )}
              </article>
            );
          })}
        </div>

        <aside className="song-side">
          <div className="visual-panel">
            <Oscilloscope analyserRef={analyserRef} />
          </div>

          {!revealed ? (
            <div className="song-panel">
              <h2>
                <Music size={16} />
                Build the song blind
              </h2>
              <p>Each track has a part you can see but not hear. Every track offers three sounds: listen to them on their own as often as you like, then choose one. You can go back and change a pick until the reveal.</p>
              <p>Nothing plays together until every track has a sound. Then you hear the whole song for the first time.</p>
              <p className="song-progress">
                {partsOn.filter((track) => choices[track.id]).length} / {partsOn.length} chosen
              </p>
              <button className="randomize-button reveal-button" onClick={reveal} disabled={!allChosen || preparing}>
                <Play size={15} />
                Reveal the song
              </button>
            </div>
          ) : (
            <div className="song-panel score-panel">
              <span className="score-label">Cohesion</span>
              <span className="score-value">{shownPercent}%</span>
              <div className="score-bar">
                <div className="score-fill" style={{ width: `${shownPercent}%` }} />
              </div>
              <div className="score-actions">
                <button className="patch-button" onClick={toggleSong}>
                  {playing?.kind === "song" ? <Square size={14} /> : <Play size={14} />}
                  {playing?.kind === "song" ? "Stop" : "Play"}
                </button>
                <button className="export-button" onClick={() => exportSong(false)} disabled={Boolean(exporting)}>
                  <Download size={14} />
                  {exporting === "mix" ? "Rendering…" : "Export WAV"}
                </button>
                <button className="patch-button" onClick={() => exportSong(true)} disabled={Boolean(exporting)}>
                  <Download size={14} />
                  {exporting === "stems" ? "Rendering…" : "Export stems"}
                </button>
              </div>
            </div>
          )}
        </aside>
      </section>
    </main>
  );
}

