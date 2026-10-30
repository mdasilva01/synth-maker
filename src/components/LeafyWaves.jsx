// The header's background: a frond drawn from waves. A gently waving midrib
// runs across, and wavy veins branch off it, swept toward the ends, longest
// in the middle like a leaf. Two copies sit at different depths (the far one
// blurred and greener); both sway slowly. Purely decorative.

const width = 1000;
const height = 140;

function round(value) {
  return Math.round(value * 10) / 10;
}

function frond({ centerY, amplitude, spacing, reach, wiggle, phase }) {
  const midribY = (x) => centerY + amplitude * Math.sin((2 * Math.PI * x) / 420 + phase);
  const paths = [];

  const midrib = [];
  for (let x = -20; x <= width + 20; x += 10) midrib.push(`${round(x)} ${round(midribY(x))}`);
  paths.push({ d: `M${midrib.join(" L")}`, main: true });

  for (let x0 = 10; x0 < width; x0 += spacing) {
    // Longest veins in the middle, tapering toward both ends.
    const fromMiddle = Math.abs(x0 - width / 2) / (width / 2);
    const length = reach * (1 - 0.65 * fromMiddle ** 1.5);
    const sweep = x0 < width / 2 ? -1 : 1;
    [-1, 1].forEach((side) => {
      const angle = side * (Math.PI / 2 - 0.75) * 1;
      const dx = Math.cos(angle) * sweep;
      const dy = Math.sin(angle);
      const points = [];
      for (let s = 0; s <= 1.0001; s += 0.05) {
        // Curl toward the end, with a small wave riding along the vein.
        const curl = s * s * 0.45 * sweep;
        const along = s * length;
        const wave = wiggle * Math.sin(2 * Math.PI * 2.2 * s + x0 * 0.05 + phase) * s;
        const x = x0 + dx * along + curl * length * 0.4 - dy * wave * sweep;
        const y = midribY(x0) + dy * along + dx * wave * side;
        points.push(`${round(x)} ${round(y)}`);
      }
      paths.push({ d: `M${points.join(" L")}`, main: false });
    });
  }
  return paths;
}

const near = frond({ centerY: 74, amplitude: 9, spacing: 38, reach: 62, wiggle: 3.5, phase: 0.4 });
const far = frond({ centerY: 62, amplitude: 14, spacing: 30, reach: 80, wiggle: 5, phase: 2.1 });

export default function LeafyWaves() {
  return (
    <svg className="leafy-waves" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id="leafy-fall" x1="0" x2="1" y1="0" y2="0">
          <stop offset="0" stopColor="#d1451b" />
          <stop offset="0.3" stopColor="#f08a24" />
          <stop offset="0.5" stopColor="#f2c14e" />
          <stop offset="0.7" stopColor="#f08a24" />
          <stop offset="1" stopColor="#d1451b" />
        </linearGradient>
        <filter id="leafy-depth">
          <feGaussianBlur stdDeviation="2.2" />
        </filter>
      </defs>
      <g className="leafy-far" filter="url(#leafy-depth)" stroke="#5fae6e" fill="none">
        {far.map((path) => (
          <path key={path.d} d={path.d} strokeWidth={path.main ? 3 : 1.6} />
        ))}
      </g>
      <g className="leafy-near" stroke="url(#leafy-fall)" fill="none" strokeLinecap="round">
        {near.map((path) => (
          <path key={path.d} d={path.d} strokeWidth={path.main ? 2 : 1.1} />
        ))}
      </g>
    </svg>
  );
}
