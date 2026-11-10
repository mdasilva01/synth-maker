// The wave the scope is drawing right now, shared so other parts of the
// page (the lightning behind the header's trees) can take its shape.
// `samples`: the points of the trace, -1..1, left to right; `peak`: the
// largest of them, so a flat line (nothing playing) is easy to tell.
// Written by the Oscilloscope every frame; read, never written, elsewhere.
export const scopeTrace = { samples: null, peak: 0 };
