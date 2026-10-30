import { Lock, Unlock } from "lucide-react";

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function applyStep(value, min, max, step, decimals) {
  const stepped = Math.round(value / step) * step;
  return Number(clamp(stepped, min, max).toFixed(decimals));
}

export function NumberControl({
  label,
  value,
  min,
  max,
  step = 1,
  unit = "",
  decimals = 0,
  locked = false,
  onToggleLock,
  onChange,
}) {
  function commit(rawValue) {
    if (locked) return;
    const parsed = Number(rawValue);
    if (Number.isNaN(parsed)) return;
    onChange(applyStep(parsed, min, max, step, decimals));
  }

  return (
    <label className={`number-control ${locked ? "locked" : ""}`}>
      <div className="control-topline">
        <span className="control-label">{label}</span>

        <div className="control-actions">
          <div className="number-box">
            <input
              type="number"
              min={min}
              max={max}
              step={step}
              value={value}
              disabled={locked}
              onChange={(e) => commit(e.target.value)}
            />
            {unit && <span>{unit}</span>}
          </div>

          <button
            type="button"
            className={`lock-button ${locked ? "is-locked" : ""}`}
            onClick={onToggleLock}
            title={locked ? "Unlock parameter" : "Lock parameter"}
          >
            {locked ? <Lock size={12} /> : <Unlock size={12} />}
          </button>
        </div>
      </div>

      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={locked}
        onChange={(e) => commit(e.target.value)}
      />
    </label>
  );
}

// Slider + number box without lock/help chrome. With `log`, the slider moves
// on a logarithmic scale so wide ranges (e.g. 0.1–80 Hz) stay controllable.
export function SliderControl({ label, value, min, max, step = 0.01, unit = "", decimals = 2, log = false, disabled = false, onChange }) {
  const toPosition = (v) => (log ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min));
  const fromPosition = (t) => (log ? min * (max / min) ** t : min + t * (max - min));
  const round = (v) => Number(clamp(v, min, max).toFixed(decimals));

  function commitNumber(rawValue) {
    const parsed = Number(rawValue);
    if (!Number.isNaN(parsed)) onChange(log ? round(parsed) : applyStep(parsed, min, max, step, decimals));
  }

  return (
    <label className={`number-control slider-control ${disabled ? "locked" : ""}`}>
      <div className="control-topline">
        <span className="control-label">{label}</span>
        <div className="number-box">
          <input type="number" min={min} max={max} step={step} value={value} disabled={disabled} onChange={(e) => commitNumber(e.target.value)} />
          {unit && <span>{unit}</span>}
        </div>
      </div>
      <input
        type="range"
        min={0}
        max={1}
        step={0.001}
        value={toPosition(value)}
        disabled={disabled}
        onChange={(e) => {
          const next = fromPosition(Number(e.target.value));
          onChange(log ? round(next) : applyStep(next, min, max, step, decimals));
        }}
      />
    </label>
  );
}
