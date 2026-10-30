import { ArrowRight, Plus, X } from "lucide-react";
import { SliderControl } from "./Controls.jsx";
import { getModSource, getModTarget, lfo2Waves, maxModSlots, modSources, modTargets } from "../lib/modMatrix.js";

const lfo2WaveLabels = { sine: "Sine", triangle: "Tri", sawtooth: "Saw", square: "Square" };

// Rows of source -> target routes with a bipolar amount, plus LFO 2's settings.
export function ModMatrixPanel({ slots, onChange, lfo2Rate, lfo2Wave, onLfo2RateChange, onLfo2WaveChange, disabled = false }) {
  function updateSlot(index, changes) {
    onChange(slots.map((slot, i) => (i === index ? { ...slot, ...changes } : slot)));
  }

  function removeSlot(index) {
    onChange(slots.filter((_, i) => i !== index));
  }

  function addSlot() {
    // Start new routes on a pairing that isn't used yet, at zero amount.
    const used = new Set(slots.map((slot) => `${slot.source}>${slot.target}`));
    const pair =
      modSources.flatMap((source) => modTargets.map((target) => ({ source: source.id, target: target.id }))).find(({ source, target }) => !used.has(`${source}>${target}`)) ||
      { source: "lfo", target: "filter" };
    onChange([...slots, { ...pair, amount: 0 }]);
  }

  const usesLfo2 = slots.some((slot) => slot.source === "lfo2");

  return (
    <div className="mod-matrix">
      {slots.length === 0 && <p className="section-note">No routes yet. Add one to move a target from a source.</p>}

      {slots.map((slot, index) => {
        const target = getModTarget(slot.target);
        return (
          <div key={index} className="mod-slot">
            <div className="mod-slot-route">
              <select value={slot.source} disabled={disabled} onChange={(e) => updateSlot(index, { source: e.target.value })} title={getModSource(slot.source)?.note} aria-label={`Route ${index + 1} source`}>
                {modSources.map((source) => (
                  <option key={source.id} value={source.id}>
                    {source.label}
                  </option>
                ))}
              </select>
              <ArrowRight size={12} className="mod-slot-arrow" aria-hidden="true" />
              <select value={slot.target} disabled={disabled} onChange={(e) => updateSlot(index, { target: e.target.value })} title={target?.note} aria-label={`Route ${index + 1} target`}>
                {modTargets.map((option) => (
                  <option key={option.id} value={option.id}>
                    {option.label}
                  </option>
                ))}
              </select>
              <button type="button" className="mod-slot-remove" onClick={() => removeSlot(index)} disabled={disabled} title="Remove route" aria-label={`Remove route ${index + 1}`}>
                <X size={12} />
              </button>
            </div>
            <SliderControl label="Amount" value={slot.amount} min={-1} max={1} step={0.01} decimals={2} disabled={disabled} onChange={(amount) => updateSlot(index, { amount })} />
          </div>
        );
      })}

      <button type="button" className="patch-button mod-add" onClick={addSlot} disabled={disabled || slots.length >= maxModSlots}>
        <Plus size={13} />
        Add route
      </button>

      <div className={`mod-lfo2 ${usesLfo2 ? "" : "unused"}`}>
        <span className="mod-lfo2-label">LFO 2{usesLfo2 ? "" : " · not routed"}</span>
        <div className="segmented">
          {lfo2Waves.map((wave) => (
            <button key={wave} type="button" className={lfo2Wave === wave ? "active" : ""} onClick={() => onLfo2WaveChange(wave)} disabled={disabled}>
              {lfo2WaveLabels[wave]}
            </button>
          ))}
        </div>
        <SliderControl label="Rate" value={lfo2Rate} min={0.05} max={20} unit="Hz" decimals={2} log disabled={disabled} onChange={onLfo2RateChange} />
      </div>
    </div>
  );
}
