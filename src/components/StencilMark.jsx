import { useId } from "react";

// The Foliage name: a solid orange leaf with the word cut out of it, like a
// stencil. A midrib runs the full length of the leaf (cut out, straight
// through the middle of the letters) and leaves it as a solid stem; thin
// veins, also cut out, run from the midrib out to the edge, sweeping toward
// the tip, each with a small side branch. Everything cut out shows what's
// behind (the sky on the title screen, the forest in the header).

const width = 680;
const height = 240;
const tipX = 40;
const baseX = 580;
const midY = 120;

// The outline: the smooth leaf shape (two curves, tip to stem and back),
// then serrated like a real leaf's edge: a tooth between every pair of
// points, leaning toward the tip, biggest where the leaf is widest, and
// each edge roughened a little more at a finer scale (always the same, from
// a fixed seed, so the logo never changes).
function cubic(p0, p1, p2, p3, t) {
  const u = 1 - t;
  return [0, 1].map((k) => u * u * u * p0[k] + 3 * u * u * t * p1[k] + 3 * u * t * t * p2[k] + t * t * t * p3[k]);
}

function leafOutline() {
  let seed = 7;
  const random = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const tip = [tipX, midY];
  const base = [baseX, midY];
  const sides = [
    { from: tip, a: [tipX + 110, midY - 118], b: [baseX - 170, midY - 120], to: base, out: -1 },
    { from: base, a: [baseX - 170, midY + 120], b: [tipX + 110, midY + 118], to: tip, out: 1 },
  ];
  const points = [];
  sides.forEach(({ from, a, b, to, out }) => {
    const steps = 46;
    for (let i = 0; i < steps; i++) {
      const p = cubic(from, a, b, to, i / steps);
      const q = cubic(from, a, b, to, (i + 1) / steps);
      points.push(p);
      // The tooth: out from the edge, leaning toward the tip (left).
      const size = 7.5 * (Math.abs((p[1] + q[1]) / 2 - midY) / 92) ** 0.6;
      const lean = 0.35;
      const mid = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
      points.push([mid[0] - size * lean - (q[0] - p[0]) * 0.25, mid[1] + out * size * (0.75 + random() * 0.5)]);
    }
  });
  // A finer roughness on every edge.
  const rough = [];
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length];
    rough.push(p);
    const length = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const push = (random() - 0.5) * 1.6;
    rough.push([(p[0] + q[0]) / 2 + (-(q[1] - p[1]) / length) * push, (p[1] + q[1]) / 2 + ((q[0] - p[0]) / length) * push]);
  });
  return `M${rough.map(([x, y]) => `${Math.round(x * 10) / 10} ${Math.round(y * 10) / 10}`).join(" L")} Z`;
}

const outline = leafOutline();

// Half the leaf's height at x: pointed at both ends, fullest in the middle.
function halfWidth(x) {
  const t = Math.min(1, Math.max(0, (x - tipX) / (baseX - tipX)));
  return 92 * Math.sin(Math.PI * t) ** 0.85;
}

const round = (value) => Math.round(value * 10) / 10;

// The veins: pairs along the midrib, each curving out to the edge toward
// the tip, with one small branch.
const veins = [];
for (let i = 1; i <= 13; i++) {
  const x0 = tipX + 40 + (i * (baseX - tipX - 40)) / 13;
  [-1, 1].forEach((side) => {
    const reach = halfWidth(x0 - 30) * 0.9;
    veins.push({
      d: `M${round(x0)} ${midY} Q ${round(x0 - 0.15 * reach)} ${round(midY + side * reach * 0.6)} ${round(x0 - 0.6 * reach)} ${round(midY + side * reach)}`,
      w: 1,
    });
    const bx = x0 - 0.12 * reach;
    const by = midY + side * reach * 0.45;
    veins.push({ d: `M${round(bx)} ${round(by)} L ${round(bx - 0.28 * reach)} ${round(by + side * reach * 0.1)}`, w: 0.6 });
  });
}

export function StencilMark({ className = "" }) {
  const id = useId().replace(/[^a-zA-Z0-9-]/g, "");
  return (
    <svg className={`stencil-mark ${className}`} viewBox={`0 0 ${width} ${height}`} role="img" aria-label="Foliage">
      <defs>
        <linearGradient id={`${id}-fill`} x1="0" x2="1" y1="0" y2="1">
          <stop offset="0" style={{ stopColor: "var(--logo-1)" }} />
          <stop offset="0.5" style={{ stopColor: "var(--logo-2)" }} />
          <stop offset="1" style={{ stopColor: "var(--logo-3)" }} />
        </linearGradient>
        <mask id={`${id}-cut`}>
          <path d={outline} fill="#fff" />
          {veins.map(({ d, w }) => (
            <path key={d} d={d} stroke="#000" strokeWidth={w} fill="none" strokeLinecap="round" />
          ))}
          <path d={`M${tipX + 6} ${midY} L${baseX - 4} ${midY}`} stroke="#000" strokeWidth="2" strokeLinecap="round" />
          <text className="stencil-word" x={(tipX + baseX) / 2} y={midY + 38} textAnchor="middle" fontSize="112" fill="#000">
            Foliage
          </text>
        </mask>
      </defs>
      <rect width={width} height={height} fill={`url(#${id}-fill)`} mask={`url(#${id}-cut)`} />
      {/* The leaf's own shape (and stem), invisible, for clicks and hover:
          only the leaf itself counts, not the box around it. */}
      <path className="stencil-hit" d={`${outline} M${baseX - 2} ${midY - 6} h48 v22 h-48 Z`} fill="transparent" />
      <path d={`M${baseX - 2} ${midY} L${baseX + 28} ${midY} q 12 1 18 10`} stroke={`url(#${id}-fill)`} strokeWidth="6" fill="none" strokeLinecap="round" />
    </svg>
  );
}
