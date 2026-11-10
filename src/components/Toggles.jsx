// The small switches used across the panels: the On/Off pill and the
// padlock that keeps a group from being randomized.

import { Lock, Unlock } from "lucide-react";

// The On/Off pill used by every section, oscillator, modulator and route.
// `offBecause` names a switch above it that is off: the pill then reads Off
// (it is silent) while remembering its own setting.
export function PowerToggle({ on, onToggle, disabled = false, label, offBecause = null }) {
  const sounding = on && !offBecause;
  const title = offBecause && on ? `${label} is on, but ${offBecause} is off` : `${on ? "Switch off" : "Switch on"} ${label}`;
  return (
    <button type="button" className={`toggle ${sounding ? "active" : ""} ${offBecause && on ? "held-off" : ""}`} onClick={onToggle} disabled={disabled} aria-pressed={on} title={title}>
      {sounding ? "On" : "Off"}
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
