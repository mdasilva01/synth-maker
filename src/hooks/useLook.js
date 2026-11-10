// The page's look (lib/looks.js): which one is on, remembered in this
// browser, put on the page before it first draws, and switched in a single
// frame (every CSS fade held off, the trees rebuilt before paint) so all
// the colours change at once. `appliedLook` carries the look's tree,
// trace and lightning colours.

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { applyLook, getLook, loadLookId, saveLookId } from "../lib/looks.js";

export function useLook() {
  const [lookId, setLookId] = useState(() => applyLook(loadLookId()).id);
  useEffect(() => saveLookId(lookId), [lookId]);
  const appliedLook = useMemo(() => getLook(lookId), [lookId]);
  // The page's colours go on in the same frame the trees are rebuilt in
  // (LeafyWaves rebuilds before paint too), with every CSS fade held off
  // for that frame so nothing crossfades behind the rest.
  const firstLookRef = useRef(true);
  useLayoutEffect(() => {
    if (firstLookRef.current) {
      firstLookRef.current = false;
      return undefined;
    }
    const root = document.documentElement;
    root.classList.add("look-switching");
    applyLook(lookId);
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => root.classList.remove("look-switching"));
    });
    const fallback = setTimeout(() => root.classList.remove("look-switching"), 120);
    return () => {
      cancelAnimationFrame(frame);
      clearTimeout(fallback);
      root.classList.remove("look-switching");
    };
    // appliedLook changes exactly when the look on the page should.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appliedLook]);
  return { lookId, setLookId, appliedLook };
}
