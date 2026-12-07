// Presets: the sounds kept from the sound check-up (every Keeper, and every
// sound given a name there), as patch files. Loaded only when the File menu
// first opens, since together they're a few hundred KB.
//
// Each is { name, type, patch }: `patch` is a patch file (lib/patchFile.js),
// so a preset keeps sounding as it did, whatever Randomize does later.

import { synthTypeOptions } from "./patchDefaults.js";

let loading = null;

// The presets grouped by Type, in the Type menu's order: [{ type, label, presets }].
export function loadPresets() {
  loading ??= import("./presets.json").then(({ default: presets }) =>
    synthTypeOptions
      .map(({ id, label }) => ({ type: id, label, presets: presets.filter((preset) => preset.type === id) }))
      .filter((group) => group.presets.length > 0)
  );
  // A failed load (offline) can be tried again.
  loading.catch(() => {
    loading = null;
  });
  return loading;
}
