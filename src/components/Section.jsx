import { ChevronRight } from "lucide-react";

// A collapsible block: clicking the header toggles it. When closed, the
// header's summary and preview describe what is inside. Controls passed as
// `actions` (on/off, freeze) stay usable without toggling the section.
export function Section({ title, icon, summary, preview, actions, open, onToggle, level = 1, className = "", children }) {
  function handleKeyDown(event) {
    if (event.target !== event.currentTarget) return;
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      onToggle();
    }
  }

  return (
    <section className={`section section-level-${level} ${open ? "open" : ""} ${className}`}>
      <div className="section-header" role="button" tabIndex={0} aria-expanded={open} onClick={onToggle} onKeyDown={handleKeyDown}>
        <ChevronRight size={14} className="section-chevron" />
        {icon}
        {preview}
        <h3>{title}</h3>
        <span className="section-summary">{summary}</span>
        {actions && (
          <div className="section-actions" onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
            {actions}
          </div>
        )}
      </div>
      {open && <div className="section-body">{children}</div>}
    </section>
  );
}
