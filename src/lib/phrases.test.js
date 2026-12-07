import assert from "node:assert/strict";
import test from "node:test";

import { auditionPhrase, phraseNotes, typePhrase } from "./phrases.js";

test("phrases play C major from C4", () => {
  const notes = phraseNotes(typePhrase("lead"));
  assert.ok(Math.abs(notes[0].frequency - 261.63) < 0.01);
  assert.ok(Math.abs(notes.at(-1).frequency - 523.25) < 0.01, "key 7 is C5");
  assert.deepEqual(phraseNotes(typePhrase("pad")).map((note) => note.chord), [3, 3, 3]);
  assert.equal(phraseNotes(typePhrase("riser")).length, 1);
  assert.equal(phraseNotes(auditionPhrase()).length, 1);
});
