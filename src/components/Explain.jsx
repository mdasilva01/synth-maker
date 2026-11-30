// Explanations for controls (text in src/lib/explanations.js).
//   <InfoTip>      a small (i). Hovering about a second, or tapping, opens a
//                  popover with a plain-language explanation: what it does,
//                  what the current setting means, and how it interacts.
//   <ChoiceLabel>  a small heading for a choice group, with an (i) that also
//                  describes the selected option.
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Info } from "lucide-react";
import { explanations, getChoiceText } from "../lib/explanations.js";
import { SettingLockButton } from "./Toggles.jsx";

const hoverDelayMs = 900;
const popoverWidth = 300;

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
  // `now` describes the current setting in words; one that can't be filled
  // in (no value passed, or not one it understands) is left out.
  let nowText = null;
  if (entry.now) {
    try {
      const out = entry.now(value);
      nowText = out === null || out === undefined || /NaN|undefined|Infinity/.test(String(out)) ? null : out;
    } catch {
      nowText = null;
    }
  }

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
            {nowText && <p className="info-now">{nowText}</p>}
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

// `lock`: the choice's single-setting lock key, for its padlock (wrap the
// choice's buttons in a LockScope with the same key).
export function ChoiceLabel({ id, choice, children, lock }) {
  return (
    <div className="choice-label">
      <InfoTip id={id} choice={choice}>
        {children ?? explanations[id]?.title}
      </InfoTip>
      <SettingLockButton lockKey={lock} label={typeof children === "string" ? children : explanations[id]?.title} />
    </div>
  );
}
