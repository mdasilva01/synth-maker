// Loads the bundled AudioWorklet processors into an audio context (live or
// offline) once, and tracks which contexts are ready to create worklet nodes.
import processorsUrl from "./worklets/processors.js?worker&url";

const workletState = new WeakMap();

export function loadWorklets(audioContext) {
  let state = workletState.get(audioContext);

  if (!state) {
    state = { ready: false, promise: null };
    state.promise = audioContext.audioWorklet.addModule(processorsUrl).then(() => {
      state.ready = true;
    });
    workletState.set(audioContext, state);
  }

  return state.promise;
}

export function isWorkletReady(audioContext) {
  return Boolean(workletState.get(audioContext)?.ready);
}
