// Locks on single settings: the small padlock beside each control. A
// group's padlock keeps a whole section; these keep one setting. Both
// rolls (Randomize and Chaos) roll as usual, then put every locked setting
// back to what it was, so a lock never changes what the other settings do.
//
// Lock keys (in the app's `locks`, beside the group keys):
//   set:<field>             a patch setting, e.g. set:filterCutoff
//   set:osc-<id>.<field>    one oscillator's setting, e.g. set:osc-2.detune
//   set:object.<field>      the struck object's, e.g. set:object.material

import { maxResonanceAt } from "../resonance.js";

export const settingLockKey = (field) => `set:${field}`;
export const oscSettingKey = (id, field) => `set:osc-${id}.${field}`;
export const objectSettingKey = (field) => `set:object.${field}`;

// Settings that travel together: locking the wave keeps a drawn wave's
// shape too, and locking the table keeps a Morph pair's two waves.
const oscCompanions = { type: ["wave"], table: ["tablePair"] };

export function keepLockedSettings(changes, patch, isLocked) {
  const kept = { ...changes };

  Object.keys(kept).forEach((field) => {
    if (isLocked(settingLockKey(field))) delete kept[field];
  });

  if (kept.oscillators) {
    kept.oscillators = kept.oscillators.map((osc) => {
      const before = patch.oscillators.find((item) => item.id === osc.id);
      if (!before) return osc;
      const next = { ...osc };
      let anyLocked = false;
      Object.keys(before).forEach((field) => {
        if (!isLocked(oscSettingKey(osc.id, field))) return;
        anyLocked = true;
        [field, ...(oscCompanions[field] ?? [])].forEach((name) => {
          if (name in before) next[name] = before[name];
          else delete next[name];
        });
      });
      // An oscillator with a locked setting stays in the sound (a roll
      // removing it would take the locked setting with it).
      if (anyLocked) next.added = before.added;
      return next;
    });
  }

  if (kept.modal) {
    const next = { ...kept.modal };
    Object.keys(patch.modal).forEach((field) => {
      if (isLocked(objectSettingKey(field))) next[field] = patch.modal[field];
    });
    kept.modal = next;
  }

  guardResonance(kept, patch, isLocked);
  return kept;
}

// The ear guard (lib/resonance.js) still holds with some settings locked: a
// resonance rolled for one cutoff can't land on a locked, brighter one. If
// the resonance itself is locked, the type and cutoff stay as they were
// instead (where that resonance was already safe).
function guardResonance(kept, patch, isLocked) {
  [
    ["filterResonance", "filterType", "filterCutoff"],
    ["filter2Resonance", "filter2Type", "filter2Cutoff"],
    ["toneResonance", null, "toneCutoff"],
  ].forEach(([resonance, type, cutoff]) => {
    const value = (field) => (field in kept ? kept[field] : patch[field]);
    // In whole percent, as the rolls draw it.
    const limit = () => Math.ceil(maxResonanceAt(type ? value(type) : "lowpass", value(cutoff)));
    if (value(resonance) <= limit()) return;
    if (!isLocked(settingLockKey(resonance))) {
      kept[resonance] = limit();
      return;
    }
    if (type && !isLocked(settingLockKey(type))) delete kept[type];
    if (!isLocked(settingLockKey(cutoff))) delete kept[cutoff];
  });
}
