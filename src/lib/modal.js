// Modal synthesis: a struck object rings as a sum of its vibration modes. Each
// mode has a frequency (a ratio of the played note), a decay time, and a
// shape over the object's surface. Striking at a point excites each mode by
// how much that mode moves there, so hitting a node of a mode silences it.
//
// Surfaces use normalized coordinates (u, v) in 0..1:
//   bar, string: u along the length (v unused)
//   plate:       u across, v down
//   membrane:    u = radius (0 center, 1 rim), v = angle / 2π
//   bell:        u = angle / 2π, v = height (0 crown, 1 rim)
// The strike point is stored in the same coordinates.

export const modalShapes = [
  // strike: where a player would usually hit it (applied when switching shape).
  { id: "bar", label: "Bar", strike: [0.4, 0.5], note: "free bar like a xylophone or marimba key; inharmonic, bright attack" },
  { id: "plate", label: "Plate", strike: [0.37, 0.31], note: "rectangular plate; dense, gong-like clusters of modes" },
  { id: "membrane", label: "Drum", strike: [0.45, 0], note: "circular membrane; tom and tabla-like Bessel modes" },
  { id: "bell", label: "Bell", strike: [0, 0.92], note: "bell partials with a hum an octave below the note" },
  { id: "string", label: "String", strike: [0.13, 0.5], note: "struck string; near-harmonic, slightly stretched by stiffness" },
];

// decay: seconds for the lowest mode to fall 60 dB at the default Decay.
// damping: how much faster higher modes die (decay / ratio^damping).
// stiffness: stretches string overtones upward.
export const modalMaterials = [
  { id: "wood", label: "Wood", decay: 0.9, damping: 1.15, stiffness: 0.0004, note: "short, warm, upper modes vanish quickly" },
  { id: "metal", label: "Metal", decay: 2.4, damping: 0.8, stiffness: 0.0012, note: "bright, tight strike with a ringing body; overtones fade fast" },
  { id: "glass", label: "Glass", decay: 2.6, damping: 0.55, stiffness: 0.0008, note: "clear and pure with a glassy shimmer" },
  { id: "ceramic", label: "Ceramic", decay: 1.4, damping: 0.8, stiffness: 0.0006, note: "dry clink between wood and glass" },
  { id: "skin", label: "Skin", decay: 0.6, damping: 0.9, stiffness: 0, note: "soft, damped, drum-head thud" },
];

export function createDefaultModal() {
  return {
    enabled: false,
    shape: "bar",
    material: "wood",
    strikeU: 0.4,
    strikeV: 0.5,
    hardness: 0.55,
    decay: 1,
    stretch: 0,
    level: 0.6,
  };
}

function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function sanitizeModal(value) {
  const fallback = createDefaultModal();
  if (!value || typeof value !== "object") return fallback;
  const number = (key, min, max) => clamp(Number.isFinite(Number(value[key])) ? Number(value[key]) : fallback[key], min, max);
  return {
    enabled: Boolean(value.enabled),
    shape: modalShapes.some((shape) => shape.id === value.shape) ? value.shape : fallback.shape,
    material: modalMaterials.some((material) => material.id === value.material) ? value.material : fallback.material,
    strikeU: number("strikeU", 0, 1),
    strikeV: number("strikeV", 0, 1),
    hardness: number("hardness", 0, 1),
    decay: number("decay", 0.1, 4),
    stretch: number("stretch", -0.5, 0.5),
    level: number("level", 0, 1),
  };
}

// --- Mode tables -----------------------------------------------------------

// Free-free beam: roots of cos(b)cosh(b) = 1.
const barBetas = [4.73004, 7.85320, 10.99561, 14.13717, 17.27876, 20.42035, 23.56194];

function barShape(beta) {
  const sigma = (Math.cosh(beta) - Math.cos(beta)) / (Math.sinh(beta) - Math.sin(beta));
  return (u) => {
    const x = beta * u;
    return (Math.cosh(x) + Math.cos(x) - sigma * (Math.sinh(x) + Math.sin(x))) / 2;
  };
}

// Zeros of the Bessel functions J_m, by m.
const besselZeros = [
  [2.40483, 5.52008, 8.65373, 11.79153],
  [3.83171, 7.01559, 10.17347, 13.32369],
  [5.13562, 8.41724, 11.61984, 14.79595],
  [6.38016, 9.76102, 13.01520],
  [7.58834, 11.06471],
  [8.77148, 12.33860],
  [9.93611],
];

