import { useEffect, useLayoutEffect, useRef } from "react";
import { drawMaple, seeded as seededMaple, stemEnd } from "../lib/maple.js";
import { getLook, defaultLookId } from "../lib/looks.js";

// The header's background: a bush. Stems grow up from below the header's
// bottom edge and branch, and leaves grow along every branch, angled out
// and up from it, alternating sides. Three depths: the far layer is
// smaller, darker and blurred; the middle one larger and brighter; the
// near one largest and brightest, with a midrib and veins like the logo.
// Leaves are solid shapes drawn back to front, so nearer ones cover farther
// ones the way real foliage does. The canvas as a whole is faded (CSS) so
// the controls stay readable, and leaves behind the logo and name are
// fainter still.
//
// Drawing cost: each moving plant (a stem with all its branches and
// leaves) is drawn once into its own image, and each frame only places
// those images, tilted. The far layer never moves, so it is drawn once into
// a blurred backdrop. Nothing is redrawn while everything is still or the
// header is off-screen.
//
// Motion: none while it's quiet. When notes play, whole plants sway from
// where they grow out of the ground, the way a bush moves in a gust, rather
// than each leaf fluttering on its own. Louder sound (--level) sways them
// further, each plant by its own amount and with its own lag, and higher
// notes (--pitch) sway them a little faster; when the sound stops they ease
// back to rest and stop. The near plants move most, the middle ones less,
// the far ones not at all. Still if the system asks for reduced motion.
//
// The bush is designed, not random: the same on every load. Its outline
// follows a planned shape (growthHeight): tall, full growth at both ends,
// medium behind the button rows, and low under the logo and name so the
// title has a clear space, with stems leaning gently in toward the middle
// to frame it. Small details (exact angles, sizes, colours) come from a
// fixed seed per stem, so they look natural but never change. Positions are
// fractions of the width, so wider or narrower windows get the same shape.

// Leaf colours per layer and each layer's stem colour come from the look
// (lib/looks.js, the `leaves` prop); the bush is rebuilt when they change.
let activeLeaves = getLook(defaultLookId).leaves;
const palettes = () => activeLeaves;
const stemColor = (layerId) => activeLeaves.stems[layerId];
// `stems`: how many per layer across a 1000 px header (more or fewer on
// wider or narrower ones, so the density stays the same). `sway`: the most
// a plant in that layer tilts (radians) at full volume.
const layers = [
  { id: "far", stems: 26, scale: 0.6, autumn: 0.08, blur: 1.6, sway: 0 },
  { id: "mid", stems: 16, scale: 0.85, autumn: 0.12, blur: 0, sway: 0.03 },
  { id: "near", stems: 10, scale: 1.1, autumn: 0.16, blur: 0, sway: 0.055 },
];

// A small seeded random (mulberry32): the same numbers for the same seed.
function seeded(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    rand: (min, max) => min + next() * (max - min),
    pick: (list) => list[Math.floor(next() * list.length)],
    chance: (p) => next() < p,
  };
}

const smoothstep = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// How high the bush reaches at x (0..1 across), as a share of the header's
// height: 0.4 in the middle under the title, rising to 1.1 at both ends.
function growthHeight(x) {
  return 0.4 + 0.7 * smoothstep(0.06, 0.42, Math.abs(x - 0.5));
}

// How strongly something at (x, y) (shares of width and height) shows: a
// quarter strength right behind the logo and name, full outside an
// ellipse around them.
function strengthAt(x, y) {
  const distance = Math.hypot((x - 0.5) / 0.26, (y - 0.22) / 0.34);
  return 0.25 + 0.75 * smoothstep(0, 1, distance);
}

