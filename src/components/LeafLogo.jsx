import { leafPaths } from "../lib/leafLogoPaths.js";

// The Foliage mark: a maple leaf in line art. Its outline (five
// pointed lobes, toothed edges, deep notches) is a single stroke; a main
// vein runs from where the lobes meet out to each lobe's tip, with smaller
// veins off each toward the teeth. Like a real leaf, the veins are thickest
// at the base and taper toward their ends. Coloured in a narrow band around
// the title's middle orange. The whole leaf flutters from its stem with
// the output level (--energy, see App.css), so it moves when a note plays.
// public/favicon.svg is the same drawing at rest.

const paths = leafPaths();

function Half({ half, className }) {
  return (
    <g className={`leaf-side ${className}`}>
      <path d={half.outline} fill="none" stroke="url(#leaf-fall)" strokeWidth="2" />
      {half.veins.map((d) => (
        <path key={d} d={d} fill="url(#leaf-fall)" stroke="none" />
      ))}
    </g>
  );
}

export default function LeafLogo({ size = 22 }) {
  return (
    <svg className="leaf-logo" width={size} height={size} viewBox="0 0 64 64" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <defs>
        <linearGradient id="leaf-fall" gradientUnits="userSpaceOnUse" x1="8" y1="58" x2="56" y2="8">
          <stop offset="0" style={{ stopColor: "var(--logo-1)" }} />
          <stop offset="0.5" style={{ stopColor: "var(--logo-2)" }} />
          <stop offset="1" style={{ stopColor: "var(--logo-3)" }} />
        </linearGradient>
      </defs>
      <Half half={paths.left} className="leaf-left" />
      <Half half={paths.right} className="leaf-right" />
      <path d={paths.midrib} fill="url(#leaf-fall)" />
      <path d={paths.stem} stroke="url(#leaf-fall)" strokeWidth="3" />
    </svg>
  );
}

// The title, letter by letter, coloured along a gentle orange gradient. The
// letters ripple with the sound (--energy), so the name moves with the
// leaves; when quiet they rest.
// A gentle spread around the middle orange, not gold to red.
const titleStops = [
  [0, [200, 128, 64]],
  [0.45, [186, 104, 46]],
  [1, [158, 84, 40]],
];

function titleColor(t) {
  const i = t <= titleStops[1][0] ? 0 : 1;
  const [t0, c0] = titleStops[i];
  const [t1, c1] = titleStops[i + 1];
  const f = (t - t0) / (t1 - t0);
  return `rgb(${c0.map((value, k) => Math.round(value + (c1[k] - value) * f)).join(",")})`;
}

// `logo` rides after the last letter as one more step of the ripple, so it
// moves with the name.
export function BrandTitle({ text, logo }) {
  const letters = [...text];
  return (
    <h1 className="brand-title" aria-label={text}>
      {letters.map((letter, index) => (
        <span
          key={index}
          aria-hidden="true"
          className={letter === " " ? "brand-space" : "brand-letter"}
          style={{ color: titleColor(index / Math.max(1, letters.length - 1)), animationDelay: `${index * -0.09}s` }}
        >
          {letter === " " ? "\u00a0" : letter}
        </span>
      ))}
      {logo && (
        <span aria-hidden="true" className="brand-letter brand-mark" style={{ animationDelay: `${letters.length * -0.09}s` }}>
          {logo}
        </span>
      )}
    </h1>
  );
}
