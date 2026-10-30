import { SliderControl } from "./Controls.jsx";
import { ExplainLine, InfoTip } from "./Explain.jsx";
import { shaperDivisions } from "../lib/shapes.js";

// One control for every rate or time in the synth: free (Hz or seconds) or
// synced to the tempo as a note division. `kind` "rate" shows Hz, "time"
// shows seconds.
export function RateControl({ kind = "rate", sync, division, value, min, max, label, onChange, disabled = false, info }) {
  const isRate = kind === "rate";
  return (
    <div className="rate-control">
      <div className="rate-control-head">
        <span className="control-label">
          {info ? (
            <InfoTip id={info} value={sync ? division : value}>
              {label}
            </InfoTip>
          ) : (
            label
          )}
        </span>
        <div className="segmented compact">
          {[[false, isRate ? "Hz" : "Time"], [true, "Sync"]].map(([syncOption, text]) => (
            <button key={text} type="button" className={Boolean(sync) === syncOption ? "active" : ""} disabled={disabled} onClick={() => onChange({ sync: syncOption })}>
              {text}
            </button>
          ))}
        </div>
      </div>
      {sync ? (
        <select value={division} disabled={disabled} onChange={(e) => onChange({ division: e.target.value })} aria-label={`${label} division`}>
          {Object.entries(shaperDivisions).map(([id, item]) => (
            <option key={id} value={id}>
              {isRate ? `every ${item.label}` : item.label}
            </option>
          ))}
        </select>
      ) : (
        <SliderControl
          label=""
          value={value}
          min={min}
          max={max}
          unit={isRate ? "Hz" : "s"}
          decimals={isRate ? 2 : 3}
          log
          disabled={disabled}
          onChange={(next) => onChange({ value: next })}
        />
      )}
      {info && <ExplainLine id={info} />}
    </div>
  );
}
