// Entry point for every AudioWorklet processor. Vite bundles this file and its
// imports into one module (see worklets.js), so each audio context loads all
// processors with a single addModule call. New processors (granular, spectral,
// physical models) go in their own file here and get imported below.
import "./bitcrusher.js";
import "./sync-oscillator.js";
import "./modal-resonator.js";
import "./wavetable.js";
