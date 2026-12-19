import { useEffect, useRef, useState } from "react";
import { InfoTip } from "./Explain.jsx";
import { LockScope, SettingLockButton } from "./Toggles.jsx";
import { useSettingLock } from "../state/settingLocks.js";
import { clamp } from "../lib/helpers.js";

function applyStep(value, min, max, step, decimals) {
  const stepped = Math.round(value / step) * step;
  return Number(clamp(stepped, min, max).toFixed(decimals));
}

// A number you can type into (applied on Enter or when you click away;
// Escape cancels), turn with the mouse wheel, or drag up and down. Wheel and
// drag move in steps that fit the scale: a few percent for log values
// (frequencies, times), one step for linear ones. Shift is coarser, Alt
// finer.
export function NumberField({ value, min, max, step = 1, decimals = 0, log = false, disabled = false, onChange, ariaLabel }) {
  const inputRef = useRef(null);
  const [draft, setDraft] = useState(null);
  const latest = useRef({ value, onChange });
  useEffect(() => {
    latest.current = { value, onChange };
  });

  const settle = (next) => {
    const clamped = clamp(next, min, max);
    return log ? Number(clamped.toFixed(decimals)) : applyStep(clamped, min, max, step, decimals);
  };

  // One notch (wheel click, or 6 px of drag) in the scale's own pace.
  const nudge = (notches, event) => {
    const scale = event?.shiftKey ? 10 : event?.altKey ? 0.2 : 1;
    const current = latest.current.value;
    if (log) return settle(Math.max(current, min) * 2 ** ((notches * scale) / 24));
    const linearStep = Math.max(step, (max - min) / 200);
    return settle(current + notches * scale * linearStep);
  };

  useEffect(() => {
    const input = inputRef.current;
    if (!input) return undefined;
    // Not passive, so the page doesn't scroll while turning a number.
    const onWheel = (event) => {
      if (disabled) return;
      event.preventDefault();
      setDraft(null);
      latest.current.onChange(nudge(event.deltaY < 0 ? 1 : -1, event));
    };
    input.addEventListener("wheel", onWheel, { passive: false });
    return () => input.removeEventListener("wheel", onWheel);
  });

  const drag = useRef(null);
  function onPointerDown(event) {
    if (disabled || event.button !== 0) return;
    drag.current = { y: event.clientY, notches: 0, moved: false };
  }
  function onPointerMove(event) {
    const state = drag.current;
    if (!state) return;
    const notches = Math.trunc((state.y - event.clientY) / 6);
    if (!state.moved && Math.abs(state.y - event.clientY) > 3) {
      state.moved = true;
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    if (state.moved && notches !== state.notches) {
      setDraft(null);
      latest.current.onChange(nudge(notches - state.notches, event));
      state.notches = notches;
    }
  }
  function onPointerUp(event) {
    // A press without a drag is a click: focus the box to type.
    if (drag.current?.moved) event.preventDefault();
    drag.current = null;
  }

  // Reads what is in the box now (the draft in state can lag a keystroke).
  function commit(text) {
    const parsed = Number(text);
    if (text.trim() !== "" && !Number.isNaN(parsed)) onChange(settle(parsed));
    setDraft(null);
  }

  return (
    <input
      ref={inputRef}
      className="number-field"
      type="text"
      inputMode="decimal"
      aria-label={ariaLabel}
      disabled={disabled}
      value={draft ?? String(value)}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={(event) => commit(event.currentTarget.value)}
      onKeyDown={(event) => {
        if (event.key === "Enter") event.currentTarget.blur();
        if (event.key === "Escape") {
          setDraft(null);
          event.currentTarget.blur();
        }
        if (event.key === "ArrowUp" || event.key === "ArrowDown") {
          event.preventDefault();
          setDraft(null);
          onChange(nudge(event.key === "ArrowUp" ? 1 : -1, event));
        }
      }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      title="Type a value, scroll, or drag up and down (Shift: coarser, Alt: finer)"
    />
  );
}

// Linear slider + number box. `locked` disables it (its section is locked).
export function NumberControl({ locked = false, ...props }) {
  return <SliderControl {...props} disabled={locked} />;
}

// Slider + number box. With `log`, the slider moves
// on a logarithmic scale so wide ranges (e.g. 0.1–80 Hz) stay controllable.
// `info` names its explanation (src/lib/explanations.js). `lock` is its
// single-setting lock key: it gets a padlock, and is off while locked.
export function SliderControl({ label, value, min, max, step = 0.01, unit = "", decimals = 2, log = false, disabled: disabledByOwner = false, onChange, info, lock }) {
  const [locked] = useSettingLock(lock);
  const disabled = disabledByOwner || locked;
  const toPosition = (v) => (log ? Math.log(v / min) / Math.log(max / min) : (v - min) / (max - min));
  const fromPosition = (t) => (log ? min * (max / min) ** t : min + t * (max - min));
  const round = (v) => Number(clamp(v, min, max).toFixed(decimals));

  return (
    <label className={`number-control slider-control ${disabled ? "locked" : ""}`}>
      <div className="control-topline">
        <span className="control-label">
          {info ? (
            <InfoTip id={info} value={value}>
              {label}
            </InfoTip>
          ) : (
            label
          )}
          <SettingLockButton lockKey={lock} label={typeof label === "string" ? label : undefined} />
        </span>
        <div className="number-box">
          <NumberField value={value} min={min} max={max} step={step} decimals={decimals} log={log} disabled={disabled} onChange={onChange} ariaLabel={typeof label === "string" && label ? label : undefined} />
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

// A labelled menu (`children` are its options) whose setting has a
// padlock; the lock switches the menu off.
export function SelectControl({ info, lock, label, value, disabled, onChange, children }) {
  return (
    <LockScope lockKey={lock}>
      <label className="select-label stacked">
        <span className="control-label"><InfoTip id={info} value={value}>{label}</InfoTip><SettingLockButton lockKey={lock} /></span>
        <select value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
          {children}
        </select>
      </label>
    </LockScope>
  );
}
