// Band: a drums + bass + lead loop in the style, key and scale you pick, at
// the synth's BPM, with small seeded variations on the style as written.
// Each part's sound can be rolled new, nudged, copied from the synth, or
// linked to the synth to edit (it then follows the synth live). Stays mounted
// while hidden, so the band keeps playing while you edit a sound.
import { useEffect, useRef, useState } from "react";
import { Dices, Download, Link2, Pencil, Play, Shuffle, Square, Wand2, X } from "lucide-react";
import { measureSoundCalibration } from "../audio/render.js";
import { audioBufferToWav } from "../audio/wav.js";
import { upgradeSound } from "../lib/upgrade.js";
import { BandPlayer, measureDrumLevel, renderBand } from "../band/player.js";
import { bandScales, bandStyles } from "../band/patterns.js";
import { chordsLine, diatonicChords } from "../lib/melody.js";
import { createKit, createPartSound, createSynthKit, palettes, varyKit, varySound } from "../band/sounds.js";
import { SliderControl } from "./Controls.jsx";
import { InfoTip } from "./Explain.jsx";

const keyNames = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const partLabels = { drums: "Drums", bass: "Bass", lead: "Lead" };

const newVariation = () => 1 + Math.floor(Math.random() * 9998);

function newPart(role, paletteId, bpm) {
  const { sound, name } = createPartSound(role, paletteId, bpm);
  return { sound, name, calibration: null };
}

