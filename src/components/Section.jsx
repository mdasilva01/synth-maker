import { ChevronRight } from "lucide-react";
import { ExplainLine, InfoTip } from "./Explain.jsx";

// A collapsible block: clicking the header toggles it. When closed, the
// header's summary and preview describe what is inside. Controls passed as
// `actions` (on/off, freeze) stay usable without toggling the section. A
// section that is switched off (`enabled` false) collapses to its header.
// `info` names its explanation (src/lib/explanations.js).
export function Section({ title, icon, summary, preview, actions, open, onToggle, enabled = true, level = 1, className = "", info, children }) {
  const expanded = open && enabled;
  function handleKeyDown(event) {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onToggle();
    }
  }

  return (
    <section className={`section section-level-${level} ${expanded ? "open" : ""} ${enabled ? "" : "disabled"} ${className}`}>
      <div className="section-header" role="button" tabIndex={0} aria-expanded={expanded} onClick={onToggle} onKeyDown={handleKeyDown}>
        <ChevronRight size={14} className="section-chevron" />
        {icon}
        {preview}
        <h3>{title}</h3>
        {info && (
          <span className="section-info" onClick={(event) => event.stopPropagation()}>
            <InfoTip id={info} />
          </span>
        )}
        <span className="section-summary">{summary}</span>
        {actions && (
          <div className="section-actions" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
            {actions}
          </div>
        )}
      </div>
      {expanded && (
        <div className="section-body">
          {info && <ExplainLine id={info} />}
          {children}
        </div>
      )}
    </section>
  );
}