// One branch: a gently curving line that leans back toward "up" as it
// grows, with leaves along its outer part and, while young enough, 1-3
// side branches.
function growBranch(bush, layer, rng, plant, x, y, angle, length, thickness, generation) {
  const { rand } = rng;
  const steps = 10;
  const points = [[x, y]];
  let direction = angle;
  for (let i = 1; i <= steps; i++) {
    // Drift a little, pulled toward pointing up (-PI/2).
    direction += rand(-0.09, 0.09) + (-Math.PI / 2 - direction) * 0.06;
    const [px, py] = points[i - 1];
    points.push([px + Math.cos(direction) * (length / steps), py + Math.sin(direction) * (length / steps)]);
  }
  bush.branches.push({ layer: layer.id, plant, points, thickness });

  const at = (s) => {
    const index = Math.min(steps - 1, Math.floor(s * steps));
    const [ax, ay] = points[index];
    const [bx, by] = points[index + 1];
    const t = s * steps - index;
    return { x: ax + (bx - ax) * t, y: ay + (by - ay) * t, angle: Math.atan2(by - ay, bx - ax) };
  };

  // Leaves along the outer part, alternating sides, plus one at the tip.
  const leafSize = layer.scale * rand(13, 19) * (generation === 0 ? 1.1 : 1);
  const spacing = leafSize * (layer.spacing ?? 0.42);
  let side = rng.chance(0.5) ? -1 : 1;
  for (let along = length * (generation === 0 ? 0.18 : 0.12); along < length; along += spacing * rand(0.8, 1.2)) {
    const spot = at(along / length);
    addLeaf(bush, layer, rng, plant, spot.x, spot.y, spot.angle + side * rand(0.55, 1.0), leafSize * rand(0.75, 1.15));
    side = -side;
  }
  const tip = at(1);
  addLeaf(bush, layer, rng, plant, tip.x, tip.y, tip.angle + rand(-0.2, 0.2), leafSize * rand(0.9, 1.2));

  if (generation < 2) {
    const children = generation === 0 ? Math.round(rand(2, 3)) : Math.round(rand(1, 2));
    for (let c = 0; c < children; c++) {
      const spot = at(rand(0.3, 0.8));
      const turn = (rng.chance(0.5) ? -1 : 1) * rand(0.45, 0.95);
      growBranch(bush, layer, rng, plant, spot.x, spot.y, spot.angle + turn, length * rand(0.45, 0.7), thickness * 0.6, generation + 1);
    }
  }
}

// The trunk under a plant: from its base at the closed header's edge down
// past `total`, bending gently, a little thicker, dense with leaves and
// side branches. `height0` is the closed header's height (twigs scale to it).
function growTrunk(bush, layer, plant, base, total, thickness, seed, height0) {
  const rng = seeded(seed);
  const { rand } = rng;
  const steps = 8;
  const points = [[base[0], base[1]]];
  const drift = rand(-0.18, 0.18);
  const length = total + 10 - base[1];
  for (let i = 1; i <= steps; i++) {
    const [px, py] = points[i - 1];
    const wobble = drift + rand(-0.06, 0.06);
    points.push([px + Math.sin(wobble) * (length / steps), py + Math.cos(wobble) * (length / steps)]);
  }
  bush.branches.push({ layer: layer.id, plant, points, thickness: thickness * 1.25 });
  // As leafy as the top: leaves close together all the way down, and a
  // leafy side branch every so often, reaching up and outward.
  const leafSize = layer.scale * rand(13, 19);
  const point = (along) => {
    const index = Math.min(steps - 1, Math.floor((along / length) * steps));
    const [ax, ay] = points[index];
    const [bx, by] = points[index + 1];
    const t = (along / length) * steps - index;
    return [ax + (bx - ax) * t, ay + (by - ay) * t];
  };
  let side = rng.chance(0.5) ? -1 : 1;
  for (let along = leafSize * 0.3; along < length; along += leafSize * (layer.spacing ?? 0.42) * rand(0.8, 1.2)) {
    const [x, y] = point(along);
    // Leaves point up and outward from a trunk that runs downward.
    addLeaf(bush, layer, rng, plant, x, y, -Math.PI / 2 + side * rand(0.5, 1.3), leafSize * rand(0.75, 1.1));
    side = -side;
  }
  const twigLength = height0 * rand(0.35, 0.55);
  for (let along = rand(10, 30); along < length - 10; along += rand(38, 60) * layer.scale) {
    const [x, y] = point(along);
    const outward = (rng.chance(0.5) ? -1 : 1) * rand(0.35, 0.9);
    growBranch(bush, layer, rng, plant, x, y, -Math.PI / 2 + outward, twigLength * rand(0.7, 1.2), thickness * 0.7, 1);
  }
}

function addLeaf(bush, layer, rng, plant, x, y, angle, length) {
  const { rand, pick } = rng;
  // Once picked autumn leaves; still drawn so the seeded layout stays the same.
  rng.chance(layer.autumn);
  bush.leaves.push({
    layer: layer.id,
    plant,
    x,
    y,
    angle,
    length,
    // Width as a share of length, in steps, so leaves share sprites.
    shape: Math.round(rand(0.28, 0.4) * 25) / 25,
    color: pick(palettes()[layer.id]),
    veined: layer.id === "near",
  });
}

