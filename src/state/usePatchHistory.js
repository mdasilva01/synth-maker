// The whole patch lives in one object with an undo/redo history. Every field
// gets a useState-style setter (`setAttack`, `setOscillators`, ...) that accepts
// a value or an updater function, so components keep working as they did with
// separate state hooks.
//
// Changes that arrive close together (a slider drag, typing, one Randomize
// press setting dozens of fields) are merged into a single history step: the
// step opens on the first change and closes after `settleMs` without changes.
import { useCallback, useEffect, useMemo, useReducer } from "react";

const maxHistory = 120;
const settleMs = 400;

function setterName(key) {
  return `set${key.charAt(0).toUpperCase()}${key.slice(1)}`;
}

function applyChanges(present, changes) {
  let next = present;
  Object.entries(changes).forEach(([key, value]) => {
    const resolved = typeof value === "function" ? value(next[key]) : value;
    if (Object.is(resolved, next[key])) return;
    if (next === present) next = { ...present };
    next[key] = resolved;
  });
  return next;
}

function historyReducer(state, action) {
  switch (action.type) {
    case "change": {
      const present = applyChanges(state.present, action.changes);
      if (present === state.present) return state;
      if (state.open) return { ...state, present };
      return {
        past: [...state.past, state.present].slice(-maxHistory),
        present,
        future: [],
        open: true,
      };
    }
    case "settle":
      return state.open ? { ...state, open: false } : state;
    case "undo": {
      if (state.past.length === 0) return state;
      return {
        past: state.past.slice(0, -1),
        present: state.past[state.past.length - 1],
        future: [state.present, ...state.future],
        open: false,
      };
    }
    case "redo": {
      if (state.future.length === 0) return state;
      return {
        past: [...state.past, state.present],
        present: state.future[0],
        future: state.future.slice(1),
        open: false,
      };
    }
    default:
      return state;
  }
}

export function usePatchHistory(initialPatch) {
  const [state, dispatch] = useReducer(historyReducer, initialPatch, (patch) => ({
    past: [],
    present: patch,
    future: [],
    open: false,
  }));

  // Close the open history step once changes stop arriving.
  useEffect(() => {
    if (!state.open) return undefined;
    const timer = setTimeout(() => dispatch({ type: "settle" }), settleMs);
    return () => clearTimeout(timer);
  }, [state.open, state.present]);

  // The field list is fixed by the initial patch, so setters are created once.
  const setters = useMemo(
    () =>
      Object.fromEntries(
        Object.keys(initialPatch).map((key) => [setterName(key), (value) => dispatch({ type: "change", changes: { [key]: value } })])
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const setPatch = useCallback((changes) => dispatch({ type: "change", changes }), []);
  // Starts a fresh history step for the next change, for actions that should
  // never merge with what came just before (Randomize, loading a preset).
  const checkpoint = useCallback(() => dispatch({ type: "settle" }), []);
  const undo = useCallback(() => dispatch({ type: "undo" }), []);
  const redo = useCallback(() => dispatch({ type: "redo" }), []);

  return {
    patch: state.present,
    setters,
    setPatch,
    checkpoint,
    undo,
    redo,
    canUndo: state.past.length > 0,
    canRedo: state.future.length > 0,
  };
}
