import { useState } from "react";
import { control, ranges } from "../lib/ranges.js";
import { Plus, X } from "lucide-react";
import { Section } from "./Section.jsx";
import { SliderControl } from "./Controls.jsx";
import { RateControl } from "./RateControl.jsx";
import { ChoiceLabel, InfoTip } from "./Explain.jsx";
import { ShapeEditor, WavePreview } from "./ShapeEditor.jsx";
import { modulatorPreviewValues } from "../lib/visuals.js";
import { buildPreset, shaperDivisions } from "../lib/shapes.js";
import {
  createEnvelope,
  createLfo,
  curveShapePresets,
  defaultRouteAmount,
  freeLfoRange,
  getModTarget,
  getModulatorLabel,
  listModTargets,
  modTargetLabel,
  lfoWaves,
  maxEnvelopes,
  maxLfos,
  maxRoutes,
  nextModulatorId,
} from "../lib/modulation.js";

function formatAmount(route, oscillators) {
  const target = getModTarget(route.target);
  if (!target) return route.target;
  const value = Number(route.amount.toFixed(target.decimals));
  return `${modTargetLabel(route.target, oscillators)} ${value > 0 ? "+" : ""}${value}${target.unit === "%" ? "%" : ` ${target.unit}`}`;
}

// A free LFO's timing is its rate in Hz; every other modulator follows the
// BPM, so its timing is a note length.
function timingLabel(modulator) {
  if (modulator.kind === "lfo" && modulator.free) return `${Number(modulator.rate).toFixed(modulator.rate < 1 ? 2 : 1)} Hz`;
  return shaperDivisions[modulator.division]?.label ?? modulator.division;
}

const previewValues = (modulator) => modulatorPreviewValues(modulator);

