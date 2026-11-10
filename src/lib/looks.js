// Looks: whole-page colour schemes, all from nature, picked in the File
// menu. Each is three colours, and everything else is worked out from them
// (deriveLook below):
//   ground   the forest floor: the page's dark background, panels and text
//            tint (always used dark, whatever its brightness)
//   foliage  the trees in the header: every leaf varies around it, with a
//            few leaves in the accent's colour and a few in the ground's
//   accent   the glow: buttons, borders, the logo's leaf, the scope trace,
//            the lightning
//
// A look gives
//   vars:      the page's CSS settings (App.css :root lists them all), put
//              on <html> while it is on
//   leaves:    the header's trees (components/LeafyWaves): leaf colours per
//              layer, and each layer's stem colour
//   trace:     the scope's trace, low notes to high (components/Oscilloscope)
//   lightning: the bolt and the sky it lights (components/Lightning)

export const presets = [
  {
    id: "autumn",
    name: "Autumn",
    colors: { ground: "#0b2216", foliage: "#c8602a", accent: "#ba682e" },
    // (App.css holds this look's page colours, with the accent lifted the
    // same way the others are.)
    // The page keeps its own hand-tuned colours (App.css); only the trees,
    // trace and lightning come from the three.
    keepPageColors: true,
    // Fall leaves: no greens among them; russet browns instead.
    groundLeaves: false,
  },
  {
    id: "redwood",
    name: "Redwood",
    colors: { ground: "#1d1513", foliage: "#2d6b55", accent: "#d0563a" },
    // Needles all green (no red leaves among them), red bark on the
    // trunks, and the far trees pale grey-green shapes in the fog.
    accentLeaves: false,
    barkFromAccent: true,
    fog: true,
    // Darker needles, closer in hue to each other.
    leafShade: -12,
    leafSpread: 0.45,
  },
  {
    id: "blossom",
    name: "Blossoms",
    colors: { ground: "#211019", foliage: "#f0a3bf", accent: "#e8678e" },
  },
  {
    id: "deciduous",
    name: "Deciduous",
    colors: { ground: "#1a1a10", foliage: "#5f9f3c", accent: "#d9a23a" },
  },
];

export const defaultLookId = "autumn";

// --- Colour arithmetic ----------------------------------------------------

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function hexToHsl(hex) {
  const n = parseInt(hex.replace("#", "").padEnd(6, "0").slice(0, 6), 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l * 100];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  return [h * 60, s * 100, l * 100];
}

// [h, s, l] (degrees, %, %) to [r, g, b] (0-255).
function hslToRgb([h, s, l]) {
  const hue = ((h % 360) + 360) % 360;
  const sat = clamp(s, 0, 100) / 100;
  const lig = clamp(l, 0, 100) / 100;
  const k = (n) => (n + hue / 30) % 12;
  const a = sat * Math.min(lig, 1 - lig);
  const f = (n) => lig - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)].map((v) => Math.round(v * 255));
}

const rgb = (hsl) => hslToRgb(hsl).join(", ");
const hex = (hsl) => `#${hslToRgb(hsl).map((v) => v.toString(16).padStart(2, "0")).join("")}`;

// --- Deriving a look from three colours -------------------------------------

// Leaf variety around the foliage colour, per layer: hue shift (degrees),
// lightness (%), saturation scale; "a" takes the accent's hue and "g" the
// ground's (a few leaves of the forest floor's colour among the rest), or,
// for a look with `groundLeaves: false`, a russet brown of the foliage.
// Other tree options a look can set: `accentLeaves: false` (no leaves in
// the accent's colour), `barkFromAccent` (trunks and branches a dark shade
// of the accent, like red bark), `fog` (the far trees pale and grey, and
// the middle ones a little hazed, as if seen through fog), `leafShade`
// (lightness added to every leaf, %), `leafSpread` (how far leaf hues
// stray from the foliage colour, 1 = the usual).
const leafRecipes = {
  near: [[-26, 50, 1], [-12, 56, 0.95], [0, 60, 1], [12, 52, 1.05], ["a", 58, 1], [-4, 64, 0.9], [26, 55, 0.95], ["g", 46, 0.7], [16, 62, 1]],
  mid: [[-20, 40, 0.95], [-6, 44, 1], [8, 38, 1], ["g", 34, 0.6], [18, 42, 0.9], ["a", 40, 0.9], [-14, 36, 1], [4, 46, 0.9]],
  far: [[-16, 24, 0.7], [0, 27, 0.7], ["g", 22, 0.5], [12, 25, 0.65], [-6, 21, 0.7], ["g", 26, 0.5], [8, 29, 0.6]],
};

