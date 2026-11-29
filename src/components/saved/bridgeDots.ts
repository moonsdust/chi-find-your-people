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

/**
 * A bridge's shape. `height` scales how tall it stands (about 0.75 to 1.25) and `spacing` is the
 * gap between hangers or truss panels (about 4 to 9). The people cards use the defaults; "My card"
 * picks random ones (see randomBridge).
 */
export interface BridgeDesign {
  /** 0 suspension, 1 tied arch, 2 truss */
  type: number;
  height: number;
  spacing: number;
}

/** Roberto Clemente Bridge (one of the Three Sisters): self-anchored suspension bridge */
function suspension(height = 1, spacing = 5): Seg[] {
  const top = 44 - 32 * height; // tower tops
  const sag = 26 * Math.min(1, height); // how far the main cable dips
  const cable = (x: number) => top + sag - sag * ((x - 60) / 26) ** 2;
  const sideL = (x: number) => top + (42 - top) * ((34 - x) / 30) ** 1.6;
  const sideR = (x: number) => top + (42 - top) * ((x - 86) / 30) ** 1.6;
  return [
    [4, 44, 116, 44],
    [4, 47, 116, 47],
    ...pier(34, top - 2, 54),
    ...pier(86, top - 2, 54),
    ...curve(34, 86, cable),
    ...curve(4, 34, sideL, 12),
    ...curve(86, 116, sideR, 12),
    ...verticals(34 + spacing + 1, 86 - spacing - 1, spacing, cable, () => 44),
    ...verticals(10, 34 - spacing, spacing, sideL, () => 44),
    ...verticals(86 + spacing, 110, spacing, sideR, () => 44),
  ];
}

/** West End Bridge: a single tied arch over the river */
function tiedArch(height = 1, spacing = 6): Seg[] {
  const rise = 32 * height;
  const arch = (x: number) => 42 - rise * (1 - ((x - 60) / 48) ** 2);
  const inner = (x: number) => arch(x) + 3.5;
  return [
    [2, 42, 118, 42],
    [2, 45, 118, 45],
    ...curve(12, 108, arch, 32),
    ...curve(15, 105, inner, 32),
    ...verticals(18, 102, spacing, inner, () => 42),
    ...pier(12, 45, 54),
    ...pier(108, 45, 54),
  ];
}

/** Hot Metal Bridge: steel truss spans on stone piers */
function truss(height = 1, spacing = 8): Seg[] {
  const top = 40 - 16 * height;
  const panels = Math.max(6, Math.round(96 / spacing));
  const step = 96 / panels;
  const segs: Seg[] = [
    [12, top, 108, top],
    [6, 40, 114, 40],
    [6, 40, 12, top],
    [114, 40, 108, top],
  ];
  for (let k = 0; k <= panels; k++) {
    const x = 12 + k * step;
    segs.push([x, top, x, 40]);
    if (k < panels) segs.push(x < 60 ? [x, top, x + step, 40] : [x + step, top, x, 40]);
  }
  segs.push(...pier(6, 40, 54), ...pier(44, 40, 54), ...pier(76, 40, 54), ...pier(114, 40, 54));
  return segs;
}

const BUILDERS = [suspension, tiedArch, truss];

function distance(px: number, py: number, [x1, y1, x2, y2]: Seg) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const t = dx || dy ? Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / (dx * dx + dy * dy))) : 0;
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

export const BRIDGES = [
  { name: "Roberto Clemente Bridge" },
  { name: "West End Bridge" },
  { name: "Hot Metal Bridge" },
];

/** A random bridge for "My card": any of the three kinds, a little taller or shorter, with
    hangers or panels closer together or further apart */
export function randomBridge(): BridgeDesign {
  return {
    type: Math.floor(Math.random() * BUILDERS.length),
    height: Math.round((0.75 + Math.random() * 0.5) * 100) / 100,
    spacing: Math.round((4 + Math.random() * 5) * 10) / 10,
  };
}

/** Every grid point with its distance to the bridge, worked out once per design */
type Cell = { x: number; y: number; d: number };
const cache = new Map<string, Cell[]>();
function cells(design: BridgeDesign): Cell[] {
  const key = `${design.type}:${design.height}:${design.spacing}`;
  let out = cache.get(key);
  if (out) return out;
  const build = BUILDERS[design.type % BUILDERS.length];
  const segs = build(design.height, design.spacing);
  out = [];
  for (let y = SPACING / 2; y < BRIDGE_BOX.h; y += SPACING) {
    for (let x = SPACING / 2; x < BRIDGE_BOX.w; x += SPACING) {
      out.push({ x, y, d: Math.min(...segs.map((sg) => distance(x, y, sg))) });
    }
  }
  cache.set(key, out);
  return out;
}

/** A bridge design at time t, as one SVG path of circles */
export function bridgePathFor(design: BridgeDesign, t = 0): string {
  let path = "";
  for (const { x, y, d } of cells(design)) {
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

/** The people cards' bridge i (wraps around the list), in its usual shape */
export const bridgePath = (i: number, t = 0) =>
  bridgePathFor({ type: i % BRIDGES.length, height: 1, spacing: [5, 6, 8][i % BRIDGES.length] }, t);
