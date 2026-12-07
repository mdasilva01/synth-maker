// The questions behind the ? button next to File. Plain words, short
// answers; the hover help on each control (lib/explanations.js) covers the
// controls themselves, so these stay with the bigger picture.

export const faq = [
  {
    section: "Getting started",
    items: [
      {
        q: "What is Foliage?",
        a: "A synth that runs in your browser. You grow a sound from simple parts (waves, noise, a struck object), shape it, add effects, and play it on the keys. Nothing to install, and nothing you make leaves your computer unless you save or export it.",
      },
      {
        q: "How do I make my first sound?",
        a: "Press Randomize a few times until something catches your ear, then play it on the keys (or the number keys 1–8). Open Sources, Shaping or Effects to change what you hear, and lock anything you like before randomizing again.",
      },
      {
        q: "I can't hear anything.",
        a: "Browsers only allow sound after you click or press a key on the page, so click once first. Then check your volume, and that Sources is on and at least one source inside it is on (the light on each one glows when it is).",
      },
      {
        q: "How do I play it?",
        a: "Click the keys at the bottom, or use the number keys 1–8. Press lower on a key to play louder. Key, Oct and Scale choose which eight notes the keys play; BPM sets the tempo everything in time follows.",
      },
    ],
  },
  {
    section: "Shaping a sound",
    items: [
      {
        q: "What are Sources, Shaping and Effects?",
        a: "The three stages a sound goes through. Sources make the raw sound (oscillators, noise, a struck object). Shaping decides how each note starts and ends, filters it and moves it over time. Effects colour the result (drive, crush, chorus, delay, reverb and more). Each has an On/Off switch; turning one off keeps its settings for when you turn it back on.",
      },
      {
        q: "What's the difference between Randomize and Chaos?",
        a: "Randomize makes a new sound that suits the Type, Character, Motion and Quality you've picked, so results stay musical. Chaos ignores all that and sets everything unlocked anywhere in its range: wilder, often stranger. Both only change what isn't locked, and Undo (⌘Z) brings back what you had.",
      },
      {
        q: "What do the padlocks do?",
        a: "A locked section is left exactly as it is by Randomize and Chaos, so you can keep the parts you like and roll the rest. The padlock on a group locks everything inside it. The lock beside Type, Character, Motion and Quality keeps those choices.",
      },
      {
        q: "Why is everything timed in notes, not seconds?",
        a: "So movement always fits the music. Wobbles, sweeps, chorus and echoes are set as note lengths (like 1/8 or 1 bar) and follow the BPM: change the tempo and they all speed up or slow down together. How a note fades in and out (the Voice envelope) is still in seconds.",
      },
      {
        q: "What is Math mode?",
        a: "It shows the actual formulas behind the sound you're hearing, with graphs, and updates as you change things. You can also play a note through it slowly to see each part at work. It's there to learn from; you never need it to make sounds.",
      },
    ],
  },
  {
    section: "Saving and sharing",
    items: [
      {
        q: "How do I save a sound?",
        a: "Name it in the box at the top, then press Keep: it's saved in this browser and listed under File, Kept sounds. To take it elsewhere, use Save patch in File for a small patch file, and Import patch to get the sound back exactly.",
      },
      {
        q: "Are there sounds to start from?",
        a: "Yes: File, Presets lists sounds picked out of hundreds of rolls, grouped by Type. Load one, then change anything; Keep saves your version without touching the preset.",
      },
      {
        q: "What does Export to Logic do?",
        a: "It records your sound across the keyboard and saves it as 30 WAV files in a zip, one every third key. Unzip it, select all the WAVs, drag them onto the Mapping tab of Logic's Sampler and choose Zone per File: each one lands on its own key. Then select all the zones and use the Zone menu's automap (by root note) to stretch them over the keys in between, and you can play it like any other instrument. If notes land on the wrong keys, set Logic's Settings > Audio > Sampler > Read Root Key from to File/Analysis (each file stores its key). The zip also holds the patch, so to keep editing the sound itself, open the zip with Import patch.",
      },
      {
        q: "Does anything I make get uploaded?",
        a: "No. Your sounds stay in your browser. Files only leave when you save or export them yourself.",
      },
    ],
  },
  {
    section: "Troubleshooting",
    items: [
      {
        q: "It's stuttering or the 3D view is missing.",
        a: "Your browser may have graphics acceleration switched off. In Chrome, open Settings → System, turn on “Use graphics acceleration when available”, and relaunch. Closing other heavy tabs helps too.",
      },
      {
        q: "How do I get back to the title screen?",
        a: "Click the Foliage name at the top.",
      },
    ],
  },
];