function leafColors(recipe, foliage, accent, ground, { groundLeaves = true, accentLeaves = true, haze = 0, shade = 0, spread = 1 } = {}) {
  return recipe.map(([shift, baseLight, satScale]) => {
    const light = clamp(baseLight + shade, 8, 80);
    const groundLeaf = groundLeaves ? [ground[0], Math.max(ground[1], 35)] : [foliage[0] + 6, foliage[1] * 0.55];
    const accentLeaf = accentLeaves ? accent : [foliage[0] + 14, foliage[1]];
    const [h, s] = shift === "a" ? accentLeaf : shift === "g" ? groundLeaf : [foliage[0] + shift * spread, foliage[1]];
    // Haze (fog) takes colour out and lifts the shade toward pale grey.
    const sat = clamp(s * satScale, 15, 90) * (1 - haze * 0.8);
    return hex([h, Math.max(sat, haze ? 6 : 15), light + (58 - light) * haze]);
  });
}

export function deriveLook(
  { ground: groundHex, foliage: foliageHex, accent: accentHex },
  { groundLeaves = true, accentLeaves = true, barkFromAccent = false, fog = false, leafShade = 0, leafSpread = 1 } = {}
) {
  const treeOptions = { groundLeaves, accentLeaves, shade: leafShade, spread: leafSpread };
  const ground = hexToHsl(groundHex);
  const foliage = hexToHsl(foliageHex);
  const accent = hexToHsl(accentHex);
  const [gh] = ground;
  // The ground is always a dark backdrop; its hue and some of its colour
  // carry through.
  const gs = clamp(ground[1], 12, 55);
  // The accent is lifted a little (brighter and slightly richer, so names
  // and buttons stand out) and kept bright enough to read on the ground.
  const [ah, as] = [accent[0], clamp(accent[1] + 4, 20, 88)];
  const al = clamp(accent[2] + 7, 52, 78);
  const accentHsl = [ah, as, al];
  const goldHsl = [ah + 12, clamp(as - 5, 20, 80), clamp(al + 12, 55, 82)];
  const panel = [gh, gs * 0.7, 9];
  const text = [gh, 22, 92];

  const vars = {
    "--bg": hex([gh, gs * 0.75, 5]),
    "--panel": `linear-gradient(180deg, rgba(${rgb([ah, 60, 92])}, 0.035), rgba(${rgb([ah, 60, 92])}, 0.01)), rgba(${rgb(panel)}, 0.8)`,
    "--button": `linear-gradient(135deg, rgba(${rgb(goldHsl)}, 0.14), rgba(${rgb(accentHsl)}, 0.16) 50%, rgba(${rgb([ah, as, 32])}, 0.18)), rgba(${rgb([gh, gs * 0.5, 7])}, 0.82)`,
    "--button-text": hex([ah + 8, clamp(as, 30, 80), 82]),
    "--panel-2": `rgba(${rgb([gh, gs * 0.7, 3.5])}, 0.6)`,
    "--border": `rgba(${rgb(accentHsl)}, 0.2)`,
    "--text": hex(text),
    "--muted": `rgba(${rgb(text)}, 0.6)`,
    "--accent": hex(accentHsl),
    "--green": hex(goldHsl),
    "--pink": hex(goldHsl),
    "--violet": hex([ah - 6, as, 30]),
    "--accent-rgb": rgb(accentHsl),
    "--gold-rgb": rgb(goldHsl),
    "--panel-rgb": rgb(panel),
    "--deep-rgb": rgb([gh, gs * 0.7, 3]),
    "--menu-rgb": rgb([gh, gs * 0.7, 5]),
    "--ember-dark-rgb": rgb([ah - 6, 80, 17]),
    "--ember-mid-rgb": rgb([ah - 4, 75, 26]),
    "--cream-rgb": rgb([ah, 100, 92]),
    "--leaf-rgb": rgb([foliage[0], clamp(foliage[1], 30, 70), 70]),
    "--leaf-2-rgb": rgb([foliage[0] + 30, clamp(foliage[1], 30, 60), 55]),
    "--ink": hex([gh, gs, 7]),
    // The title screen's sky: the ground's hue turned a little toward blue.
    "--sky-1": hex([gh + 50, 45, 64]),
    "--sky-2": hex([gh + 50, 42, 54]),
    "--sky-3": hex([gh + 50, 40, 44]),
    "--sky-4": hex([gh + 50, 40, 35]),
    "--logo-1": hex([ah + 4, as, al + 6]),
    "--logo-2": hex(accentHsl),
    "--logo-3": hex([ah - 4, as, al - 10]),
  };

  const leaves = {
    near: leafColors(leafRecipes.near, foliage, accent, ground, treeOptions),
    mid: leafColors(leafRecipes.mid, foliage, accent, ground, { ...treeOptions, haze: fog ? 0.18 : 0 }),
    far: leafColors(leafRecipes.far, foliage, accent, ground, { ...treeOptions, haze: fog ? 0.6 : 0 }),
    stems: barkFromAccent
      ? { far: fog ? hex([ah, 14, 40]) : hex([ah - 4, 45, 20]), mid: hex([ah - 4, 50, 26]), near: hex([ah - 2, 55, 32]) }
      : { far: hex([gh, 28, 12]), mid: hex([gh, 26, 18]), near: hex([gh, 24, 24]) },
  };

  const trace = [hslToRgb([ah - 8, as, al - 22]), hslToRgb(accentHsl), hslToRgb(goldHsl), hslToRgb([ah + 14, 70, 86])];
  const lightning = { core: rgb([ah, 70, 96]), halo: rgb(goldHsl), sky: rgb([ah + 10, 70, 80]) };
  return { vars, leaves, trace, lightning };
}

