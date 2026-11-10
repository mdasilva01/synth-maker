import { useEffect, useState } from "react";
import { ChevronRight } from "lucide-react";
import { InfoTip } from "./Explain.jsx";

// The On/Off pill for a section or group that can be switched. A small
// light in the header shows the same thing at a glance: lit orange when on,
// an empty ring when off.
function PowerPill({ power, title }) {
  return (
    <button
      type="button"
      className={`toggle ${power.on ? "active" : ""}`}
      onClick={power.onToggle}
      disabled={power.disabled}
      aria-pressed={power.on}
      title={`Switch ${title} ${power.on ? "off" : "on"}`}
    >
      {power.on ? "On" : "Off"}
    </button>
  );
}

// A collapsible block: clicking the header folds or unfolds it. When
// closed, the header's summary and preview describe what is inside.
// Controls passed as `actions` (the lock) and the On/Off pill (from
// `power`: { on, onToggle, disabled }) stay usable without folding it. A
// section that is switched off (`enabled` false) collapses to its header.
// `info` names its explanation (src/lib/explanations.js).
export function Section({ title, icon, summary, preview, actions, open, onToggle, enabled = true, level = 1, className = "", info, power, children }) {
  const expanded = open && enabled;
  function handleKeyDown(event) {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onToggle();
    }
  }

  return (
    <section className={`section section-level-${level} ${expanded ? "open" : ""} ${enabled ? "" : "disabled"} ${power ? (power.on ? "is-on" : "is-off") : ""} ${className}`}>
      <div className="section-header" role="button" tabIndex={0} aria-expanded={expanded} onClick={onToggle} onKeyDown={handleKeyDown}>
        <ChevronRight size={14} className="section-chevron" />
        {power && <span className="power-dot" aria-hidden="true" />}
        {icon}
        {preview}
        <h3>{info ? <InfoTip id={info}>{title}</InfoTip> : title}</h3>
        <span className="section-summary">{summary}</span>
        {(actions || power) && (
          <div className="section-actions" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
            {actions}
            {power && <PowerPill power={power} title={title} />}
          </div>
        )}
      </div>
      {expanded && <div className="section-body">{children}</div>}
    </section>
  );
}

// A labelled frame around related sections (Sources, Shaping, Effects).
// Click its title to fold it to a single line. `actions` (the lock) and the
// On/Off pill (`power`) sit on the right of the title row and work without
// folding it. Switched off (`enabled` false), it folds like a Section does.
// When it folds, its sections stay a moment (`closing`) so the height can
// glide down over them instead of them vanishing first.
const foldMs = 420;

export function SectionGroup({ id, title, actions, open, onToggle, enabled = true, className = "", power, children }) {
  const expanded = open && enabled;
  const titleId = `${id}-title`;
  const [wasExpanded, setWasExpanded] = useState(expanded);
  const [closing, setClosing] = useState(false);
  if (wasExpanded !== expanded) {
    setWasExpanded(expanded);
    setClosing(!expanded);
  }
  useEffect(() => {
    if (!closing) return undefined;
    const timer = setTimeout(() => setClosing(false), foldMs);
    return () => clearTimeout(timer);
  }, [closing]);
  return (
    <div className={`section-group ${expanded ? "open" : ""} ${closing ? "is-closing" : ""} ${enabled ? "" : "disabled"} ${power ? (power.on ? "is-on" : "is-off") : ""} ${className}`} role="group" aria-labelledby={titleId} data-group={id}>
      <div className="section-group-header">
        {/* No arrow: a folded group is a big tile and an open one a heading,
            which says enough; an arrow only on headings popped in from
            nowhere as a tile opened. */}
        <button type="button" className="section-group-toggle" aria-expanded={expanded} onClick={onToggle}>
          {power && <span className="power-dot" aria-hidden="true" />}
          <span className="section-group-title" id={titleId}>
            {title}
          </span>
        </button>
        {(actions || power) && (
          <div className="section-actions">
            {actions}
            {power && <PowerPill power={power} title={title} />}
          </div>
        )}
      </div>
      {(expanded || closing) && children}
    </div>
  );
}