// How far the trunks run on below the closed header. The closed header is
// the top of the bush; opening the panel under it uncovers the trunks and
// lower leaves, and nothing above moves.
const trunkBelow = 320;

// Stems spread evenly across the width (each nudged within its slice by its
// own seed), rising from the closed header's bottom edge to the planned
// height, and leaning in toward the middle by up to about 20 degrees. Below
// that edge each one continues as a trunk down to `total`, with a few
// leaves of its own (from a separate seed, so the top is unchanged).
function makeBush(width, height, total = height) {
  const bush = { branches: [], leaves: [], plants: [] };
  const widthScale = Math.min(1.8, Math.max(0.5, width / 1000));
  layers.forEach((layer, layerIndex) => {
    const count = Math.max(4, Math.round(layer.stems * widthScale));
    // Plus one stem just past each end, so the corners are full too.
    for (let i = -1; i <= count; i++) {
      const rng = seeded(1000 * (layerIndex + 1) + (i + 1) * 7919);
      const share = i < 0 ? rng.rand(-0.03, 0) : i === count ? rng.rand(1, 1.03) : (i + rng.rand(0.25, 0.75)) / count;
      // Branches and leaves add about a quarter again above the stem.
      const reach = growthHeight(share) * (layer.id === "far" ? 1.05 : 1);
      const length = height * reach * rng.rand(0.68, 0.82);
      const lean = -(share - 0.5) * 0.7 + rng.rand(-0.12, 0.12);
      const base = [share * width, height + rng.rand(4, 14)];
      const plant = bush.plants.length;
      // How this plant answers the sound, so no two move alike: how far it
      // tilts, how fast it sways, and how quickly it follows the sound.
      bush.plants.push({
        layer: layer.id,
        base,
        reach: layer.sway * rng.rand(0.6, 1.3),
        rate: rng.rand(0.45, 0.9),
        follow: rng.rand(0.04, 0.1),
        phase: rng.rand(0, Math.PI * 2),
        strength: 0,
        // When it starts growing up out of the ground (LeafyWaves' `grown`).
        // Its own seed, so the bush's shape stays exactly as it was.
        growDelay: layerDelay[layer.id] + seeded(1000 * (layerIndex + 1) + (i + 1) * 7919 + 101).rand(0, 0.25),
      });
      const thickness = layer.scale * rng.rand(2.2, 3.2);
      growBranch(bush, layer, rng, plant, base[0], base[1], -Math.PI / 2 + lean, length, thickness, 0);
      if (total > height) growTrunk(bush, layer, plant, base, total, thickness, 1000 * (layerIndex + 1) + (i + 1) * 7919 + 17, height);
    }
  });
  bush.leaves.forEach((leaf) => {
    leaf.alpha = strengthAt(leaf.x / width, leaf.y / height);
  });
  bush.branches.forEach((branch) => {
    const [x, y] = branch.points[branch.points.length - 1];
    branch.alpha = strengthAt(x / width, y / height);
  });
  return bush;
}

function drawBranches(ctx, branches, layerId) {
  ctx.strokeStyle = stemColor(layerId);
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  branches.forEach((branch) => {
    ctx.globalAlpha = branch.alpha;
    ctx.lineWidth = branch.thickness;
    ctx.beginPath();
    branch.points.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
    ctx.stroke();
  });
  ctx.globalAlpha = 1;
}

// One maple leaf (lib/maple.js) drawn into a small square canvas at a
// reference length: stem at the left, tip pointing right. Veins only on the
// near layer. `leaf.shape` picks one of a few seeded shapes, so leaves share
// sprites. Leaves are drawn by stamping these, scaled to their own length.
const spriteLength = 40;
const spritePad = 2;
const sprites = new Map();