// --- The look on the page ------------------------------------------------------

// A look by id, worked out from its colours.
export function getLook(id) {
  const preset = presets.find((look) => look.id === id) ?? presets[0];
  const derived = deriveLook(preset.colors, {
    groundLeaves: preset.groundLeaves !== false,
    accentLeaves: preset.accentLeaves !== false,
    barkFromAccent: Boolean(preset.barkFromAccent),
    fog: Boolean(preset.fog),
    leafShade: preset.leafShade ?? 0,
    leafSpread: preset.leafSpread ?? 1,
  });
  return { ...preset, ...derived, vars: preset.keepPageColors ? {} : derived.vars };
}

// The picker's list, alphabetical.
export const lookOptions = presets.map(({ id, name }) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name));

// The look now on the page, for the parts drawn in code (trees, scope,
// lightning), which read it when they draw.
let currentLook = getLook(defaultLookId);
export function currentLookColors() {
  return currentLook;
}

// Every CSS setting a look can change, so switching clears the last one.
const allVars = Object.keys(deriveLook(presets[0].colors).vars);

// Puts a look on the page: its CSS settings on <html> (and its id as
// data-look, for any rule that needs it).
export function applyLook(id) {
  const look = getLook(id);
  currentLook = look;
  const root = document.documentElement;
  allVars.forEach((name) => root.style.removeProperty(name));
  Object.entries(look.vars).forEach(([name, value]) => root.style.setProperty(name, value));
  root.dataset.look = look.id;
  return look;
}

// The choice is remembered in this browser only.
const storageKey = "foliage-look";
export function loadLookId() {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? "null");
    return presets.some((look) => look.id === saved?.id) ? saved.id : defaultLookId;
  } catch {
    return defaultLookId;
  }
}
export function saveLookId(id) {
  try {
    localStorage.setItem(storageKey, JSON.stringify({ id }));
  } catch {
    // Not remembered (private window or storage blocked).
  }
}