// The list of LFOs and envelopes. Each card edits its modulator and shows
// where it is routed; "Route to" adds a route, which the Routing panel owns.
// `routingDisabled` (Routing locked) blocks anything here that would add or
// remove routes.
export function ModulatorsPanel({ modulation, oscillators = [], onChange, getPlayhead, disabled = false, routingDisabled = false }) {
  const { modulators, routes } = modulation;
  const targetGroups = listModTargets({ oscillators, modulators });
  const [openIds, setOpenIds] = useState(() => new Set(modulators.slice(0, 1).map((item) => item.id)));
  const lfoCount = modulators.filter((item) => item.kind === "lfo").length;
  const envCount = modulators.length - lfoCount;

  function toggleOpen(id) {
    setOpenIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function update(id, changes) {
    onChange({ modulators: modulators.map((item) => (item.id === id ? { ...item, ...changes } : item)), routes });
  }

  function add(kind) {
    const id = nextModulatorId(modulators, kind);
    const modulator = kind === "lfo" ? createLfo(id) : createEnvelope(id);
    onChange({ modulators: [...modulators, modulator], routes });
    setOpenIds((current) => new Set(current).add(id));
  }

  function remove(id) {
    onChange({ modulators: modulators.filter((item) => item.id !== id), routes: routes.filter((route) => route.source !== id) });
  }

  function addRoute(id, target) {
    if (!target || routingDisabled || routes.length >= maxRoutes) return;
    onChange({ modulators, routes: [...routes, { source: id, target, amount: defaultRouteAmount(target) }] });
  }

  return (
    <div className="modulators">
      {modulators.length === 0 && <p className="section-note">No modulators yet. Add an LFO or an envelope, then route it to something.</p>}

      {modulators.map((modulator) => {
        const label = getModulatorLabel(modulator.id);
        const ownRoutes = routes.filter((route) => route.source === modulator.id);
        const set = (changes) => update(modulator.id, changes);
        const bipolar = modulator.polarity === "bipolar";
        const on = modulator.enabled !== false;

        return (
          <Section
            key={modulator.id}
            level={2}
            title={label}
            info={modulator.kind}
            preview={<WavePreview values={previewValues(modulator)} />}
            summary={`${on ? "" : "off · "}${modulator.kind === "lfo" || modulator.style === "curve" ? timingLabel(modulator) : "ADSR"} · ${ownRoutes.length ? ownRoutes.map((route) => formatAmount(route, oscillators)).join(", ") : "not routed"}`}
            open={openIds.has(modulator.id)}
            onToggle={() => toggleOpen(modulator.id)}
            enabled={on}
            actions={
              <>
                <button
                  type="button"
                  className={on ? "toggle active" : "toggle"}
                  onClick={() => set({ enabled: !on })}
                  disabled={disabled}
                  aria-pressed={on}
                  title={`${on ? "Switch off" : "Switch on"} ${label} (its routes stay)`}
                >
                  {on ? "On" : "Off"}
                </button>
                <button
                  type="button"
                  className="mod-slot-remove"
                  onClick={() => remove(modulator.id)}
                  disabled={disabled || (routingDisabled && ownRoutes.length > 0)}
                  title={routingDisabled && ownRoutes.length > 0 ? `Routing is locked, and removing ${label} would remove its routes` : `Remove ${label}`}
                  aria-label={`Remove ${label}`}
                >
                  <X size={12} />
                </button>
              </>
            }
          >
            {modulator.kind === "lfo" && (
              <>
                <ChoiceLabel id="lfoWave" choice={modulator.wave} />
                <div className="segmented">
                  {lfoWaves.map((wave) => (
                    <button
                      key={wave.id}
                      type="button"
                      className={modulator.wave === wave.id ? "active" : ""}
                      disabled={disabled}
                      onClick={() => set(wave.id === "custom" ? { wave: "custom" } : { wave: wave.id, shape: buildPreset(wave.id) })}
                    >
                      {wave.label}
                    </button>
                  ))}
                </div>
                <ShapeEditor
                  shape={modulator.wave === "custom" ? modulator.shape : buildPreset(modulator.wave)}
                  bipolar={bipolar}
                  disabled={disabled}
                  presets={modulator.wave === "custom" ? ["random"] : []}
                  getPlayhead={ownRoutes.length ? getPlayhead(modulator.id) : undefined}
                  onChange={(shape) => set({ wave: "custom", shape })}
                />
                {/* Synced: a note length at the BPM (rhythmic movement). Free:
                    a speed in Hz whatever the tempo (vibrato, slow drifts). */}
                <ChoiceLabel id="lfoTiming" choice={modulator.free ? "free" : "synced"} />
                <div className="segmented">
                  {[
                    [false, "Synced"],
                    [true, "Free"],
                  ].map(([free, text]) => (
                    <button key={text} type="button" className={Boolean(modulator.free) === free ? "active" : ""} disabled={disabled} onClick={() => set({ free })}>
                      {text}
                    </button>
                  ))}
                </div>
                {modulator.free ? (
                  <SliderControl
                    info="lfoHz"
                    label="Rate"
                    value={modulator.rate}
                    min={freeLfoRange[0]}
                    max={freeLfoRange[1]}
                    unit="Hz"
                    decimals={2}
                    log
                    disabled={disabled}
                    onChange={(rate) => set({ rate })}
                  />
                ) : (
                  <RateControl info="lfoRate" label="Rate" division={modulator.division} disabled={disabled} onChange={set} />
                )}
                <ChoiceLabel id="lfoRestart" choice={modulator.retrigger ? "note" : "clock"} />
                <div className="segmented">
                  {[
                    [true, "Each note"],
                    [false, "Off"],
                  ].map(([retrigger, text]) => (
                    <button key={text} type="button" className={Boolean(modulator.retrigger) === retrigger ? "active" : ""} disabled={disabled} onClick={() => set({ retrigger })}>
                      {text}
                    </button>
                  ))}
                </div>
                <SliderControl
                  info="lfoFade"
                  label="Fade in"
                  value={modulator.fade ?? 0}
                  min={0}
                  max={4}
                  step={0.01}
                  unit="s"
                  decimals={2}
                  disabled={disabled}
                  onChange={(fade) => set({ fade })}
                />
              </>
            )}

            {modulator.kind === "env" && (
              <>
                <ChoiceLabel id="envStyle" choice={modulator.style} />
                <div className="segmented">
                  {[["adsr", "ADSR"], ["curve", "Draw"]].map(([style, text]) => (
                    <button key={style} type="button" className={modulator.style === style ? "active" : ""} disabled={disabled} onClick={() => set({ style })}>
                      {text}
                    </button>
                  ))}
                </div>
                {modulator.style === "adsr" ? (
                  <>
                    <WavePreview className="wave-preview large" width={320} height={70} values={previewValues(modulator)} />
                    <div className="param-grid">
                      <SliderControl info="envAttack" {...control(ranges.envelope.attack)} label="Attack" value={modulator.attack} disabled={disabled} onChange={(attack) => set({ attack })} />
                      <SliderControl info="envDecay" {...control(ranges.envelope.decay)} label="Decay" value={modulator.decay} disabled={disabled} onChange={(decay) => set({ decay })} />
                      <SliderControl info="envSustain" {...control(ranges.envelope.sustain)} label="Sustain" value={modulator.sustain} disabled={disabled} onChange={(sustain) => set({ sustain })} />
                      <SliderControl info="envRelease" {...control(ranges.envelope.release)} label="Release" value={modulator.release} disabled={disabled} onChange={(release) => set({ release })} />
                    </div>
                  </>
                ) : (
                  <>
                    <ShapeEditor
                      shape={modulator.shape}
                      bipolar={bipolar}
                      disabled={disabled}
                      presets={curveShapePresets}
                      getPlayhead={ownRoutes.length ? getPlayhead(modulator.id) : undefined}
                      onChange={(shape) => set({ shape })}
                    />
                    <RateControl
                      info="envLength"
                      kind="time"
                      label="Length"
                      division={modulator.division}
                      disabled={disabled}
                      onChange={set}
                    />
                  </>
                )}
              </>
            )}

            <div className="modulator-footer">
              <InfoTip id="polarity" choice={modulator.polarity} />
              <div className="segmented compact" title="Bipolar swings around the middle line; unipolar rises from the bottom">
                {[["bipolar", "± Bipolar"], ["unipolar", "+ Unipolar"]].map(([polarity, text]) => (
                  <button key={polarity} type="button" className={modulator.polarity === polarity ? "active" : ""} disabled={disabled} onClick={() => set({ polarity })}>
                    {text}
                  </button>
                ))}
              </div>
              <select
                value=""
                disabled={disabled || routingDisabled || routes.length >= maxRoutes}
                onChange={(e) => addRoute(modulator.id, e.target.value)}
                aria-label={`Route ${label} to`}
                title={routingDisabled ? "Routing is locked" : routes.length >= maxRoutes ? `All ${maxRoutes} routes are in use` : undefined}
              >
                <option value="">Route to…</option>
                {targetGroups.map(({ group, targets }) => {
                  // Not to itself.
                  const allowed = targets.filter((target) => getModTarget(target.id)?.modulator !== modulator.id);
                  return allowed.length ? (
                    <optgroup key={group} label={group}>
                      {allowed.map((target) => (
                        <option key={target.id} value={target.id}>
                          {target.label}
                        </option>
                      ))}
                    </optgroup>
                  ) : null;
                })}
              </select>
            </div>
          </Section>
        );
      })}

      <div className="modulator-add">
        <button type="button" className="patch-button mod-add" onClick={() => add("lfo")} disabled={disabled || lfoCount >= maxLfos}>
          <Plus size={13} />
          LFO <span className="modulator-count">{lfoCount}/{maxLfos}</span>
        </button>
        <button type="button" className="patch-button mod-add" onClick={() => add("env")} disabled={disabled || envCount >= maxEnvelopes}>
          <Plus size={13} />
          Envelope <span className="modulator-count">{envCount}/{maxEnvelopes}</span>
        </button>
      </div>
    </div>
  );
}
