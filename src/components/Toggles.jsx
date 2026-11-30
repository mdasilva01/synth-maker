// The small switches used across the panels: the On/Off pill and the
// padlock that keeps a group from being randomized.

import { Lock, Unlock } from "lucide-react";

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