export default function BandPanel({ hidden, getAudioContext, getDestination, bpm, swing = 0, humanize = 0, synthSound, synthName, linkedPart, onEditInSynth, onUnlink, onClose }) {
  const [paletteId, setPaletteId] = useState(() => palettes[Math.floor(Math.random() * palettes.length)].id);
  const [styleId, setStyleId] = useState("house");
  const [keyRoot, setKeyRoot] = useState(9);
  const [scale, setScale] = useState("minor");
  const [parts, setParts] = useState(() => ({
    drums: createSynthKit(paletteId, bpm),
    bass: newPart("bass", paletteId, bpm),
    lead: newPart("lead", paletteId, bpm),
  }));
  const [volumes, setVolumes] = useState({ drums: 0, bass: 0, lead: 0 });
  const [mutes, setMutes] = useState({ drums: false, bass: false, lead: false });
  const [solos, setSolos] = useState({ drums: false, bass: false, lead: false });
  const [octaves, setOctaves] = useState({ bass: 0, lead: 0 });
  const [variation, setVariation] = useState(newVariation);
  // Synth drums use the synth's drum recipes; Machine is the older
  // sample-by-sample drum machine.
  const [drumEngine, setDrumEngine] = useState("synth");
  const newKit = (engine = drumEngine) => (engine === "synth" ? createSynthKit(paletteId, bpm) : createKit(paletteId));
  const [playing, setPlaying] = useState(false);
  const [exporting, setExporting] = useState(false);
  const playerRef = useRef(null);
  const playheadRef = useRef(null);

  // The player rereads the band every loop.
  const bandRef = useRef(null);
  useEffect(() => {
    bandRef.current = { parts, styleId, keyRoot, scale, bpm, swing, humanize, volumes, mutes, solos, octaves, variation };
  });

  // A part linked to the synth follows every edit there, so you hear it in
  // the band as you go.
  const syncedRef = useRef(null);
  useEffect(() => {
    if (!linkedPart) {
      syncedRef.current = null;
      return;
    }
    const json = JSON.stringify(synthSound);
    if (syncedRef.current === json) return;
    syncedRef.current = json;
    setParts((current) => ({ ...current, [linkedPart]: { ...current[linkedPart], sound: JSON.parse(json), name: `synth: ${synthName}` } }));
  }, [linkedPart, synthSound, synthName]);

  // Each synth drum's level, measured once, to balance the kit.
  const drumsPart = parts.drums;
  useEffect(() => {
    if (drumsPart.engine !== "synth") return undefined;
    let cancelled = false;
    Object.entries(drumsPart.kit)
      .filter(([, piece]) => piece.level === null)
      .forEach(([role, piece]) => {
        measureDrumLevel(piece.sound)
          .then((level) => {
            if (cancelled) return;
            setParts((current) => (current.drums.kit[role]?.sound === piece.sound ? { ...current, drums: { ...current.drums, kit: { ...current.drums.kit, [role]: { ...piece, level } } } } : current));
          })
          .catch(() => {});
      });
    return () => {
      cancelled = true;
    };
  }, [drumsPart]);

  // Loudness calibration for bass and lead, measured when their sound settles
  // (the old one stays meanwhile, so levels don't jump).
  const bassSound = parts.bass.sound;
  const leadSound = parts.lead.sound;
  useEffect(() => {
    let cancelled = false;
    const timer = setTimeout(() => {
      [
        ["bass", bassSound],
        ["lead", leadSound],
      ].forEach(([part, sound]) => {
        measureSoundCalibration(upgradeSound(sound), { weighting: "k" })
          .then((calibration) => {
            if (!cancelled) setParts((current) => (current[part].sound === sound ? { ...current, [part]: { ...current[part], calibration } } : current));
          })
          .catch(() => {});
      });
    }, 400);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [bassSound, leadSound]);

  // Playhead across the loop while playing.
  useEffect(() => {
    if (!playing) return undefined;
    let frame;
    const tick = () => {
      const progress = playerRef.current?.progress();
      if (playheadRef.current && progress !== null && progress !== undefined) playheadRef.current.style.left = `${progress * 100}%`;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing]);

  useEffect(() => () => playerRef.current?.stop(), []);

  function togglePlay() {
    if (playing) {
      playerRef.current?.stop();
      playerRef.current = null;
      setPlaying(false);
      return;
    }
    const player = new BandPlayer(getAudioContext(), getDestination(), () => bandRef.current);
    player.start();
    playerRef.current = player;
    setPlaying(true);
  }

  async function exportWav() {
    setExporting(true);
    try {
      const buffer = await renderBand(bandRef.current, { loops: 2 });
      const url = URL.createObjectURL(audioBufferToWav(buffer));
      const link = document.createElement("a");
      const style = bandStyles.find((item) => item.id === styleId)?.label ?? "band";
      link.href = url;
      link.download = `Foliage_${style}_${keyNames[keyRoot].replace("#", "sharp")}_${scale}_${bpm}bpm.wav`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } finally {
      setExporting(false);
    }
  }

  // Replacing a linked part's sound ends the link.
  const setPart = (part, value) => {
    if (part === linkedPart) onUnlink();
    setParts((current) => ({ ...current, [part]: { ...value, calibration: value.calibration ?? current[part].calibration ?? null } }));
  };

  function partCard(part) {
    const value = parts[part];
    const isDrums = part === "drums";
    return (
      <section key={part} className={`band-part ${mutes[part] ? "is-muted" : ""} ${linkedPart === part ? "is-linked" : ""}`}>
        <header>
          <h3>{partLabels[part]}</h3>
          <span className="band-part-name">{value.name}</span>
          <button
            type="button"
            className={solos[part] ? "toggle active" : "toggle"}
            aria-pressed={solos[part]}
            onClick={() => setSolos((current) => ({ ...current, [part]: !current[part] }))}
            title={solos[part] ? `Stop soloing ${partLabels[part]}` : `Solo ${partLabels[part]}: hear only the soloed parts`}
          >
            Solo
          </button>
          <button
            type="button"
            className={mutes[part] ? "toggle" : "toggle active"}
            aria-pressed={!mutes[part]}
            onClick={() => setMutes((current) => ({ ...current, [part]: !current[part] }))}
            title={mutes[part] ? `Unmute ${partLabels[part]}` : `Mute ${partLabels[part]}`}
          >
            {mutes[part] ? "Off" : "On"}
          </button>
        </header>
        <div className="band-part-actions">
          <button type="button" className="patch-button" onClick={() => setPart(part, isDrums ? newKit() : newPart(part, paletteId, bpm))} title={`Roll a new ${isDrums ? "kit" : "sound"} in the ${palettes.find((item) => item.id === paletteId)?.label} vibe`}>
            <Dices size={14} />
            {isDrums ? "New kit" : "New sound"}
          </button>
          <button
            type="button"
            className="patch-button"
            onClick={() => setPart(part, isDrums ? varyKit(value) : { ...value, sound: varySound(value.sound), name: value.name.replace(/ \(varied\)$/, "") + " (varied)" })}
            title={`Change this ${isDrums ? "kit" : "sound"} a little, keeping its character`}
          >
            <Shuffle size={14} />
            Vary
          </button>
          {!isDrums && (
            <>
              <button
                type="button"
                className="patch-button"
                onClick={() => setPart(part, { sound: JSON.parse(JSON.stringify(synthSound)), name: `synth: ${synthName}` })}
                title="Copy the sound currently in the synth into this part"
              >
                <Wand2 size={14} />
                Copy synth sound
              </button>
              {linkedPart === part ? (
                <button type="button" className="patch-button active" onClick={onUnlink} title="This part follows the synth live. Press to keep the sound as it is and stop following">
                  <Link2 size={14} />
                  Linked: unlink
                </button>
              ) : (
                <button
                  type="button"
                  className="patch-button"
                  onClick={() => onEditInSynth(upgradeSound(value.sound), `Band ${part}`, part)}
                  title="Open this part's sound in the synth. Your edits play in the band as you make them; come back with the Band button"
                >
                  <Pencil size={14} />
                  Edit in synth
                </button>
              )}
            </>
          )}
        </div>
        {isDrums && (
          <label className="select-label band-octave" title="Synth: drums built from the synth's own drum recipes. Machine: the older drum machine, sample by sample">
            Drums
            <select
              value={drumEngine}
              onChange={(e) => {
                setDrumEngine(e.target.value);
                setPart("drums", newKit(e.target.value));
              }}
            >
              <option value="synth">Synth</option>
              <option value="machine">Machine</option>
            </select>
          </label>
        )}
        {!isDrums && (
          <label className="select-label band-octave" title="Moves this part's notes up or down whole octaves">
            Octave
            <select value={octaves[part]} onChange={(e) => setOctaves((current) => ({ ...current, [part]: Number(e.target.value) }))}>
              {[-2, -1, 0, 1, 2].map((shift) => (
                <option key={shift} value={shift}>
                  {shift > 0 ? `+${shift}` : shift}
                </option>
              ))}
            </select>
          </label>
        )}
        <SliderControl label="Volume" value={volumes[part]} min={-24} max={6} step={0.5} unit="dB" decimals={1} onChange={(db) => setVolumes((current) => ({ ...current, [part]: db }))} />
      </section>
    );
  }

  return (
    <div className="band-panel" hidden={hidden}>
      <header className="band-header">
        <div>
          <h2>
            Band <InfoTip id="band" />
          </h2>
          <p>A drums, bass and lead loop at {bpm} BPM, a little different with each variation. Change anything while it plays: it applies from the next loop. Solo a part to hear it alone.</p>
        </div>
        <button type="button" className="patch-button icon-only" onClick={onClose} aria-label="Back to the synth" title="Back to the synth (the band keeps playing)">
          <X size={14} />
        </button>
      </header>

      <div className="band-transport">
        <button type="button" className={`randomize-button ${playing ? "is-playing" : ""}`} onClick={togglePlay}>
          {playing ? <Square size={14} /> : <Play size={14} />}
          {playing ? "Stop" : "Play"}
        </button>
        <button type="button" className="export-button" onClick={exportWav} disabled={exporting}>
          <Download size={14} />
          {exporting ? "Rendering…" : "Export WAV"}
        </button>
        <button type="button" className="patch-button" onClick={() => setVariation(newVariation())} title="Small new changes to the style as written: ghost hats, a pickup kick, a fill, bass jumps, lead notes">
          <Dices size={14} />
          New variation
        </button>
        <button type="button" className={`patch-button ${variation === 0 ? "active" : ""}`} onClick={() => setVariation(0)} title="Play the style exactly as written">
          As written
        </button>
        <div className="band-progress" aria-hidden="true">
          {playing && <i ref={playheadRef} className="band-playhead" />}
        </div>
      </div>

      <div className="band-settings">
        <div className="choice-label">
          Style <InfoTip id="bandStyle" choice={styleId} />
        </div>
        <div className="segmented wrap">
          {bandStyles.map((style) => (
            <button key={style.id} type="button" title={style.note} className={styleId === style.id ? "active" : ""} onClick={() => setStyleId(style.id)}>
              {style.label}
            </button>
          ))}
        </div>
        <div className="band-selects">
          <label className="select-label">
            Key
            <select value={keyRoot} onChange={(e) => setKeyRoot(Number(e.target.value))}>
              {keyNames.map((name, index) => (
                <option key={name} value={index}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className="select-label">
            Scale
            <select value={scale} onChange={(e) => setScale(e.target.value)}>
              {bandScales.map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className="select-label" title="The character New sound and New kit roll in">
            Vibe
            <select value={paletteId} onChange={(e) => setPaletteId(e.target.value)}>
              {palettes.map((palette) => (
                <option key={palette.id} value={palette.id}>
                  {palette.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="band-chords">
          Chords in {keyNames[keyRoot]} {scale}: {chordsLine(keyRoot, scale)}. The {bandStyles.find((style) => style.id === styleId)?.label} loop uses{" "}
          {bandStyles
            .find((style) => style.id === styleId)
            ?.progression.map((degree) => diatonicChords(keyRoot, scale)[degree].name)
            .join(" → ")}
          .
        </p>
      </div>

      {["drums", "bass", "lead"].map(partCard)}
    </div>
  );
}
