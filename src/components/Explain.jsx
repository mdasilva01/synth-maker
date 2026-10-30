// Explanations for controls (text in src/lib/explanations.js).
//   <InfoTip>      a small (i). Hovering about a second, or tapping, opens a
//                  popover with the full explanation: what it does, the
//                  formula with the current value, and how it interacts.
//   <ExplainLine>  the one-line version, shown under a control while the
//                  Explain toggle (lib/explainContext.js) is on.
//   <ChoiceLabel>  a small heading for a choice group, with both of the above
//                  describing the selected option.
import { useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import katex from "katex";
import "katex/dist/katex.min.css";
import { Info } from "lucide-react";
import { ExplainContext } from "../lib/explainContext.js";
import { explanations, getChoiceText } from "../lib/explanations.js";

const hoverDelayMs = 900;
const popoverWidth = 300;

function TeX({ tex }) {
  const html = katex.renderToString(tex, { throwOnError: false, output: "html" });
  return <div className="info-math" dangerouslySetInnerHTML={{ __html: html }} />;
}

// With `children` (a control's name), hovering the name opens it too.
export function InfoTip({ id, value, choice, children }) {
  const entry = explanations[id];
  const buttonRef = useRef(null);
  const timerRef = useRef(null);
  const [open, setOpen] = useState(null); // null, "hover" or "pinned"
  const [position, setPosition] = useState({ left: 0, top: 0, above: false });

  function show(mode) {
    const rect = buttonRef.current?.getBoundingClientRect();
    if (!rect) return;
    const left = Math.min(Math.max(8, rect.left + rect.width / 2 - popoverWidth / 2), window.innerWidth - popoverWidth - 8);
    const above = rect.bottom + 260 > window.innerHeight && rect.top > 260;
    setPosition({ left, top: above ? rect.top - 6 : rect.bottom + 6, above });
    setOpen(mode);
  }

  // A pinned popover closes on a click elsewhere or Escape.
  useEffect(() => {
    if (open !== "pinned") return undefined;
    const close = (event) => {
      if (event.type === "keydown" && event.key !== "Escape") return;
      if (event.type === "pointerdown" && buttonRef.current?.contains(event.target)) return;
      setOpen(null);
    };
    window.addEventListener("pointerdown", close);
    window.addEventListener("keydown", close);
    return () => {
      window.removeEventListener("pointerdown", close);
      window.removeEventListener("keydown", close);
    };
  }, [open]);

  useEffect(() => () => clearTimeout(timerRef.current), []);

  if (!entry) return null;
  const choiceText = choice !== undefined ? getChoiceText(id, choice) : null;
  // A formula needs the control's value; one that can't be filled in (no
  // value passed, or not a number it understands) is left out rather than
  // showing NaN.
  const filled = (make) => {
    try {
      const out = make(value);
      return out === null || out === undefined || /NaN|undefined|Infinity/.test(String(out)) ? null : out;
    } catch {
      return null;
    }
  };
  const mathTex = entry.math ? filled(entry.math) : null;
  const extraText = entry.extra ? filled(entry.extra) : null;

  return (
    <span
      className="info-target"
      onPointerEnter={(event) => {
        if (event.pointerType !== "mouse") return;
        clearTimeout(timerRef.current);
        timerRef.current = setTimeout(() => show("hover"), hoverDelayMs);
      }}
      onPointerLeave={() => {
        clearTimeout(timerRef.current);
        setOpen((current) => (current === "hover" ? null : current));
      }}
    >
      {children}
      <button
        ref={buttonRef}
        type="button"
        className="info-tip"
        aria-label={`About ${entry.title}`}
        aria-expanded={Boolean(open)}
        onClick={(event) => {
          // Inside a <label>, a click would also focus the control.
          event.preventDefault();
          event.stopPropagation();
          clearTimeout(timerRef.current);
          if (open === "pinned") setOpen(null);
          else show("pinned");
        }}
      >
        <Info size={11} aria-hidden="true" />
      </button>
      {open &&
        createPortal(
          <div
            className={`info-popover ${position.above ? "above" : ""}`}
            style={{ left: position.left, top: position.top, width: popoverWidth }}
            role="tooltip"
          >
            <div className="info-title">{entry.title}</div>
            <p>{entry.short}</p>
            {choiceText && <p className="info-choice">{choiceText}</p>}
            {mathTex && <TeX tex={mathTex} />}
            {extraText && <p className="info-extra">{extraText}</p>}
            {entry.interacts && (
              <p className="info-interacts">
                <span>How it interacts</span>
                {entry.interacts}
              </p>
            )}
          </div>,
          document.body
        )}
    </span>
  );
}

export function ExplainLine({ id, choice }) {
  const inline = useContext(ExplainContext);
  const entry = explanations[id];
  if (!inline || !entry) return null;
  const text = (choice !== undefined && getChoiceText(id, choice)) || entry.short;
  return <p className="explain-line">{text}</p>;
}

export function ChoiceLabel({ id, choice, children }) {
  return (
    <>
      <div className="choice-label">
        <InfoTip id={id} choice={choice}>
          {children ?? explanations[id]?.title}
        </InfoTip>
      </div>
      <ExplainLine id={id} choice={choice} />
    </>
  );
}