export function besselJ(m, x) {
  let sum = 0;
  let term = (x / 2) ** m;
  for (let k = 1; k <= m; k++) term /= k;
  for (let k = 0; k < 40; k++) {
    sum += term;
    term *= -((x / 2) ** 2) / ((k + 1) * (k + 1 + m));
    if (Math.abs(term) < 1e-12) break;
  }
  return sum;
}

// Church bell partials relative to the prime, with the number of nodal
// meridians each has (m). Higher partials concentrate toward the rim.
const bellPartials = [
  [0.5, 2],
  [1, 2],
  [1.19, 3],
  [1.5, 3],
  [2, 4],
  [2.51, 4],
  [2.66, 5],
  [3.01, 5],
  [4.02, 6],
  [4.55, 6],
  [5.33, 7],
  [6.03, 8],
];

const plateAspect = 0.7;

function getRawModes(shape, material) {
  if (shape === "bar") {
    return barBetas.map((beta) => ({ ratio: (beta / barBetas[0]) ** 2, shape: barShape(beta) }));
  }

  if (shape === "string") {
    const stiffness = material?.stiffness ?? 0;
    return Array.from({ length: 24 }, (_, i) => {
      const n = i + 1;
      return { ratio: (n * Math.sqrt(1 + stiffness * n * n)) / Math.sqrt(1 + stiffness), shape: (u) => Math.sin(n * Math.PI * u) };
    });
  }

  if (shape === "plate") {
    const base = 1 + 1 / plateAspect ** 2;
    const modes = [];
    for (let m = 1; m <= 6; m++) {
      for (let n = 1; n <= 6; n++) {
        modes.push({ ratio: (m * m + (n / plateAspect) ** 2) / base, shape: (u, v) => Math.sin(m * Math.PI * u) * Math.sin(n * Math.PI * v) });
      }
    }
    return modes.sort((a, b) => a.ratio - b.ratio).slice(0, 24);
  }

  if (shape === "membrane") {
    const modes = [];
    besselZeros.forEach((zeros, m) => {
      zeros.forEach((zero) => {
        modes.push({
          ratio: zero / besselZeros[0][0],
          // Oriented so the strike point sits on the mode's angular peak; the
          // other orientation of each m > 0 pair is not excited.
          shape: (u, v, strikeV = 0) => besselJ(m, zero * u) * Math.cos(m * 2 * Math.PI * (v - strikeV)),
        });
      });
    });
    return modes.sort((a, b) => a.ratio - b.ratio).slice(0, 24);
  }

  // bell
  return bellPartials.map(([ratio, m], index) => ({
    ratio,
    shape: (u, v, strikeU = 0) => Math.cos(m * 2 * Math.PI * (u - strikeU)) * v ** (0.35 + index * 0.22),
  }));
}

// A mode's displacement at (u, v). Membrane and bell modes come in rotated
// pairs; they are oriented to the strike angle so the strike lands on a peak
// and only that orientation rings.
export function evaluateMode(modal, mode, u, v) {
  if (modal.shape === "membrane") return mode.shape(u, v, modal.strikeV);
  if (modal.shape === "bell") return mode.shape(u, v, modal.strikeU);
  return mode.shape(u, v);
}

// Mode shapes for drawing: each mode with its normalized amplitude at the
// current strike point, so the viewer and the sound agree.
export function getModes(modal) {
  const material = modalMaterials.find((item) => item.id === modal.material) || modalMaterials[0];
  const raw = getRawModes(modal.shape, material);
  const stretch = 1 + (modal.stretch || 0);

  const modes = raw.map((mode) => {
    const atStrike = evaluateMode(modal, mode, modal.strikeU, modal.strikeV);
    const ratio = mode.ratio ** stretch;
    return {
      ratio,
      decay: Math.max(0.02, (material.decay * (modal.decay ?? 1)) / Math.max(ratio, 0.25) ** material.damping),
      amp: atStrike,
      shape: mode.shape,
    };
  });

  const total = modes.reduce((sum, mode) => sum + Math.abs(mode.amp), 0) || 1;
  return modes.map((mode) => ({ ...mode, amp: mode.amp / total }));
}

// What the resonator worklet needs: ratio, decay and amplitude per mode
// (modes the strike barely excites are dropped).
export function getModalSpectrum(modal) {
  return getModes(modal)
    .filter((mode) => Math.abs(mode.amp) > 0.002)
    .map(({ ratio, decay, amp }) => ({ ratio, decay, amp }));
}

// Mallet contact time: soft mallets press longer, which rolls off the highs.
export function getMalletSeconds(hardness) {
  // 6 ms for a felt mallet down to 0.25 ms for a hard one, on a log scale.
  return 0.006 * (0.00025 / 0.006) ** clamp(hardness, 0, 1);
}
