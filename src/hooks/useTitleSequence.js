// Coming in from the title screen and going back to it. The title screen
// shows until the first click; the synth loads under it. This holds where
// each part of that is: the page fading in or out, the sky, the title
// screen's falling leaves, the header's trees and the scope.

import { useEffect, useRef, useState } from "react";

export function useTitleSequence() {
  // The title screen shows until the first click; the synth loads under it.
  // `revealing` starts as soon as it's clicked (the page fades in while the
  // name is still flying up); `entered` once the name has landed.
  const [revealing, setRevealing] = useState(false);
  const [entered, setEntered] = useState(false);
  // The title screen's falling leaves outlive it: after the click they
  // finish falling over the page, then go.
  const [leavesFallen, setLeavesFallen] = useState(false);
  // The title screen's sky clears to the page's green while the page fades
  // in (the same 0.5 s), then goes.
  const [skyGone, setSkyGone] = useState(false);
  useEffect(() => {
    if (!revealing) return undefined;
    const timer = setTimeout(() => setSkyGone(true), 500);
    return () => clearTimeout(timer);
  }, [revealing]);

  // Clicking the name in the header goes back to the title screen, playing
  // the way in backwards: the name flies down to the middle (0.75 s) while
  // the page fades out and the sky comes back (0.5 s), then the far leaves
  // fade in as it lands.
  const [returning, setReturning] = useState(false);
  // The header's trees: they start growing the moment the title screen is
  // clicked (before the page fades in) and sink as soon as it's reached again.
  const [treesUp, setTreesUp] = useState(false);
  // The scope switches on a second after the page has come in, and off
  // again on the way back to the title screen.
  const [scopeOn, setScopeOn] = useState(false);
  useEffect(() => {
    if (!entered) return undefined;
    const timer = setTimeout(() => setScopeOn(true), 1000);
    return () => clearTimeout(timer);
  }, [entered]);
  const returnTimers = useRef([]);
  // The scope switches off (collapsing to its centre, 0.45 s) and the trees
  // start to sink at once; the page starts going a moment later, so the
  // scope is still in full view as it closes.
  const tvOffLeadMs = 350;
  const leavingRef = useRef(false);
  function returnToTitle() {
    if (!entered || returning || leavingRef.current) return;
    leavingRef.current = true;
    setTreesUp(false);
    setScopeOn(false);
    returnTimers.current = [
      setTimeout(() => {
        setReturning(true);
        setSkyGone(false);
        setRevealing(false);
        setEntered(false);
      }, tvOffLeadMs),
      setTimeout(() => setLeavesFallen(false), tvOffLeadMs + 500),
    ];
  }
  useEffect(() => () => returnTimers.current.forEach(clearTimeout), []);
  // Going forward again from a title screen reached by going back.
  function startFromTitle(value) {
    leavingRef.current = false;
    setReturning(false);
    setRevealing(value);
  }

  return { revealing, entered, setEntered, leavesFallen, setLeavesFallen, skyGone, returning, treesUp, setTreesUp, scopeOn, setScopeOn, returnToTitle, startFromTitle };
}
