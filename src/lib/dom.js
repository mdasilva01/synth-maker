// Small DOM helpers.

// Keys typed into these go to the field, not to note or undo shortcuts.
// Sliders, checkboxes and buttons don't take text, so shortcuts still work
// after clicking one.
export const nonTextInputTypes = ["range", "checkbox", "radio", "button", "submit", "reset", "color", "file"];
export function isTextEntry(target) {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target.tagName === "INPUT") return !nonTextInputTypes.includes(target.type);
  return ["TEXTAREA", "SELECT", "OPTION"].includes(target.tagName);
}
