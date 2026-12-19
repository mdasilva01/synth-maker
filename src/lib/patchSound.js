// From a patch (every setting the app keeps) to what the audio engine plays,
// with no UI: the app plays through this, and so can anything that renders
// patches offline (a batch renderer, a judge, a test).

import { clamp } from "./helpers.js";
import { soundVersion } from "./soundHelpers.js";

// Voice and Filter play only while Shaping is on too.
const shapingOn = (patch) => patch.voiceEnabled && patch.shapingEnabled;

/**
 * Every setting the voice engine reads (buildVoice, getEffectsSettings,
 * renderSound), from a patch.
 *
 * A switched-off group or section is applied here, so its settings stay as
 * they were in the patch:
 * - Sources off silences every source; Oscillators off silences its oscillators.
 * - Shaping off is Voice, Filter and Modulation all off.
 * - Voice off is an instant gate.
 * - Filter off bypasses both filters.
 * - Modulation off drops every route.
 * - Effects off turns every effect off.
 *
 * @param patch The patch (lib/patchDefaults.js initialPatchState's fields).
 * @param options.tempo The BPM, for anything synced to the beat.
 */
export function patchToSound(patch, { tempo = 120 } = {}) {
  const {
    sourcesEnabled, oscillatorsEnabled, shapingEnabled, filterSectionEnabled, modulationEnabled, effectsEnabled,
    oscillators, modal, modulation,
  } = patch;
  const voiceOn = shapingOn(patch);
  const filterOn = filterSectionEnabled && shapingEnabled;
  // Settings passed through as they are, in place among the switched ones.
  const copy = (keys) => Object.fromEntries(keys.map((key) => [key, patch[key]]));
  return {
    version: soundVersion,
    oscillators: oscillatorsEnabled && sourcesEnabled ? oscillators : oscillators.map((osc) => ({ ...osc, enabled: false })),
    attack: voiceOn ? patch.attack : 0.003,
    decay: voiceOn ? patch.decay : 0.001,
    sustain: voiceOn ? patch.sustain : 1,
    release: voiceOn ? patch.release : 0.02,
    noteLength: voiceOn ? patch.noteLength : "key",
    filterEnabled: patch.filterEnabled && filterOn,
    ...copy(["filterType", "filterCutoff", "filterResonance", "filterKeytrack", "filterDrive", "filterVowel"]),
    filter2Enabled: patch.filter2Enabled && filterOn,
    ...copy(["filter2Type", "filter2Cutoff", "filter2Resonance", "filter2Keytrack", "filter2Routing"]),
    modal: sourcesEnabled ? modal : { ...modal, enabled: false },
    modulation: modulationEnabled && shapingEnabled ? modulation : { modulators: modulation.modulators, routes: [] },
    noiseEnabled: patch.noiseEnabled && sourcesEnabled,
    ...copy(["noiseLevel", "noiseFilterType", "noiseColor", "noiseResonance"]),
    noiseSnap: sourcesEnabled ? patch.noiseSnap : "off",
    noiseDecay: patch.noiseDecay,
    driveEnabled: patch.driveEnabled && effectsEnabled,
    ...copy(["drive", "distortionType", "toneCutoff", "toneResonance"]),
    bitcrushEnabled: patch.bitcrushEnabled && effectsEnabled,
    ...copy(["bitcrushBits", "bitcrushAmount"]),
    ringModEnabled: patch.ringModEnabled && effectsEnabled,
    ...copy(["ringModRatio", "ringModMix"]),
    chorusEnabled: patch.chorusEnabled && effectsEnabled,
    ...copy(["chorusMix", "chorusDepthMs", "chorusDivision"]),
    delayEnabled: patch.delayEnabled && effectsEnabled,
    ...copy(["delayFeedback", "delayMix", "delayDivision"]),
    reverbEnabled: patch.reverbEnabled && effectsEnabled,
    ...copy(["reverbDecay", "reverbMix"]),
    tempo,
  };
}

/**
 * How the patch plays beyond a single voice, with the same switches applied:
 * - releaseSeconds: how long a released note takes to fade (an instant gate
 *   with Voice off).
 * - voiceMode: poly, mono or legato (always poly with Voice off).
 * - glideTime: the mono and legato slide, in seconds.
 * - master: the master bus's OTT (createMasterBus, renderSound's `master`).
 */
export function patchPlayback(patch) {
  const voiceOn = shapingOn(patch);
  return {
    releaseSeconds: voiceOn ? clamp(patch.release, 0.045, 2.5) : 0.045,
    voiceMode: voiceOn ? patch.voiceMode : "poly",
    glideTime: patch.glideTime,
    master: { ottEnabled: patch.ottEnabled && patch.effectsEnabled, ottDepth: patch.ottDepth },
  };
}
