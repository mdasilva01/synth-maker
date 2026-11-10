// The geometry of the Foliage mark (components/LeafLogo.jsx): a maple
// leaf in line art in a 64 x 64 view. Kept apart from the component so the
// favicon (public/favicon.svg) can be written from the same drawing.

export const round = (value) => Math.round(value * 10) / 10;
const pathOf = (points) => `M${points.map(([x, y]) => `${round(x)} ${round(y)}`).join(" L")}`;

// A filled shape along a centre line whose width goes from w0 to w1.
function taper(points, w0, w1) {
  const left = [];
  const right = [];
  points.forEach(([x, y], i) => {
    const [px, py] = points[Math.max(0, i - 1)];
    const [qx, qy] = points[Math.min(points.length - 1, i + 1)];
    const length = Math.hypot(qx - px, qy - py) || 1;
    const [nx, ny] = [-(qy - py) / length, (qx - px) / length];
    const half = (w0 + (w1 - w0) * (i / (points.length - 1))) / 2;
    left.push([x + nx * half, y + ny * half]);
    right.push([x - nx * half, y - ny * half]);
  });
  return `${pathOf([...left, ...right.reverse()])} Z`;
}

// The leaf in its own unit box (as in lib/maple.js, but drawn clean, with
// no randomness), placed in the 64 x 64 view: scaled, tilted a little and
// centred.
const center = [0.5, 0.6];
const lobes = [
  [Math.PI * 0.86, 0.36],
  [Math.PI * 1.17, 0.5],
  [Math.PI * 1.5, 0.6],
  [Math.PI * 1.83, 0.5],
  [Math.PI * 2.14, 0.36],
];
const scale = 56;
const tilt = (-22 * Math.PI) / 180;
const placeAt = [32, 34];

function place([u, v]) {
  const dx = (u - center[0]) * scale;
  const dy = (v - center[1]) * scale;
  return [placeAt[0] + dx * Math.cos(tilt) - dy * Math.sin(tilt), placeAt[1] + dx * Math.sin(tilt) + dy * Math.cos(tilt)];
}

const polar = (angle, radius) => [center[0] + Math.cos(angle) * radius, center[1] + Math.sin(angle) * radius];

// A straight-ish vein from `from` toward `angle`, `length` long, as points.
function veinLine(from, angle, length, bend = 0.06) {
  const points = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const a = angle + bend * Math.sin(Math.PI * t);
    points.push([from[0] + Math.cos(a) * length * t, from[1] + Math.sin(a) * length * t]);
  }
  return points;
}

export function leafPaths() {
  // One lobe's edge from the notch before it to the notch after it: the
  // radius climbs steadily to the tip and falls again, with a small tooth
  // standing out every other step, so the line never doubles back.
  const notchAngle = (i) => (i <= 0 ? Math.PI * 0.5 : i >= lobes.length ? Math.PI * 2.5 : (lobes[i - 1][0] + lobes[i][0]) / 2);
  const notchRadius = (i) => (i <= 0 || i >= lobes.length ? 0.07 : 0.21);
  const lobeEdge = (i) => {
    const [angle, reach] = lobes[i];
    const steps = [0.2, 0.36, 0.5, 0.63, 0.75, 0.86, 0.94];
    const side = (fromAngle, fromRadius, reverse) => {
      const points = steps.map((t, k) => {
        const radius = fromRadius + (reach - fromRadius) * t ** 0.7;
        const tooth = k % 2 === 1 ? 1.08 : 1;
        // Lobes are narrower than the gap between notches: they reach
        // across only part of it, near the tip.
        return polar(fromAngle + (angle - fromAngle) * (0.25 + 0.75 * t), radius * tooth);
      });
      return reverse ? points.reverse() : points;
    };
    const points = [...side(notchAngle(i), notchRadius(i), false), polar(angle, reach), ...side(notchAngle(i + 1), notchRadius(i + 1), true)];
    if (i < lobes.length - 1) points.push(polar(notchAngle(i + 1), notchRadius(i + 1)));
    return points;
  };
  const stemNotch = polar(Math.PI * 0.5, 0.07);
  const topTip = polar(lobes[2][0], lobes[2][1]);
  const top = lobeEdge(2);
  const tipIndex = top.findIndex(([x, y]) => x === topTip[0] && y === topTip[1]);
  const leftOutline = [stemNotch, ...lobeEdge(0), ...lobeEdge(1), ...top.slice(0, tipIndex + 1)];
  const rightOutline = [...top.slice(tipIndex), ...lobeEdge(3), ...lobeEdge(4), stemNotch];

  // A lobe's veins: the main one to the tip, and two smaller ones off it.
  const lobeVeins = (i, sides = [-1, 1]) => {
    const [angle, reach] = lobes[i];
    const main = veinLine(center, angle, reach * 0.86);
    const small = [];
    [0.38, 0.62].forEach((at, k) => {
      const from = main[Math.round(at * 8)];
      sides.forEach((side) => small.push(veinLine(from, angle + side * (0.75 - k * 0.15), reach * (0.36 - k * 0.08), side * 0.05)));
    });
    return { main, small };
  };
  const placed = (points) => points.map(place);
  const halfVeins = (indexes, topSide) => {
    const veins = [];
    indexes.forEach((i) => {
      const { main, small } = lobeVeins(i);
      veins.push(taper(placed(main), 2.4, 0.5));
      small.forEach((line) => veins.push(taper(placed(line), 1.1, 0.3)));
    });
    // This half's side of the top lobe's small veins.
    lobeVeins(2, [topSide]).small.forEach((line) => veins.push(taper(placed(line), 1.1, 0.3)));
    return veins;
  };

  const stemFrom = place(stemNotch);
  const stemEnd = place([0.47, 0.99]);
  const stemBend = place([0.53, 0.84]);
  return {
    midrib: taper(placed(lobeVeins(2).main), 3, 0.6),
    left: { outline: pathOf(placed(leftOutline)), veins: halfVeins([0, 1], -1) },
    right: { outline: pathOf(placed(rightOutline)), veins: halfVeins([3, 4], 1) },
    stem: `M${round(stemFrom[0])} ${round(stemFrom[1])} Q${round(stemBend[0])} ${round(stemBend[1])} ${round(stemEnd[0])} ${round(stemEnd[1])}`,
  };
}

