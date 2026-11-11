// How oscillators and wavetables are named in the panels.

import { builtInTables } from "./wavetables.js";

// Oscillators are numbered by their place in the list (1, 2, 3...), not by
// their internal slot, so removing one renumbers the rest.
export function oscLabel(oscillators, osc) {
  return `Osc ${oscillators.filter((item) => item.added).indexOf(osc) + 1}`;
}

export function tableLabel(osc) {
  if (osc.table === "pair") return "morph pair";
  return (builtInTables.find((table) => table.id === osc.table) ?? builtInTables[0]).label;
}

// The drive section's distortion types, by name.
export function getDistortionLabel(type) {
  const labels = {
    softClip: "Soft clip",
    hardClip: "Hard clip",
    foldback: "Foldback",
    asymmetric: "Asym",
    fuzz: "Fuzz",
  };

  return labels[type] || type;
}
