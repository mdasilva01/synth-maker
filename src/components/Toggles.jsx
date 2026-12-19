// The small switches used across the panels: the On/Off pill, the padlock
// that keeps a group from being randomized, and the smaller one that keeps a
// single setting.

import { Lock, Unlock } from "lucide-react";
import { useSettingLock } from "../state/settingLocks.js";

// A standalone On/Off pill, for a switch inside a section's body (sections
// and groups draw their own in the header, see Section.jsx).
export function PowerToggle({ on, onToggle, disabled = false, label }) {
  return (
    <button type="button" className={`toggle ${on ? "active" : ""}`} onClick={onToggle} disabled={disabled} aria-pressed={on} title={`${on ? "Switch off" : "Switch on"} ${label}`}>
      {on ? "On" : "Off"}
    </button>
  );
}

export function GroupLockButton({ locked, label, onToggle }) {
  return (
    <button
      type="button"
      className={`group-lock-button ${locked ? "is-locked" : ""}`}
      onClick={onToggle}
      aria-pressed={locked}
      aria-label={locked ? `Unlock ${label}` : `Lock ${label}`}
      title={locked ? `Unlock ${label} (Randomize and Chaos change it again)` : `Lock ${label} (Randomize and Chaos leave it alone)`}
    >
      {locked ? <Lock size={12} /> : <Unlock size={12} />}
    </button>
  );
}

// The padlock beside one control. Locked, Randomize and Chaos leave that
// setting alone and the control stays put until it's unlocked. Shown faintly
// until the control is hovered (always shown once locked).
// It sits inside controls' <label>s, so it's a span acting as a button: a
// real button there would become what clicking the label text presses.
export function SettingLockButton({ lockKey, label = "this setting" }) {
  const [locked, toggle] = useSettingLock(lockKey);
  if (!lockKey) return null;
  const press = (event) => {
    // Don't also focus or click the label's control.
    event.preventDefault();
    event.stopPropagation();
    toggle();
  };
  return (
    <span
      role="button"
      tabIndex={0}
      className={`setting-lock ${locked ? "is-locked" : ""}`}
      onClick={press}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") press(event);
      }}
      aria-pressed={locked}
      aria-label={locked ? `Unlock ${label}` : `Lock ${label}`}
      title={locked ? `Unlock ${label}` : `Lock ${label}: Randomize and Chaos leave it alone`}
    >
      {locked ? <Lock size={10} /> : <Unlock size={10} />}
    </span>
  );
}

// Holds a choice's buttons or menu: all of them switch off while the
// setting is locked (a fieldset's own `disabled`, so nothing inside needs
// to know). Lays out as if it weren't there.
export function LockScope({ lockKey, children }) {
  const [locked] = useSettingLock(lockKey);
  return (
    <fieldset className="lock-scope" disabled={locked}>
      {children}
    </fieldset>
  );
}

// A row of buttons picking one of `options` ([value, label, title?]
// triples).
export function ChoiceRow({ options, value, onPick, disabled, title, className = "segmented" }) {
  return (
    <div className={className} title={title}>
      {options.map(([id, label, note]) => (
        <button key={id} type="button" title={note} className={value === id ? "active" : ""} onClick={() => onPick(id)} disabled={disabled}>
          {label}
        </button>
      ))}
    </div>
  );
}

// A ChoiceRow for a setting with its own lock, which switches it off.
export function ChoiceButtons({ lockKey, ...row }) {
  return (
    <LockScope lockKey={lockKey}>
      <ChoiceRow {...row} />
    </LockScope>
  );
}
