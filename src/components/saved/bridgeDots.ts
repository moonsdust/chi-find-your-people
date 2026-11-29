// Pittsburgh bridges drawn as dot grids, for the people cards on the "My people" map.
// Each bridge is a set of line segments in a 120 x 64 box. Every grid dot is sized by how close
// it is to the bridge: full size on it, then fading out around it. The river under the bridge
// ripples over time (`t`, in seconds) on the current card.

type Seg = [number, number, number, number];

export const BRIDGE_BOX = { w: 120, h: 64 };
const SPACING = 2.6;
/** Largest dot radius; dots smaller than MIN_R aren't drawn */
const MAX_R = 1.2;
const MIN_R = 0.3;
/** Distance that counts as "on" the bridge */
const ON = 1.35;
/** Rows below this y are the river */
const RIVER_Y = 54;

/** A curve y = f(x) from x0 to x1 as short segments */
function curve(x0: number, x1: number, f: (x: number) => number, steps = 24): Seg[] {
  const out: Seg[] = [];
  for (let i = 0; i < steps; i++) {
    const a = x0 + ((x1 - x0) * i) / steps;
    const b = x0 + ((x1 - x0) * (i + 1)) / steps;
    out.push([a, f(a), b, f(b)]);
  }
  return out;
}

/** Vertical lines every `step` from x0 to x1, from y = top(x) down to y = bottom(x) */
function verticals(x0: number, x1: number, step: number, top: (x: number) => number, bottom: (x: number) => number): Seg[] {
  const out: Seg[] = [];
  for (let x = x0; x <= x1 + 0.01; x += step) out.push([x, top(x), x, bottom(x)]);
  return out;
}

/** A pier: two vertical lines close together */
const pier = (x: number, y0: number, y1: number): Seg[] => [
  [x - 1.3, y0, x - 1.3, y1],
  [x + 1.3, y0, x + 1.3, y1],
];

/** Roberto Clemente Bridge (one of the Three Sisters): self-anchored suspension bridge */
function suspension(): Seg[] {
  const cable = (x: number) => 38 - 26 * ((x - 60) / 26) ** 2;
  const sideL = (x: number) => 12 + 30 * ((34 - x) / 30) ** 1.6;
  const sideR = (x: number) => 12 + 30 * ((x - 86) / 30) ** 1.6;
  return [
    [4, 44, 116, 44],
    [4, 47, 116, 47],
    ...pier(34, 10, 54),
    ...pier(86, 10, 54),
    ...curve(34, 86, cable),
    ...curve(4, 34, sideL, 12),
    ...curve(86, 116, sideR, 12),
    ...verticals(40, 80, 5, cable, () => 44),
    ...verticals(10, 29, 5, sideL, () => 44),
    ...verticals(91, 110, 5, sideR, () => 44),
  ];
}

/** West End Bridge: a single tied arch over the river */
function tiedArch(): Seg[] {
  const arch = (x: number) => 42 - 32 * (1 - ((x - 60) / 48) ** 2);
  const inner = (x: number) => arch(x) + 3.5;
  return [
    [2, 42, 118, 42],
    [2, 45, 118, 45],
    ...curve(12, 108, arch, 32),
    ...curve(15, 105, inner, 32),
    ...verticals(18, 102, 6, inner, () => 42),
    ...pier(12, 45, 54),
    ...pier(108, 45, 54),
  ];
}

/** Hot Metal Bridge: steel truss spans on stone piers */
function truss(): Seg[] {
  const segs: Seg[] = [
    [12, 24, 108, 24],
    [6, 40, 114, 40],
    [6, 40, 12, 24],
    [114, 40, 108, 24],
  ];
  for (let x = 12; x <= 108; x += 8) {
    segs.push([x, 24, x, 40]);
    if (x < 108) segs.push(x < 60 ? [x, 24, x + 8, 40] : [x + 8, 24, x, 40]);
  }
  segs.push(...pier(6, 40, 54), ...pier(44, 40, 54), ...pier(76, 40, 54), ...pier(114, 40, 54));
  return segs;
}

function distance(px: number, py: number, [x1, y1, x2, y2]: Seg) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const t = dx || dy ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy))) : 0;
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export const BRIDGES = [
  { name: "Roberto Clemente Bridge", build: suspension },
  { name: "West End Bridge", build: tiedArch },
  { name: "Hot Metal Bridge", build: truss },
];

/** Every grid point with its distance to the bridge, worked out once per bridge */
type Cell = { x: number; y: number; d: number };
const cache = new Map<number, Cell[]>();
function cells(k: number): Cell[] {
  let out = cache.get(k);
  if (out) return out;
  const segs = BRIDGES[k].build();
  out = [];
  for (let y = SPACING / 2; y < BRIDGE_BOX.h; y += SPACING) {
    for (let x = SPACING / 2; x < BRIDGE_BOX.w; x += SPACING) {
      out.push({ x, y, d: Math.min(...segs.map((s) => distance(x, y, s))) });
    }
  }
  cache.set(k, out);
  return out;
}

/** Bridge i (wraps around the list) at time t, as one SVG path of circles */
export function bridgePath(i: number, t = 0): string {
  let path = "";
  for (const { x, y, d } of cells(i % BRIDGES.length)) {
    // on the bridge: full size; around it: a soft fade
    let v = d < ON ? 1 : 0.45 * Math.exp(-(d - ON) / 2.2);
    // the river: rows of small dots that ripple
    if (y > RIVER_Y) v = Math.max(v, 0.32 + 0.2 * Math.sin(x * 0.22 - t * 2.2 + y * 0.6));
    const r = MAX_R * Math.min(1, v) ** 1.2;
    if (r < MIN_R) continue;
    path += `M${(x - r).toFixed(2)} ${y.toFixed(2)}a${r.toFixed(2)} ${r.toFixed(2)} 0 1 0 ${(r * 2).toFixed(2)} 0a${r.toFixed(2)} ${r.toFixed(2)} 0 1 0 ${(-r * 2).toFixed(2)} 0`;
  }
  return path;
}
