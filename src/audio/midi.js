// Web MIDI input and the shared controller signals voices read from.

export const pitchBendRangeCents = 200;

// One always-running signal per live controller. Voices connect to these, so
// moving the mod wheel or bending reaches notes that are already sounding.
export function createControllerBus(audioContext) {
  const create = () => {
    const node = audioContext.createConstantSource();
    node.offset.value = 0;
    node.start();
    return node;
  };
  const nodes = { modwheel: create(), aftertouch: create(), pitchBend: create() };

  function set(id, value) {
    // A short glide keeps stepped 7-bit controller values from zipper noise.
    nodes[id]?.offset.setTargetAtTime(value, audioContext.currentTime, 0.008);
  }

  return { nodes, set };
}

export function isMidiSupported() {
  return typeof navigator !== "undefined" && typeof navigator.requestMIDIAccess === "function";
}

// Listens to every MIDI input (including ones plugged in later) and turns raw
// messages into callbacks. Returns the access object and a disconnect function.
export async function connectMidi({ onNoteOn, onNoteOff, onControlChange, onPitchBend, onChannelPressure, onDevicesChange }) {
  const access = await navigator.requestMIDIAccess();

  function handleMessage(event) {
    const [status, data1 = 0, data2 = 0] = event.data;
    const type = status & 0xf0;

    if (type === 0x90 && data2 > 0) onNoteOn?.(data1, data2 / 127);
    else if (type === 0x80 || (type === 0x90 && data2 === 0)) onNoteOff?.(data1);
    else if (type === 0xb0) onControlChange?.(data1, data2 / 127);
    else if (type === 0xe0) onPitchBend?.(((data2 << 7) | data1) / 8192 - 1);
    else if (type === 0xd0) onChannelPressure?.(data1 / 127);
  }

  function attachInputs() {
    access.inputs.forEach((input) => {
      input.onmidimessage = handleMessage;
    });
    onDevicesChange?.([...access.inputs.values()].filter((input) => input.state === "connected").map((input) => input.name || "MIDI input"));
  }

  attachInputs();
  access.onstatechange = attachInputs;

  function disconnect() {
    access.onstatechange = null;
    access.inputs.forEach((input) => {
      input.onmidimessage = null;
    });
  }

  return { access, disconnect };
}