function getSprite(leaf, ratio) {
  const key = `${leaf.color}|${leaf.veined ? 1 : 0}|${leaf.shape}|${ratio}`;
  let sprite = sprites.get(key);
  if (!sprite) {
    const l = spriteLength;
    const scale = ratio * 1.5;
    sprite = document.createElement("canvas");
    sprite.width = sprite.height = Math.ceil((l + spritePad * 2) * scale);
    const ctx = sprite.getContext("2d");
    // The maple box turned a quarter: its stem end (bottom) at the left
    // middle, its top lobe to the right.
    const k = l * scale;
    ctx.setTransform(0, k, -k, 0, spritePad * scale + stemEnd[1] * k, (spritePad + l / 2) * scale - stemEnd[0] * k);
    drawMaple(ctx, seededMaple(Math.round(leaf.shape * 1000) + 7), { color: leaf.color, veins: leaf.veined, veinColor: "rgba(10, 30, 15, 0.45)" });
    sprite.size = { w: l };
    sprites.set(key, sprite);
  }
  return sprite;
}

// A leaf at its place, with (ox, oy) as the top left of the canvas it is
// drawn into (in CSS pixels).
function drawLeaf(ctx, leaf, ratio, ox = 0, oy = 0) {
  const sprite = getSprite(leaf, ratio);
  const k = leaf.length / spriteLength;
  const cos = Math.cos(leaf.angle) * ratio * k;
  const sin = Math.sin(leaf.angle) * ratio * k;
  ctx.setTransform(cos, sin, -sin, cos, (leaf.x - ox) * ratio, (leaf.y - oy) * ratio);
  ctx.globalAlpha = leaf.alpha;
  ctx.drawImage(sprite, -spritePad, -(sprite.size.w / 2 + spritePad), spriteLength + spritePad * 2, sprite.size.w + spritePad * 2);
  ctx.globalAlpha = 1;
}

// One moving plant drawn into its own image: its branches, then its leaves.
// `left` and `top` place the image back in the header (CSS pixels).
function renderPlant(bush, index, ratio) {
  const branches = bush.branches.filter((branch) => branch.plant === index);
  const leaves = bush.leaves.filter((leaf) => leaf.plant === index);
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
  const include = (x, y, margin) => {
    left = Math.min(left, x - margin);
    right = Math.max(right, x + margin);
    top = Math.min(top, y - margin);
    bottom = Math.max(bottom, y + margin);
  };
  branches.forEach((branch) => branch.points.forEach(([x, y]) => include(x, y, branch.thickness + 2)));
  leaves.forEach((leaf) => include(leaf.x, leaf.y, leaf.length + 4));
  const image = document.createElement("canvas");
  image.width = Math.max(1, Math.ceil((right - left) * ratio));
  image.height = Math.max(1, Math.ceil((bottom - top) * ratio));
  const ctx = image.getContext("2d");
  ctx.setTransform(ratio, 0, 0, ratio, -left * ratio, -top * ratio);
  drawBranches(ctx, branches, bush.plants[index].layer);
  leaves.forEach((leaf) => drawLeaf(ctx, leaf, ratio, left, top));
  return { image, left, top };
}

// Whether the plants sway with the sound. Off while we check whether the
// animation is what makes the page glitchy.
const animated = false;

// Growing: on the way in from the title screen the plants grow up out of
// the ground, each from its base, far layer first and the nearer ones just
// after, each a little late by its own amount; going back, they sink into
// the ground at the same pace, nearest first. `growDelay` and `growTime`
// are in seconds; the whole bush takes about 1.2 s either way.
const growTime = 0.7;
const layerDelay = { far: 0, mid: 0.14, near: 0.26 };
const easeOutBack = (t) => {
  const c = 1.4;
  return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2;
};

