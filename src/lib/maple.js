// Maple leaves, for the header's bush, the leaves shaken out of it and the
// title screen's falling leaves. Each is grown the way fractal coastlines and branches are: a
// rough five-lobed outline (pointed lobes, deep notches between them, a
// couple of teeth along each lobe) is split again and again, every new
// midpoint pushed in or out a little less than the last, so the edge ends
// up finely toothed. The veins branch the same way: five main veins
// fanning from the stem to the lobe tips, with smaller veins off those.
//
// Everything is in a 1 x 1 box: the tip of the top lobe at the top, the
// stem's end at the bottom (`stemEnd`). Draw it with the canvas transform
// set to map that box where the leaf goes.

export function seeded(seed) {
  let state = seed >>> 0 || 1;
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

// Where the lobes meet the stem, and where the stem ends.
const mapleCenter = [0.5, 0.6];
export const stemEnd = [0.47, 0.99];

// The five lobes, in order around the leaf from the stem (lower left, up
// over the top, down to lower right): direction (radians, 0 = right, y
// down, always increasing) and reach.
const lobes = [
  [Math.PI * 0.86, 0.36],
  [Math.PI * 1.17, 0.5],
  [Math.PI * 1.5, 0.6],
  [Math.PI * 1.83, 0.5],
  [Math.PI * 2.14, 0.36],
];

function outline(random) {
  const [cx, cy] = mapleCenter;
  const jitter = (value) => value * (0.9 + random() * 0.2);
  const polar = (angle, radius) => [cx + Math.cos(angle) * radius, cy + Math.sin(angle) * radius];
  // Around the leaf from the notch at the stem: for each lobe, two teeth
  // up the near side, the tip, two teeth down the far side, then the notch
  // before the next lobe.
  const points = [polar(Math.PI * 0.5, 0.07)];
  lobes.forEach(([angle, reach], i) => {
    // The notches either side (the stem's notch at both ends).
    const start = i === 0 ? Math.PI * 0.5 : (lobes[i - 1][0] + angle) / 2;
    const next = i === lobes.length - 1 ? Math.PI * 2.5 : lobes[i + 1][0];
    const before = angle - (angle - start) * 0.5;
    const after = angle + (next - angle) * 0.25;
    const tip = jitter(reach);
    points.push(polar(before - (angle - before) * 0.35, tip * 0.62));
    points.push(polar(before, tip * 0.78));
    points.push(polar(angle, tip));
    points.push(polar(after, tip * 0.78));
    points.push(polar(after + (after - angle) * 0.4, tip * 0.6));
    if (i < lobes.length - 1) points.push(polar((angle + next) / 2, jitter(0.21)));
  });
  let edge = points;
  let roughness = 0.035;
  for (let level = 0; level < 4; level++) {
    const split = [];
    edge.forEach((point, i) => {
      const after = edge[(i + 1) % edge.length];
      split.push(point);
      const [ax, ay] = point;
      const [bx, by] = after;
      const length = Math.hypot(bx - ax, by - ay) || 1;
      // Pushed along the edge's normal; mostly outward, so it reads as teeth.
      const push = (random() * 1.4 - 0.4) * roughness;
      split.push([(ax + bx) / 2 + ((by - ay) / length) * push, (ay + by) / 2 - ((bx - ax) / length) * push]);
    });
    edge = split;
    roughness *= 0.5;
  }
  return edge;
}

// A vein that wanders a little and, while `depth` allows, branches.
function growVeins(random, veins, x, y, angle, length, width, depth) {
  const steps = 6;
  let [px, py] = [x, y];
  let direction = angle;
  const line = [[px, py]];
  for (let i = 0; i < steps; i++) {
    direction += (random() - 0.5) * 0.18;
    px += Math.cos(direction) * (length / steps);
    py += Math.sin(direction) * (length / steps);
    line.push([px, py]);
  }
  veins.push({ line, width });
  if (depth === 0) return;
  for (let b = 1; b <= 4; b++) {
    const at = line[Math.min(steps - 1, Math.floor((b / 5) * steps) + 1)];
    const side = b % 2 ? 1 : -1;
    growVeins(random, veins, at[0], at[1], angle + side * (0.7 + random() * 0.3), length * 0.4, width * 0.55, depth - 1);
  }
}

// Draws one maple leaf in the box (see above). `back` darkens it (its far
// side); `veins` false leaves the veins out (tiny, distant leaves).
export function drawMaple(ctx, random, { color, back = false, veins = true, veinColor } = {}) {
  const edge = outline(random);
  ctx.beginPath();
  edge.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fillStyle = color;
  ctx.fill();
  if (back) {
    ctx.fillStyle = "rgba(0, 0, 0, 0.35)";
    ctx.fill();
  }
  const lines = [];
  lobes.forEach(([angle, reach]) => growVeins(random, lines, mapleCenter[0], mapleCenter[1], angle, reach * 0.88, 0.02, 1));
  if (veins) {
    ctx.save();
    ctx.clip();
    ctx.strokeStyle = veinColor ?? (back ? "rgba(255, 255, 255, 0.12)" : "rgba(10, 30, 15, 0.38)");
    ctx.lineCap = "round";
    lines.forEach(({ line, width }) => {
      ctx.lineWidth = width;
      ctx.beginPath();
      line.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
      ctx.stroke();
    });
    ctx.restore();
  }
  ctx.strokeStyle = back ? "rgba(0, 0, 0, 0.45)" : "rgba(30, 55, 30, 0.9)";
  ctx.lineWidth = 0.028;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(mapleCenter[0], mapleCenter[1]);
  ctx.quadraticCurveTo(0.52, 0.82, stemEnd[0], stemEnd[1]);
  ctx.stroke();
}

// One leaf on its own square canvas (`size` px, `pad` px clear at the
// edges), drawn once and then scaled and turned every frame.
export function mapleSprite(random, size, pad, options) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  const scale = size - pad * 2;
  ctx.setTransform(scale, 0, 0, scale, pad, pad);
  drawMaple(ctx, random, options);
  return canvas;
}
