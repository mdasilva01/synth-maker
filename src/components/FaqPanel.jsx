import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { HelpCircle, X } from "lucide-react";
import { faq } from "../lib/faq.js";

// The ? button beside File, and the questions it opens (lib/faq.js): a
// panel over the page, one question open at a time. Escape, the ×, or a
// click outside closes it.
export function FaqPanel() {
  const [open, setOpen] = useState(false);
  const [openQuestion, setOpenQuestion] = useState(null);
  const panelRef = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    const close = (event) => {
      if (event.type === "keydown" && event.key !== "Escape") return;
      if (event.type === "pointerdown" && panelRef.current?.contains(event.target)) return;
      setOpen(false);
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", close);
    panelRef.current?.focus();
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", close);
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        className={`patch-button icon-only faq-toggle topbar-secondary ${open ? "active" : ""}`}
        onClick={(event) => {
          event.stopPropagation();
          setOpen((value) => !value);
        }}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label="Questions and answers"
        title="Questions and answers"
      >
        <HelpCircle size={15} />
      </button>
      {/* Drawn at the top of the page, not inside the header (whose
          transform would pin it to the header instead of the screen). */}
      {open && createPortal(
        <div className="faq-backdrop">
          <div className="faq-panel" role="dialog" aria-modal="true" aria-labelledby="faq-title" ref={panelRef} tabIndex={-1}>
            <div className="faq-head">
              <h2 id="faq-title">Questions</h2>
              <button type="button" className="patch-button icon-only" onClick={() => setOpen(false)} aria-label="Close">
                <X size={15} />
              </button>
            </div>
            <div className="faq-body">
              {faq.map(({ section, items }) => (
                <section key={section} className="faq-section">
                  <h3>{section}</h3>
                  {items.map(({ q, a }) => {
                    const expanded = openQuestion === q;
                    return (
                      <div key={q} className={`faq-item ${expanded ? "open" : ""}`}>
                        <button type="button" className="faq-question" aria-expanded={expanded} onClick={() => setOpenQuestion(expanded ? null : q)}>
                          {q}
                        </button>
                        {expanded && <p className="faq-answer">{a}</p>}
                      </div>
                    );
                  })}
                </section>
              ))}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