// Drawn on two canvases in one wrapper (`.leafy-waves`, faded as a whole):
// the back one holds the far and middle layers, the front one the near
// layer, and `children` (the lightning) sit between them, so the nearest
// trees stand in front of it and the rest behind.
// `leaves`: the look's tree colours; new ones rebuild the bush in them,
// before the page paints, so the trees change with everything else.
export default function LeafyWaves({ grown = true, leaves = activeLeaves, children = null }) {
  const holderRef = useRef(null);
  const backRef = useRef(null);
  const frontRef = useRef(null);
  // Set by the drawing effect: starts growing toward `grown`.
  const growToRef = useRef(null);
  const grownRef = useRef(grown);

  useEffect(() => {
    grownRef.current = grown;
    growToRef.current?.(grown);
  }, [grown]);

  useLayoutEffect(() => {
    activeLeaves = leaves;
    const holder = holderRef.current;
    const canvas = backRef.current;
    const front = frontRef.current;
    if (!holder || !canvas || !front) return undefined;
    const ctx = canvas.getContext("2d");
    const frontCtx = front.getContext("2d");
    const root = document.documentElement;
    // Motion is switched off for now (see `animated` above): the bush is
    // drawn once and only redrawn when the header changes size.
    const still = !animated || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    // The far layer holds still: drawn sharp into its own canvas, then
    // blurred once as a whole into the backdrop.
    const backdrop = document.createElement("canvas");
    const backdropCtx = backdrop.getContext("2d");
    const farCanvas = document.createElement("canvas");
    const farCtx = farCanvas.getContext("2d");
    let width = 0;
    // The closed header's height (the top of the bush) and the canvas's
    // full height, trunks included. The canvas keeps its size when the
    // header opens; the header just shows more of it.
    let height = 0;
    let total = 0;
    let ratio = 1;
    let bush = null;
    let moving = []; // { plant, image, left, top }, back to front
    let frame;
    let last = 0;
    let lastTick = performance.now();
    let visible = true;
    let resting = false;
    // Growth: a clock running from 0 (all in the ground) to `growEnd` (all
    // grown); each plant's height follows its own share of it.
    const reduced = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    const growEnd = layerDelay.near + 0.25 + growTime;
    let growClock = grownRef.current ? growEnd : 0;
    let growTarget = growClock;
    let growFrame = 0;
    let growLast = 0;
    const plantGrowth = (plant) => {
      if (growClock >= growEnd) return 1;
      const t = Math.min(1, Math.max(0, (growClock - plant.growDelay) / growTime));
      return t <= 0 ? 0 : easeOutBack(t);
    };
    // The far layer is one blurred image, so it rises as a whole.
    const farGrowth = () => Math.min(1, Math.max(0, growClock / growTime)) ** 0.7;

    const build = () => {
      const far = layers[0];
      farCanvas.width = backdrop.width = canvas.width;
      farCanvas.height = backdrop.height = canvas.height;
      farCtx.setTransform(ratio, 0, 0, ratio, 0, 0);
      drawBranches(farCtx, bush.branches.filter((branch) => branch.layer === far.id), far.id);
      bush.leaves.forEach((leaf) => leaf.layer === far.id && drawLeaf(farCtx, leaf, ratio));
      backdropCtx.filter = `blur(${far.blur * ratio}px)`;
      backdropCtx.drawImage(farCanvas, 0, 0);
      backdropCtx.filter = "none";
      moving = bush.plants.map((plant, index) => (plant.layer === far.id ? null : { plant, ...renderPlant(bush, index, ratio) })).filter(Boolean);
    };

    // Only a change of width redraws. The header growing taller (the panel
    // opening) changes nothing here: it uncovers more of the same canvas.
    const resize = () => {
      const header = holder.parentElement.getBoundingClientRect();
      const nextRatio = window.devicePixelRatio || 1;
      if (bush && header.width === width && nextRatio === ratio) return false;
      ratio = nextRatio;
      const grown = !bush || Math.abs(header.width - width) > width * 0.15;
      // The header's closed height, read when it is (or is nearly) closed:
      // an open panel adds well over 40 px.
      if (!bush || header.height < height + 40) height = header.height;
      width = header.width;
      // Trunks reach at least the bottom of the screen, so they show whole
      // while the bush sinks back into it.
      total = height + Math.max(trunkBelow, window.innerHeight - header.top - height + 20);
      holder.style.height = `${total}px`;
      [canvas, front].forEach((layer) => {
        layer.width = Math.round(width * ratio);
        layer.height = Math.round(total * ratio);
      });
      if (grown) bush = makeBush(width, height, total);
      build();
      return true;
    };

    // Each moving plant tilted about its base by its current sway.
    const draw = () => {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      frontCtx.setTransform(1, 0, 0, 1, 0, 0);
      frontCtx.clearRect(0, 0, front.width, front.height);
      // The far layer squeezes down onto the ground line (the header's
      // bottom edge) while it grows.
      const far = farGrowth();
      if (far > 0) {
        const ground = height * ratio;
        ctx.setTransform(1, 0, 0, far, 0, ground * (1 - far));
        ctx.drawImage(backdrop, 0, 0);
      }
      moving.forEach(({ plant, image, left, top }) => {
        const size = plantGrowth(plant);
        if (size <= 0.001) return;
        const angle = plant.reach * plant.strength * Math.sin(plant.phase);
        const cos = Math.cos(angle) * size;
        const sin = Math.sin(angle) * size;
        const [bx, by] = plant.base;
        const target = plant.layer === "near" ? frontCtx : ctx;
        target.setTransform(cos, sin, -sin, cos, bx * ratio, by * ratio);
        target.drawImage(image, (left - bx) * ratio, (top - by) * ratio);
      });
    };

    // While growing, the whole bush also rises from the bottom of the
    // screen to its place in the header, behind the page's panels: the
    // header stops clipping it and drops behind them (`is-rising`, App.css)
    // until it has settled, then everything is as before.
    const topbar = holder.closest(".topbar");
    let riseFrom = 0;
    const place = () => {
      const settled = growClock >= growEnd || growClock <= 0;
      topbar?.classList.toggle("is-rising", !settled);
      const p = growClock / growEnd;
      // The stems below the header's bottom edge show whole near the
      // ground and fade out as the bush settles (while the page fades in),
      // so nothing is cut off when the header clips them again; going back
      // they fade in the same way.
      const below = 1 - Math.min(1, p / 0.7);
      holder.style.setProperty("--below", (below * below * (3 - 2 * below)).toFixed(3));
      const offset = settled ? 0 : riseFrom * (1 - p) ** 3;
      holder.style.transform = offset ? `translateY(${offset.toFixed(1)}px)` : "";
    };

    const growTick = (now) => {
      // A frame's timestamp can be a little earlier than the moment growing
      // started, so never step backwards.
      const dt = Math.min(0.05, Math.max(0, (now - growLast) / 1000));
      growLast = now;
      growClock = growTarget > growClock ? Math.min(growTarget, growClock + dt) : Math.max(growTarget, growClock - dt);
      place();
      draw();
      growFrame = growClock === growTarget ? 0 : requestAnimationFrame(growTick);
    };
    growToRef.current = (value) => {
      growTarget = value ? growEnd : 0;
      if (reduced) {
        growClock = growTarget;
        draw();
        return;
      }
      if (growFrame || growClock === growTarget) return;
      // From just below the bottom of the screen.
      riseFrom = Math.max(0, window.innerHeight - holder.parentElement.getBoundingClientRect().top);
      holder.style.setProperty("--ground", `${height}px`);
      growLast = performance.now();
      growFrame = requestAnimationFrame(growTick);
    };

    const tick = (now) => {
      frame = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - lastTick) / 1000);
      lastTick = now;
      // Inline style reads are cheap; the scope writes these every frame.
      const level = Number(root.style.getPropertyValue("--level")) || 0;
      const pitch = Number(root.style.getPropertyValue("--pitch") || 0.5);
      const energy = Math.min(1, level * 4);
      let moved = false;
      moving.forEach(({ plant }) => {
        // Strength rises with the sound and eases back to 0 when it stops.
        plant.strength += (energy - plant.strength) * plant.follow * (energy > plant.strength ? 2 : 1);
        if (plant.strength < 0.002 && energy === 0) plant.strength = 0;
        if (plant.strength > 0) {
          moved = true;
          plant.phase += 2 * Math.PI * plant.rate * (0.7 + pitch * 0.8) * dt;
        }
      });
      // One last frame at rest, then nothing until sound returns.
      if (!moved) {
        if (resting || !visible) return;
        resting = true;
        draw();
        return;
      }
      resting = false;
      if (!visible || now - last < 33) return;
      last = now;
      draw();
    };

    // Rebuilding takes a moment, so a width change (the window being
    // dragged) waits until it settles; until then the canvas stretches.
    let resizeTimer = 0;
    const observer = new ResizeObserver(() => {
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(() => {
        if (resize()) draw();
      }, 150);
    });
    observer.observe(holder.parentElement);
    // Skip drawing while the header is scrolled out of view.
    const watcher = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
    });
    watcher.observe(holder);
    resize();
    draw();
    if (!still) frame = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(growFrame);
      growToRef.current = null;
      topbar?.classList.remove("is-rising");
      clearTimeout(resizeTimer);
      observer.disconnect();
      watcher.disconnect();
    };
    // Rebuilt in the new colours when the look changes.
  }, [leaves]);

  return (
    <div ref={holderRef} className="leafy-waves" aria-hidden="true">
      <canvas ref={backRef} />
      {children}
      <canvas ref={frontRef} />
    </div>
  );
}
