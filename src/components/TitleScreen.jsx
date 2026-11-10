import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { StencilMark } from "./StencilMark.jsx";

const flightMs = 750;

// The title screen: the name and leaf, large and still, over the sky. A
// click (or Enter / Space) flies the name up into its place in the header
// while the page fades in (`onStart`), and `onEnter` once it lands. That
// first click also lets the browser start the audio.
//
// `returning`: reached from the header (going back), so the name flies the
// other way, down from the header to the middle, and the hint appears once
// it has landed.

// Where the header's name sits relative to this one: the move and the
// shrink that put this one exactly on it.
function towardHeader(brand, target) {
  const from = brand.getBoundingClientRect();
  const to = target.getBoundingClientRect();
  // The same drawing at two sizes: scale by width.
  const scale = to.width / from.width;
  const dx = to.left + to.width / 2 - (from.left + from.width / 2);
  const dy = to.top + to.height / 2 - (from.top + from.height / 2);
  return `translate(${dx}px, ${dy}px) scale(${scale})`;
}

const flightEasing = "cubic-bezier(0.65, 0, 0.25, 1)";

// `onLeave` fires the moment it is clicked, before the page starts to fade
// in (the header's trees start growing then).
export function TitleScreen({ onStart, onEnter, onLeave, returning = false }) {
  const [leaving, setLeaving] = useState(false);
  const brandRef = useRef(null);
  // The callbacks may be new on every render of App; the timers below
  // must not restart because of that.
  const callbacks = useRef({ onStart, onEnter, onLeave });
  useEffect(() => {
    callbacks.current = { onStart, onEnter, onLeave };
  });

  useLayoutEffect(() => {
    if (!returning) return undefined;
    const brand = brandRef.current?.querySelector(".stencil-mark");
    const target = document.querySelector(".brand-hero .stencil-mark");
    if (!brand || !target || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return undefined;
    const flight = brand.animate([{ transform: towardHeader(brand, target) }, { transform: "none" }], { duration: flightMs, easing: flightEasing });
    return () => flight.cancel();
    // Mount only: it flies down once, when it appears.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!leaving) return undefined;
    callbacks.current.onLeave?.();
    const brand = brandRef.current?.querySelector(".stencil-mark");
    const target = document.querySelector(".brand-hero .stencil-mark");
    const still = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (brand && target && !still) {
      // Move and shrink the big title onto the header's, centre to centre.
      brand.getAnimations().forEach((animation) => animation.cancel());
      brand.animate([{ transform: "none" }, { transform: towardHeader(brand, target) }], { duration: flightMs, easing: flightEasing, fill: "forwards" });
    }
    // The page starts to fade in once the far leaves have faded out
    // (0.25 s), and finishes as the name lands.
    const start = setTimeout(() => callbacks.current.onStart(true), still ? 0 : 250);
    const timer = setTimeout(() => callbacks.current.onEnter(true), still ? 0 : flightMs);
    return () => {
      clearTimeout(start);
      clearTimeout(timer);
    };
  }, [leaving]);

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        setLeaving(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // The sky and the falling leaves are drawn by App, so they can outlive
  // this screen; the name and hint sit above both.
  return (
    <button type="button" className={`title-screen ${leaving ? "is-leaving" : ""} ${returning ? "is-returning" : ""}`} onClick={() => setLeaving(true)} aria-label="Foliage. Click anywhere to begin making your own sound.">
      <span className="title-screen-brand" ref={brandRef}>
        <StencilMark />
      </span>
      <span className="title-screen-hint">Click anywhere to begin making your own sound</span>
    </button>
  );
}
