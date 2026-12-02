// Three.js scene for the flower map
import * as THREE from "three";
import { cssHex } from "../../utils/cssVars";

export interface FlowerData {
  name: string;
  // People on this topic. Topics that share people are placed side by side.
  tips: { label: string; id?: string | number }[];
  size: number;
}

export interface SceneCallbacks {
  onFocusChange(index: number): void;
  onHoverChange(index: number): void;
}

export interface FlowerScene {
  openFlower(index: number): void;
  showAll(): void;
  invalidate(): void;
  // Name tags, one per flower (null for none). Each sits a little below its flower's centre.
  // Tags hide while a flower is open and fade while another flower is hovered.
  // When two overlap, the bigger flower keeps its tag.
  setFlowerLabels(els: Array<HTMLElement | null>): void;
  // Stop drawing while something opaque covers the map, e.g. List view
  setHidden(hidden: boolean): void;
  // Pixels covered at the top and bottom by overlays such as the help card and buttons.
  // The overview is fitted and centred in the clear band between them.
  setFrameInsets(top: number, bottom: number): void;
  resize(): void;
  dispose(): void;
}

type Vec3 = [number, number, number];
type XZ = { x: number; z: number };

interface FlowerMesh extends FlowerData {
  radius: number;
  center: THREE.Vector3;
  // Random turn so the lobes don't line up
  rotation: number;
  petalMaterial: THREE.LineBasicMaterial;
  cupMaterial: THREE.MeshBasicMaterial;
  cupGeometry: THREE.BufferGeometry;
  pistilMaterial: THREE.MeshBasicMaterial;
  pocketMaterial: THREE.PointsMaterial;
  bridgeMaterial: THREE.LineBasicMaterial;
  fade: { opacity: number };
  petalGeometry: THREE.BufferGeometry;
  pistilGeometry: THREE.BufferGeometry;
  baseOpacity: number;
  hitSphere: THREE.Sphere;
}

// Raw color. The renderer uses linear output so colors match the original look.
const hex = (h: number) =>
  new THREE.Color().setHex(h, THREE.LinearSRGBColorSpace);

// Scene colours, read from the `--scene-*` variables on `.flower-map` in App.css
interface Palette {
  ink: number;
  blueDeep: number;
  blueMid: number;
  blueSoft: number;
  blueLight: number;
  bluePale: number;
  blueMist: number;
  blueWhite: number;
  white: number;
  bridge: number;
}
function readPalette(el: Element): Palette {
  return {
    ink: cssHex("--scene-ink", el, 0x294270),
    blueDeep: cssHex("--scene-blue-deep", el, 0x3d5c96),
    blueMid: cssHex("--scene-blue-mid", el, 0x3f5f98),
    blueSoft: cssHex("--scene-blue-soft", el, 0x5f7fb0),
    blueLight: cssHex("--scene-blue-light", el, 0x8fa8d4),
    bluePale: cssHex("--scene-blue-pale", el, 0xaec4e8),
    blueMist: cssHex("--scene-blue-mist", el, 0xdbe6f7),
    blueWhite: cssHex("--scene-blue-white", el, 0xf4f8ff),
    white: cssHex("--scene-white", el, 0xfbfbfb),
    bridge: cssHex("--scene-bridge", el, 0xe39b00),
  };
}

// Flower size from session count: a gentle curve with a minimum, so the biggest flower is
// about 6x the smallest
const SIZE = { min: 2.2, scale: 0.9, power: 0.4 };
const PETAL = {
  strandsBase: 140,
  strandsPerRadius: 14,
  lineOpacity: 0.6,
  cupOpacity: 0.5,
};
// Share of the smaller screen side that the overview fills. The rest leaves room for the
// title, buttons and search bar.
const FRAME_FILL = 0.8;
// Cup depth grows with the flower, up to a cap. It shapes the petal shading.
const CUP_HEIGHT = { ratio: 0.55, max: 5.5 };
const cupHeightFor = (radius: number) =>
  Math.min(radius * CUP_HEIGHT.ratio, CUP_HEIGHT.max);
// Hue and lightness shift per flower so neighbours are easy to tell apart. The centre stays
// dark. 0 turns this off.
const TRACK_TINT = { hue: 0.07, lightness: 0.06 };
// Shade of flower `fi`. A golden ratio step per flower spreads the shades evenly. Hue is in
// turns and lightness is 0 to 1, both added to the base blue. List view uses this too.
export const flowerTint = (fi: number) => {
  const t = ((fi * 0.618034) % 1) - 0.5;
  return { hue: t * TRACK_TINT.hue, lightness: t * TRACK_TINT.lightness };
};
// Centre: a small pale disc ringed by ten small pockets, as on a mountain laurel
const CENTRE = {
  discRatio: 0.11,
  pocketRing: 0.42,
  pocketSize: 0.3,
  pocketSizePerRadius: 0.06,
};

const HUB_RADIUS = 0.6; // centre disc radius; hub bridges start on its edge
const MIN_FLOWER_GAP = 2.2;

const RIVERS: Record<"ohio" | "allegheny" | "mon", Array<[number, number]>> = {
  ohio: [
    [345, 330],
    [325, 310],
    [300, 285],
    [262, 280],
    [238, 255],
    [210, 215],
    [205, 180],
    [185, 140],
    [150, 145],
    [125, 170],
    [100, 190],
    [70, 180],
    [50, 160],
    [0, 180],
    [-60, 200],
  ],
  allegheny: [
    [345, 330],
    [370, 305],
    [400, 298],
    [438, 295],
    [445, 262],
    [490, 255],
    [492, 232],
    [535, 200],
    [530, 150],
    [560, 130],
    [600, 120],
    [625, 95],
    [635, 50],
    [630, 15],
    [655, -40],
  ],
  mon: [
    [345, 330],
    [405, 350],
    [440, 380],
    [455, 392],
    [415, 420],
    [410, 455],
    [365, 485],
    [380, 520],
    [430, 535],
    [430, 560],
    [410, 570],
    [440, 640],
  ],
};

const RIVER_MAP_SCALE = 0.11,
  RIVER_CURVE_STEPS = 10;
// Rivers are drawn only within this distance of the hub on each axis (see addRivers)
const RIVER_VISIBLE = 50; // the furthest river end is about 44 out, plus room for its glow
const riverToWorld = (x: number, y: number): [number, number] => [
  (x - 345) * RIVER_MAP_SCALE,
  (y - 330) * RIVER_MAP_SCALE,
];
function smoothRiver(p: Array<[number, number]>): Array<[number, number]> {
  const o = [riverToWorld(...p[0])];
  let cur = p[0];
  for (let i = 1; i < p.length - 1; i++) {
    const e: [number, number] = [
      (p[i][0] + p[i + 1][0]) / 2,
      (p[i][1] + p[i + 1][1]) / 2,
    ];
    for (let s = 1; s <= RIVER_CURVE_STEPS; s++) {
      const t = s / RIVER_CURVE_STEPS,
        u = 1 - t;
      o.push(
        riverToWorld(
          u * u * cur[0] + 2 * u * t * p[i][0] + t * t * e[0],
          u * u * cur[1] + 2 * u * t * p[i][1] + t * t * e[1],
        ),
      );
    }
    cur = e;
  }
  const l = p[p.length - 1];
  for (let s = 1; s <= 8; s++) {
    const t = s / 8;
    o.push(
      riverToWorld(cur[0] + (l[0] - cur[0]) * t, cur[1] + (l[1] - cur[1]) * t),
    );
  }
  return o;
}
const RIVER_LINES = Object.values(RIVERS).map(smoothRiver);

function distanceToSegment(p: XZ, q: XZ, o: XZ): number {
  const dx = q.x - p.x,
    dz = q.z - p.z,
    l2 = dx * dx + dz * dz;
  const t = l2
    ? Math.max(0, Math.min(1, ((o.x - p.x) * dx + (o.z - p.z) * dz) / l2))
    : 0;
  return Math.hypot(p.x + dx * t - o.x, p.z + dz * t - o.z);
}

function segmentsCross(a: XZ, b: XZ, c: XZ, d: XZ): boolean {
  const side = (p: XZ, q: XZ, r: XZ) =>
    (q.x - p.x) * (r.z - p.z) - (q.z - p.z) * (r.x - p.x);
  const d1 = side(c, d, a),
    d2 = side(c, d, b),
    d3 = side(a, b, c),
    d4 = side(a, b, d);
  return (
    ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) &&
    ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0))
  );
}

// Close fit for the smallest circle that holds every disc (Badoiu and Clarkson: step toward
// the furthest edge in shrinking steps)
function enclosingCircle(discs: Array<XZ & { r: number }>): XZ & { r: number } {
  const c = { x: 0, z: 0 };
  for (const d of discs) {
    c.x += d.x / discs.length;
    c.z += d.z / discs.length;
  }
  const edge = (d: XZ & { r: number }) =>
    Math.hypot(d.x - c.x, d.z - c.z) + d.r;
  for (let k = 1; k <= 400; k++) {
    const far = discs.reduce((a, b) => (edge(b) > edge(a) ? b : a));
    const dist = Math.hypot(far.x - c.x, far.z - c.z) || 1;
    const tx = far.x + ((far.x - c.x) / dist) * far.r,
      tz = far.z + ((far.z - c.z) / dist) * far.r;
    c.x += (tx - c.x) / (k + 1);
    c.z += (tz - c.z) / (k + 1);
  }
  return { ...c, r: Math.max(...discs.map(edge)) };
}

// Position of each flower, and the parent its bridge joins: the hub (-1) or another flower
interface FlowerLayout {
  positions: THREE.Vector3[];
  parents: number[];
  rotations?: number[];
}

// Gaps in world units: between flowers, between a flower and the river glow, and between a
// bridge and any flower it passes
const LAYOUT_GAP = {
  flower: MIN_FLOWER_GAP,
  river: 2.4,
  bridge: 0.6,
  hub: 2.8,
};

// Finished layouts, keyed by flower sizes and shared people, so switching back to a map is instant
const layoutCache = new Map<string, FlowerLayout>();
function cachedLayout(radii: number[], shared: number[][]): FlowerLayout {
  const key = `${radii.join(",")}|${shared.map((row) => row.join(",")).join(";")}`;
  let layout = layoutCache.get(key);
  if (!layout) {
    layout = {
      ...layoutFlowers(radii, shared),
      rotations: radii.map(() => Math.random() * 6.28),
    };
    if (layoutCache.size >= 8)
      layoutCache.delete(layoutCache.keys().next().value as string);
    layoutCache.set(key, layout);
  }
  return {
    positions: layout.positions.map((v) => v.clone()),
    parents: [...layout.parents],
    rotations: [...(layout.rotations ?? [])],
  };
}

// Seeded layout. Bridges join topics that share people.
// 1. The biggest flower goes next to the hub.
// 2. One at a time, the flower sharing the most people with a placed flower goes as close to
//    that partner as fits, and bridges to it. Flowers keep clear of each other and the river.
//    Bridges can't pass over a flower or cross another bridge. Of the free spots, the one
//    nearest the hub wins, so the map stays round.
// 3. Everything is pulled in toward the hub under the same rules.
// A flower that shares nobody with the placed ones links to the nearest flower it can reach.
function layoutFlowers(radii: number[], shared: number[][]): FlowerLayout {
  let seed = 7;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const n = radii.length;
  const reach = radii.map((r) => r * 1.1); // lobes reach 10% past the radius
  // Extra room per flower so the gaps vary: about a third sit close, the rest spread out, a few far
  const space = radii.map(() => {
    const u = random();
    return u < 0.35 ? 0 : (u - 0.35) * (u - 0.35) * 9;
  });
  const riverSegments: Array<[XZ, XZ]> = [];
  for (const line of RIVER_LINES)
    for (let i = 0; i < line.length - 1; i++)
      riverSegments.push([
        { x: line[i][0], z: line[i][1] },
        { x: line[i + 1][0], z: line[i + 1][1] },
      ]);
  const riverDistance = (p: XZ, r: number) => {
    if (Math.hypot(p.x, p.z) - r > RIVER_VISIBLE) return Infinity;
    let best = Infinity;
    for (const [a, b] of riverSegments)
      best = Math.min(best, distanceToSegment(a, b, p));
    return best;
  };

  const pos: Array<XZ | null> = radii.map(() => null);
  const parents = radii.map(() => -2); // -2: not placed yet, -1: the hub
  const rimToward = (i: number, p: XZ, t: XZ): XZ => {
    const d = Math.hypot(t.x - p.x, t.z - p.z) || 1;
    return {
      x: p.x + ((t.x - p.x) / d) * reach[i],
      z: p.z + ((t.z - p.z) / d) * reach[i],
    };
  };
  // Bridge of flower c (at p, or at its current spot) as a ground segment from its parent's rim
  // or the hub to its own rim
  const spanOf = (
    c: number,
    p: XZ = pos[c] as XZ,
    parent = parents[c],
  ): [XZ, XZ] => {
    if (parent === -1) {
      const d = Math.hypot(p.x, p.z) || 1;
      return [
        { x: (p.x / d) * HUB_RADIUS, z: (p.z / d) * HUB_RADIUS },
        rimToward(c, p, { x: 0, z: 0 }),
      ];
    }
    const q = pos[parent] as XZ;
    return [rimToward(parent, q, p), rimToward(c, p, q)];
  };
  const bodyFits = (i: number, p: XZ) =>
    Math.hypot(p.x, p.z) >= reach[i] + LAYOUT_GAP.hub &&
    pos.every(
      (o, m) =>
        !o ||
        m === i ||
        Math.hypot(p.x - o.x, p.z - o.z) >=
          reach[i] + reach[m] + LAYOUT_GAP.flower + space[i] + space[m],
    ) &&
    riverDistance(p, reach[i]) >= reach[i] + LAYOUT_GAP.river; // cheap checks first; this one walks every river segment
  // Whether bridge c (as segment s) misses every flower except its two ends and crosses no placed bridge
  const spanClear = (c: number, s: [XZ, XZ], parent: number, at: XZ) =>
    pos.every((o, m) => {
      if (m === c || m === parent) return true;
      const q = m === c ? at : o;
      return (
        !q || distanceToSegment(s[0], s[1], q) >= reach[m] + LAYOUT_GAP.bridge
      );
    }) &&
    parents.every(
      (pa, m) =>
        pa === -2 || m === c || !segmentsCross(s[0], s[1], ...spanOf(m)),
    );
  const canPlace = (i: number, p: XZ, parent: number) => {
    if (!bodyFits(i, p)) return false;
    for (let m = 0; m < n; m++) {
      if (parents[m] === -2 || m === parent) continue;
      const [a, b] = spanOf(m);
      if (distanceToSegment(a, b, p) < reach[i] + LAYOUT_GAP.bridge)
        return false;
    }
    return spanClear(i, spanOf(i, p, parent), parent, p);
  };
  const place = (i: number, p: XZ, parent: number) => {
    pos[i] = p;
    parents[i] = parent;
  };

  // Centre of weight of the placed flowers (by area), relative to the hub
  const massCentre = (): XZ => {
    let x = 0,
      z = 0,
      w = 0;
    pos.forEach((p, m) => {
      if (!p) return;
      const a = reach[m] * reach[m];
      x += p.x * a;
      z += p.z * a;
      w += a;
    });
    return w ? { x: x / w, z: z / w } : { x: 0, z: 0 };
  };
  // Lower is better: near the hub, and on the side the map leans away from
  const LEAN_PULL = 1.5;
  const spotScore = (p: XZ, lean: XZ) =>
    Math.hypot(p.x, p.z) +
    (LEAN_PULL * (p.x * lean.x + p.z * lean.z)) /
      (Math.hypot(lean.x, lean.z) || 1);

  const root = radii.reduce((best, r, i) => (r > radii[best] ? i : best), 0);
  if (n) {
    for (let r = reach[root] + LAYOUT_GAP.hub; !pos[root]; r += 0.5) {
      for (let k = 0; k < 60 && !pos[root]; k++) {
        const a = random() * Math.PI * 2,
          p = { x: Math.cos(a) * r, z: Math.sin(a) * r };
        if (canPlace(root, p, -1)) place(root, p, -1);
      }
    }
  }
  for (let placed = 1; placed < n; placed++) {
    let i = -1,
      best = -1;
    for (let c = 0; c < n; c++) {
      if (parents[c] !== -2) continue;
      let s = 0;
      for (let m = 0; m < n; m++)
        if (parents[m] !== -2) s = Math.max(s, shared[c][m]);
      if (s > best || (s === best && radii[c] > radii[i])) [i, best] = [c, s];
    }
    // Partners to try: flowers sharing people with it, most first, then the other placed flowers
    const partners = [...Array(n).keys()]
      .filter((m) => parents[m] !== -2)
      .sort((a, b) => shared[i][b] - shared[i][a]);
    for (const j of partners) {
      if (pos[i]) break;
      if (shared[i][j] === 0 && best > 0) continue; // strangers only when nobody shares people with it
      // Closest ring around the partner with room. On that ring, the spot that best balances the
      // map (see spotScore), so it grows evenly and the rivers stay in the middle.
      const q = pos[j] as XZ,
        start = reach[i] + reach[j] + LAYOUT_GAP.flower + space[i] + space[j],
        lean = massCentre();
      for (let r = start; r < start + 12 && !pos[i]; r += 0.5) {
        let best: XZ | null = null;
        for (let k = 0; k < 48; k++) {
          const a = (k / 48) * Math.PI * 2 + random() * 0.1,
            p = { x: q.x + Math.cos(a) * r, z: q.z + Math.sin(a) * r };
          if (
            (!best || spotScore(p, lean) < spotScore(best, lean)) &&
            canPlace(i, p, j)
          )
            best = p;
        }
        if (best) place(i, best, j);
      }
    }
    // No room next to a partner: try anywhere, linked to the best placed flower in reach
    for (let r = reach[i] + LAYOUT_GAP.hub; !pos[i]; r += 1) {
      for (let k = 0; k < 40 && !pos[i]; k++) {
        const a = random() * Math.PI * 2,
          p = { x: Math.cos(a) * r, z: Math.sin(a) * r };
        if (!bodyFits(i, p)) continue;
        const options = [...partners, -1]
          .sort(
            (x, y) => (x < 0 ? -1 : shared[i][x]) - (y < 0 ? -1 : shared[i][y]),
          )
          .reverse();
        for (const j of options)
          if (!pos[i] && canPlace(i, p, j)) place(i, p, j);
        // Last resort, far out: link to the hub even if the bridge crosses another
        if (!pos[i] && r > 400) place(i, p, -1);
      }
    }
  }

  // 3. Tighten: pull each flower toward the hub and nudge it sideways, keeping every rule
  const allClear = () => {
    for (let c = 0; c < n; c++)
      if (!spanClear(c, spanOf(c), parents[c], pos[c] as XZ)) return false;
    return true;
  };
  for (let pass = 0; pass < 60; pass++) {
    // Aim a little past the hub on the light side, so the map's weight settles on the rivers
    const lean = massCentre(),
      toward = { x: -lean.x, z: -lean.z };
    for (let i = 0; i < n; i++) {
      const o = pos[i] as XZ;
      const a = random() * Math.PI * 2,
        s = 0.06 * random(),
        wobble = 0.6 * random();
      const p = {
        x: o.x + (toward.x - o.x) * s + Math.cos(a) * wobble,
        z: o.z + (toward.z - o.z) * s + Math.sin(a) * wobble,
      };
      pos[i] = null;
      const ok = bodyFits(i, p);
      pos[i] = ok ? p : o;
      if (ok && !allClear()) pos[i] = o;
    }
  }
  // 4. Round out: keep pulling in the furthest flower so no side sticks out and the flowers fill
  // a circle around the river confluence
  const outerEdge = (m: number, p: XZ = pos[m] as XZ) =>
    Math.hypot(p.x, p.z) + reach[m];
  for (let t = 0; t < 600 && n > 1; t++) {
    let i = 0;
    for (let m = 1; m < n; m++) if (outerEdge(m) > outerEdge(i)) i = m;
    const o = pos[i] as XZ,
      d = Math.hypot(o.x, o.z) || 1,
      limit = outerEdge(i);
    let moved = false;
    for (let k = 0; k < 24 && !moved; k++) {
      const step = 0.2 + random() * 0.8,
        side = (random() - 0.5) * 3;
      const p = {
        x: o.x - (o.x / d) * step - (o.z / d) * side,
        z: o.z - (o.z / d) * step + (o.x / d) * side,
      };
      if (outerEdge(i, p) >= limit - 0.05) continue;
      pos[i] = null;
      const ok = bodyFits(i, p);
      pos[i] = ok ? p : o;
      if (ok && !allClear()) pos[i] = o;
      else moved = ok;
    }
    if (!moved) break; // the furthest flower can't move in, so the circle can't shrink
  }
  return {
    positions: pos.map((p) => new THREE.Vector3((p as XZ).x, 0, (p as XZ).z)),
    parents,
  };
}

function bridgeGeometry(a: THREE.Vector3, b: THREE.Vector3): THREE.BufferGeometry {
  return new THREE.BufferGeometry().setFromPoints([a, b]);
}

// Bridges land on the lobed outer rim so they meet the petals
function bridgeAnchor(
  center: THREE.Vector3,
  radius: number,
  rotation: number,
  toward: THREE.Vector3,
): THREE.Vector3 {
  const dir = toward.clone().sub(center);
  dir.y = 0;
  dir.normalize();
  const u = Math.atan2(dir.z, dir.x) - rotation,
    lobe = Math.cos(5 * u),
    r = radius * (1 + 0.1 * lobe) * 1.02,
    point = center.clone();
  point.x += dir.x * r;
  point.z += dir.z * r;
  return point;
}

// Share of each river drawn at full strength. The rest fades out toward its end.
const RIVER_FADE = 0.55;

// Rivers come from a distance map (distance to the nearest river line for each ground point),
// so the three merge into one shape and stay sharp at any zoom. A shader paints the glow and
// core and fades each river along its last stretch (RIVER_FADE).
const RIVER_TEX_SIZE = 1024,
  RIVER_MAX_DIST = 6; // the map covers RIVER_VISIBLE world units each way, at RIVER_TEX_SIZE squared
// Rivers never change, so the distance map is built once (about 80ms) and shared by every scene
let riverBytes: Uint8Array | null = null;
function riverDistanceBytes(): Uint8Array {
  if (riverBytes) return riverBytes;
  const TEX_SIZE = RIVER_TEX_SIZE,
    HALF_SIZE = RIVER_VISIBLE,
    MAX_DIST = RIVER_MAX_DIST;
  const distanceField = new Float32Array(TEX_SIZE * TEX_SIZE).fill(MAX_DIST),
    cellSize = (2 * HALF_SIZE) / TEX_SIZE;
  // How far along its river the nearest point is: 0 at the confluence, 1 at the end, so ends fade
  const alongField = new Float32Array(TEX_SIZE * TEX_SIZE).fill(1);
  const addSegment = (
    ax: number,
    az: number,
    bx: number,
    bz: number,
    alongA: number,
    alongB: number,
  ) => {
    const x0 = Math.max(
        0,
        Math.floor((Math.min(ax, bx) - MAX_DIST + HALF_SIZE) / cellSize),
      ),
      x1 = Math.min(
        TEX_SIZE - 1,
        Math.ceil((Math.max(ax, bx) + MAX_DIST + HALF_SIZE) / cellSize),
      );
    const z0 = Math.max(
        0,
        Math.floor((Math.min(az, bz) - MAX_DIST + HALF_SIZE) / cellSize),
      ),
      z1 = Math.min(
        TEX_SIZE - 1,
        Math.ceil((Math.max(az, bz) + MAX_DIST + HALF_SIZE) / cellSize),
      );
    const dx = bx - ax,
      dz = bz - az,
      l2 = dx * dx + dz * dz || 1;
    for (let j = z0; j <= z1; j++) {
      const pz = -HALF_SIZE + (j + 0.5) * cellSize;
      for (let i = x0; i <= x1; i++) {
        const px = -HALF_SIZE + (i + 0.5) * cellSize;
        let t = ((px - ax) * dx + (pz - az) * dz) / l2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = px - ax - dx * t,
          ez = pz - az - dz * t,
          d = Math.sqrt(ex * ex + ez * ez),
          o = j * TEX_SIZE + i;
        if (d < distanceField[o]) {
          distanceField[o] = d;
          alongField[o] = alongA + (alongB - alongA) * t;
        }
      }
    }
  };
  RIVER_LINES.forEach((pts) => {
    const lengths = [0];
    for (let i = 1; i < pts.length; i++)
      lengths.push(
        lengths[i - 1] +
          Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]),
      );
    const total = lengths[lengths.length - 1] || 1;
    for (let i = 0; i < pts.length - 1; i++)
      addSegment(
        pts[i][0],
        pts[i][1],
        pts[i + 1][0],
        pts[i + 1][1],
        lengths[i] / total,
        lengths[i + 1] / total,
      );
  });
  const bytes = new Uint8Array(TEX_SIZE * TEX_SIZE * 2);
  for (let i = 0; i < TEX_SIZE * TEX_SIZE; i++) {
    bytes[i * 2] = Math.round((distanceField[i] / MAX_DIST) * 255);
    bytes[i * 2 + 1] = Math.round(alongField[i] * 255);
  }
  return (riverBytes = bytes);
}

function addRivers(scene: THREE.Scene, palette: Palette) {
  const RIVER_Y = -1.5,
    TEX_SIZE = RIVER_TEX_SIZE,
    HALF_SIZE = RIVER_VISIBLE,
    MAX_DIST = RIVER_MAX_DIST;
  const bytes = riverDistanceBytes();

  const distanceTexture = new THREE.DataTexture(
    bytes,
    TEX_SIZE,
    TEX_SIZE,
    THREE.RGFormat,
    THREE.UnsignedByteType,
  );
  distanceTexture.minFilter = THREE.LinearFilter;
  distanceTexture.magFilter = THREE.LinearFilter;
  distanceTexture.generateMipmaps = false;
  distanceTexture.wrapS = THREE.ClampToEdgeWrapping;
  distanceTexture.wrapT = THREE.ClampToEdgeWrapping;
  distanceTexture.unpackAlignment = 1;
  distanceTexture.needsUpdate = true;

  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    // Transparent and DoubleSide in one pass, so three.js doesn't recompile the shader every frame
    forceSinglePass: true,
    uniforms: {
      uDistance: { value: distanceTexture },
      uGlow: { value: hex(palette.blueSoft) },
      uCore: { value: hex(palette.ink) },
    },
    vertexShader:
      "varying vec2 vPos;void main(){vPos=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader: `uniform sampler2D uDistance;uniform vec3 uGlow,uCore;varying vec2 vPos;
      vec4 over(vec4 acc,vec3 c,float a){return vec4(c*a,a)+acc*(1.-a);}
      void main(){vec2 m=texture2D(uDistance,(vPos+${HALF_SIZE}.)/${2 * HALF_SIZE}.).rg;float d=m.r*${MAX_DIST}.,fe=max(fwidth(d),.03);
        #define COV(h) (1.-smoothstep((h)-fe,(h),d))
        vec4 acc=vec4(0.);
        acc=over(acc,uGlow,.07*COV(5.28));acc=over(acc,uGlow,.09*COV(4.18));acc=over(acc,uGlow,.13*COV(3.19));acc=over(acc,uGlow,.18*COV(2.2));acc=over(acc,uCore,.75*COV(1.1));
        float f=1.-smoothstep(${RIVER_FADE.toFixed(2)},1.,m.g);
        float al=acc.a*f;if(al<.002)discard;gl_FragColor=vec4(acc.rgb/max(acc.a,1e-4),al);}`,
  });
  const plane = new THREE.PlaneGeometry(2 * HALF_SIZE, 2 * HALF_SIZE);
  plane.rotateX(-Math.PI / 2);
  const riverMesh = new THREE.Mesh(plane, material);
  riverMesh.renderOrder = -3;
  riverMesh.position.y = RIVER_Y;
  scene.add(riverMesh);

  return {
    dispose() {
      distanceTexture.dispose();
    },
  };
}

// One renderer for every scene, since a new WebGL context on each map switch is slow.
// Its canvas stays in the page, so the old frame shows until the new scene draws.
let sharedRenderer: THREE.WebGLRenderer | null = null;
// Built flower geometry, reused across scenes (see `reuse` in createFlowerScene). Holds a few maps.
const geometryCache = new Map<string, unknown>();
const GEOMETRY_CACHE_MAX = 600;

export function createFlowerScene(
  host: HTMLElement,
  flowerData: FlowerData[],
  callbacks: SceneCallbacks,
): FlowerScene {
  const palette = readPalette(host);
  const viewWidth = () => Math.max(1, host.clientWidth);
  const viewHeight = () => Math.max(1, host.clientHeight);
  const isTouch = window.matchMedia("(pointer:coarse)").matches;
  // Reduced motion: the camera jumps instead of flying (fades still play). Updates if the setting changes.
  const reducedMotionQuery = window.matchMedia(
    "(prefers-reduced-motion:reduce)",
  );
  let reducedMotion = reducedMotionQuery.matches;

  const renderer = (sharedRenderer ??= new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
  }));
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // keep the original colors (no sRGB conversion)
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, isTouch ? 1.5 : 2));
  renderer.setSize(viewWidth(), viewHeight(), false);
  const canvas = renderer.domElement;
  canvas.setAttribute("role", "img");
  canvas.setAttribute(
    "aria-label",
    "Map of research topics drawn as flowers: bigger flowers have more people presenting on that topic. The same topics are available as a list with the List view button, or through the search box.",
  );
  host.appendChild(canvas);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(
    45,
    viewWidth() / viewHeight(),
    0.1,
    500,
  );
  const flowers: FlowerMesh[] = [];
  const randomBetween = (a: number, b: number) => a + Math.random() * (b - a);

  const dotTex = (() => {
    const c = document.createElement("canvas");
    c.width = c.height = 64;
    const g = c.getContext("2d")!;
    g.fillStyle = "#fff";
    g.beginPath();
    g.arc(32, 32, 30, 0, 7);
    g.fill();
    return new THREE.CanvasTexture(c);
  })();

  const flowerRadius = (sessions: number) =>
    SIZE.min + SIZE.scale * Math.pow(Math.max(0, sessions), SIZE.power);
  const radii = flowerData.map((d) => flowerRadius(d.size));
  // People shared by each pair of flowers. Bridges join the pairs that share the most.
  // Counted per person, which is much faster than comparing every pair of sets.
  const shared = flowerData.map(() =>
    new Array<number>(flowerData.length).fill(0),
  );
  const flowersOf = new Map<string | number, number[]>();
  flowerData.forEach((d, i) =>
    d.tips.forEach((t, j) => {
      const id = t.id ?? `${d.name}:${j}`,
        list = flowersOf.get(id);
      if (!list) flowersOf.set(id, [i]);
      else if (list[list.length - 1] !== i) list.push(i);
    }),
  );
  for (const list of flowersOf.values())
    for (let a = 0; a < list.length; a++)
      for (let b = a + 1; b < list.length; b++) {
        shared[list[a]][list[b]]++;
        shared[list[b]][list[a]]++;
      }
  // Turns are chosen up front and kept with the layout, since bridges land on the parent's rim too
  const { positions, parents, rotations = [] } = cachedLayout(radii, shared);
  const paletteKey = JSON.stringify(palette);
  // Heavy flower geometry (strands, filaments, cup) is kept between scenes, keyed by its inputs,
  // so switching back to a map reuses it
  const reuse = <T>(
    kind: string,
    fi: number,
    tipCount: number,
    build: () => T,
  ): T => {
    const v = positions[fi];
    const key = `${kind}|${fi}|${radii[fi]}|${v.x}|${v.z}|${rotations[fi]}|${tipCount}|${paletteKey}`;
    let hit = geometryCache.get(key) as T | undefined;
    if (hit === undefined) {
      hit = build();
      if (geometryCache.size >= GEOMETRY_CACHE_MAX)
        geometryCache.delete(geometryCache.keys().next().value as string);
      geometryCache.set(key, hit);
    }
    return hit;
  };
  // Frame and turn the view around the centre of the smallest circle holding every flower and the
  // hub. The layout rounds itself out around the hub, so the rivers land in the middle too.
  const mapCircle = enclosingCircle([
    { x: 0, z: 0, r: HUB_RADIUS },
    ...positions.map((v, i) => ({ x: v.x, z: v.z, r: radii[i] })),
  ]);
  const sceneExtent = Math.max(mapCircle.r, 1);

  flowerData.forEach((data, fi) => {
    const radius = radii[fi],
      center = positions[fi].clone();
    // Mountain laurel: a shaded cup with five lobes, a crimped rim and a white pistil
    const LOBES = 5,
      cupHeight = cupHeightFor(radius),
      rotation = rotations[fi];
    const cupPoint = (ph: number, t: number): Vec3 => {
      const u = ph - rotation,
        lb = Math.cos(LOBES * u),
        cr = Math.cos(LOBES * 4 * u);
      const r = radius * t * (1 + 0.1 * lb * t * t),
        y =
          cupHeight *
          Math.pow(t, 1.7) *
          (1 + 0.14 * lb * t * t + 0.05 * cr * t * t * t);
      return [
        center.x + Math.cos(ph) * r,
        center.y + y,
        center.z + Math.sin(ph) * r,
      ];
    };
    const fade = { opacity: 0.95 };

    // Strings: fine strands from the centre to the lobed rim, bowing toward each lobe's middle
    const dayInner = hex(palette.ink),
      dayMid = hex(palette.blueMid),
      dayOuter = hex(palette.blueLight);
    const tint = flowerTint(fi);
    for (const c of [dayMid, dayOuter]) c.offsetHSL(tint.hue, 0, tint.lightness);
    const color = new THREE.Color();
    const swirl = 0.13;
    const { petalPositions, petalColorsDay } = reuse(
      "petals",
      fi,
      0,
      () => {
        const petalPositions: number[] = [],
          petalColorsDay: number[] = [];
        const strandCount =
            PETAL.strandsBase + Math.round(radius * PETAL.strandsPerRadius),
          strandSteps = 14;
        for (let k = 0; k < strandCount; k++) {
          const startAngle =
            (k / strandCount) * Math.PI * 2 + randomBetween(-0.01, 0.01);
          let prev: Vec3 | null = null,
            prevDay: Vec3 | null = null;
          for (let q = 0; q <= strandSteps; q++) {
            const u = q / strandSteps,
              ph =
                startAngle -
                swirl *
                  Math.sin(LOBES * (startAngle - rotation)) *
                  Math.pow(u, 1.4),
              p = cupPoint(ph, u);
            if (u < 0.5) color.copy(dayInner).lerp(dayMid, u * 2);
            else color.copy(dayMid).lerp(dayOuter, (u - 0.5) * 2);
            if (prev && prevDay) {
              petalPositions.push(...prev, ...p);
              petalColorsDay.push(...prevDay, color.r, color.g, color.b);
            }
            prev = p;
            prevDay = [color.r, color.g, color.b];
          }
        }
        return { petalPositions, petalColorsDay };
      },
    );

    // Pistil: a small flower shaped disc in the centre of the bowl, darker in the middle
    const pistilRadius = radius * CENTRE.discRatio,
      PISTIL_SEGMENTS = 60,
      PISTIL_RINGS = 5;
    const pistilPositions: number[] = [],
      pistilColorsDay: number[] = [],
      pistilIndices: number[] = [];
    const pistilCenterDay = hex(palette.ink),
      pistilEdgeDay = hex(palette.blueMist);
    const pistilColor = new THREE.Color();
    const pistilEdge = (ph: number) =>
      pistilRadius * (1 + 0.14 * Math.cos(5 * (ph - rotation)));
    for (let a = 0; a <= PISTIL_SEGMENTS; a++) {
      const ph = (a / PISTIL_SEGMENTS) * Math.PI * 2;
      for (let b = 0; b <= PISTIL_RINGS; b++) {
        const t = b / PISTIL_RINGS,
          r = pistilEdge(ph) * t,
          t2 = Math.min(1, t / 0.85);
        pistilPositions.push(
          center.x + Math.cos(ph) * r,
          center.y + radius * 0.015,
          center.z + Math.sin(ph) * r,
        );
        pistilColor.copy(pistilCenterDay).lerp(pistilEdgeDay, t2);
        pistilColorsDay.push(pistilColor.r, pistilColor.g, pistilColor.b);
      }
    }
    for (let a = 0; a < PISTIL_SEGMENTS; a++) {
      for (let b = 0; b < PISTIL_RINGS; b++) {
        const p = a * (PISTIL_RINGS + 1) + b,
          q = p + PISTIL_RINGS + 1;
        pistilIndices.push(p, q, p + 1, q, q + 1, p + 1);
      }
    }
    const pistilGeometry = new THREE.BufferGeometry();
    pistilGeometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(pistilPositions, 3),
    );
    pistilGeometry.setAttribute(
      "color",
      new THREE.Float32BufferAttribute(pistilColorsDay, 3),
    );
    pistilGeometry.setIndex(pistilIndices);
    const pistilMaterial = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 1,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      depthWrite: false,
    });
    const pistil = new THREE.Mesh(pistilGeometry, pistilMaterial);
    pistil.renderOrder = 2;
    scene.add(pistil);

    // Pockets: ten small dark hollows, two per lobe, partway up the cup
    const pocketPositions: number[] = [];
    for (let p = 0; p < 10; p++) {
      const [x, y, z] = cupPoint(
        rotation + (p + 0.5) * (Math.PI / 5),
        CENTRE.pocketRing,
      );
      pocketPositions.push(x, y + radius * 0.01, z);
    }
    const pocketGeometry = new THREE.BufferGeometry();
    pocketGeometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(pocketPositions, 3),
    );
    const pocketMaterial = new THREE.PointsMaterial({
      color: hex(palette.ink),
      size: CENTRE.pocketSize + radius * CENTRE.pocketSizePerRadius,
      map: dotTex,
      alphaTest: 0.4,
      transparent: true,
      opacity: 0.8,
      depthWrite: false,
    });
    const pockets = new THREE.Points(pocketGeometry, pocketMaterial);
    pockets.renderOrder = 2;
    scene.add(pockets);

    const petalGeometry = new THREE.BufferGeometry();
    petalGeometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(petalPositions, 3),
    );
    petalGeometry.setAttribute(
      "color",
      new THREE.Float32BufferAttribute(petalColorsDay, 3),
    );
    const baseOpacity = PETAL.lineOpacity;
    const petalMaterial = new THREE.LineBasicMaterial({
      color: hex(palette.white),
      vertexColors: true,
      transparent: true,
      opacity: baseOpacity,
      depthWrite: false,
    });
    const petals = new THREE.LineSegments(petalGeometry, petalMaterial);
    petals.renderOrder = 1;
    scene.add(petals);

    // Cup: the petal surface, the same shape as the strands, dark in the middle and light at the rim
    const { cupPositions, cupColorsDay, cupIndices } = reuse(
      "cup",
      fi,
      0,
      () => {
        const CUP_SEGMENTS = 120,
          CUP_RINGS = 12;
        const cupPositions: number[] = [],
          cupColorsDay: number[] = [],
          cupIndices: number[] = [];
        for (let a = 0; a <= CUP_SEGMENTS; a++) {
          const ph = (a / CUP_SEGMENTS) * Math.PI * 2;
          for (let b = 0; b <= CUP_RINGS; b++) {
            const t = b / CUP_RINGS;
            cupPositions.push(...cupPoint(ph, t));
            if (t < 0.5) color.copy(dayInner).lerp(dayMid, t * 2);
            else color.copy(dayMid).lerp(dayOuter, (t - 0.5) * 2);
            cupColorsDay.push(color.r, color.g, color.b);
          }
        }
        for (let a = 0; a < CUP_SEGMENTS; a++) {
          for (let b = 0; b < CUP_RINGS; b++) {
            const p = a * (CUP_RINGS + 1) + b,
              q = p + CUP_RINGS + 1;
            cupIndices.push(p, q, p + 1, q, q + 1, p + 1);
          }
        }
        return { cupPositions, cupColorsDay, cupIndices };
      },
    );
    const cupGeometry = new THREE.BufferGeometry();
    cupGeometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(cupPositions, 3),
    );
    cupGeometry.setAttribute(
      "color",
      new THREE.Float32BufferAttribute(cupColorsDay, 3),
    );
    cupGeometry.setIndex(cupIndices);
    const cupMaterial = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: baseOpacity * PETAL.cupOpacity,
      side: THREE.DoubleSide,
      forceSinglePass: true,
      depthWrite: false,
    });
    const cup = new THREE.Mesh(cupGeometry, cupMaterial);
    cup.renderOrder = 0;
    scene.add(cup);

    // Bridge: to the hub's edge, or to the rim of the parent flower (see layoutFlowers)
    const parent = parents[fi];
    let from: THREE.Vector3;
    if (parent < 0) {
      const hubAngle = Math.atan2(center.z, center.x);
      from = new THREE.Vector3(
        Math.cos(hubAngle) * HUB_RADIUS,
        0,
        Math.sin(hubAngle) * HUB_RADIUS,
      );
    } else {
      from = bridgeAnchor(
        positions[parent],
        radii[parent],
        rotations[parent],
        center,
      );
    }
    const bridgeMaterial = new THREE.LineBasicMaterial({
      color: hex(palette.bridge),
      transparent: true,
      opacity: 0.55,
    });
    scene.add(
      new THREE.LineSegments(
        bridgeGeometry(from, bridgeAnchor(center, radius, rotation, from)),
        bridgeMaterial,
      ),
    );

    flowers.push({
      ...data,
      radius,
      center,
      rotation,
      petalMaterial,
      cupMaterial,
      cupGeometry,
      pistilMaterial,
      pocketMaterial,
      bridgeMaterial,
      fade,
      petalGeometry,
      pistilGeometry,
      baseOpacity,
      hitSphere: new THREE.Sphere(center.clone(), radius),
    });
  });

  const rivers = addRivers(scene, palette);

  const deck = new THREE.CircleGeometry(HUB_RADIUS, 64);
  deck.rotateX(-Math.PI / 2);
  scene.add(
    new THREE.Mesh(
      deck,
      new THREE.MeshBasicMaterial({
        color: hex(palette.bridge),
        polygonOffset: true,
        polygonOffsetFactor: 1,
        polygonOffsetUnits: 1,
        side: THREE.DoubleSide,
      }),
    ),
  );

  // Camera orbit. Current values ease toward orbitTarget every frame.
  const orbit = {
    theta: 0.3,
    phi: 1.15,
    distance: 62,
    targetX: mapCircle.x,
    targetY: 0,
    targetZ: mapCircle.z,
  };
  const orbitTarget = { ...orbit },
    orbitHome = { ...orbit };
  // Camera distances that fit the container: the whole map across the narrow side, or one open flower
  const HALF_FOV_TAN = Math.tan((22.5 * Math.PI) / 180);
  // The overview fits between these insets (see setFrameInsets)
  let insetTop = 0,
    insetBottom = 0;
  const clearHeight = () => Math.max(1, viewHeight() - insetTop - insetBottom);
  const overviewDistance = () =>
    Math.max(
      30,
      sceneExtent /
        (FRAME_FILL *
          HALF_FOV_TAN *
          (Math.min(viewWidth(), clearHeight()) / viewHeight())),
    );
  // Moves the picture's centre to the middle of the clear band. The camera stays put.
  const applyViewOffset = () => {
    const w = viewWidth(),
      h = viewHeight();
    const shift = (insetTop - insetBottom) / 2;
    if (shift) camera.setViewOffset(w, h, 0, -shift, w, h);
    else camera.clearViewOffset();
  };
  // Camera distance for an open flower. Higher zooms out more and leaves room for the title and
  // buttons, so tip labels don't overlap them.
  const FOCUS_ZOOM = 2.2;
  const focusDistance = (c: FlowerMesh) =>
    (c.radius * FOCUS_ZOOM) /
    (HALF_FOV_TAN * Math.min(1, viewWidth() / viewHeight()));
  const maxDistance = () => Math.max(200, orbitHome.distance * 2);
  orbit.distance =
    orbitTarget.distance =
    orbitHome.distance =
      overviewDistance();
  const fitFarPlane = () => {
    camera.far = Math.max(500, maxDistance() + sceneExtent * 2);
    camera.updateProjectionMatrix();
  };
  fitFarPlane();
  orbit.phi = orbitTarget.phi = orbitHome.phi = 0.001;

  let focusIndex = -1,
    hoverIndex = -1,
    dragDistance = 0;
  // The map is drawn flattened. `flatten` is the ground's height scale.
  let flattenTarget = 0.02,
    flatten = 0.02,
    flattenDirty = true;
  // `angle`: pointer angle around the view centre (2D view only), so the map turns with it
  let drag: { x: number; y: number; angle: number | null; pan?: boolean; id?: number } | null = null;
  // Twist with two fingers: the angle between them last frame, or null
  let twistAngle: number | null = null;
  let dragVelocity = 0,
    lastDragTime = 0;
  let pinchDistance = 0;
  let dirty = true;
  let hidden = false;
  scene.scale.y = flatten;

  const raycaster = new THREE.Raycaster();
  const mouse = new THREE.Vector2(-2, -2);
  const pointers = new Map<number, { x: number; y: number }>();
  const hitPoint = new THREE.Vector3();

  const setHover = (i: number) => {
    if (i !== hoverIndex) {
      hoverIndex = i;
      callbacks.onHoverChange(i);
    }
  };

  const placeCamera = () => {
    const sy = scene.scale.y,
      r = orbit.distance * Math.sin(orbit.phi);
    camera.position.set(
      orbit.targetX + r * Math.sin(orbit.theta),
      orbit.targetY * sy + orbit.distance * Math.cos(orbit.phi),
      orbit.targetZ + r * Math.cos(orbit.theta),
    );
    camera.lookAt(orbit.targetX, orbit.targetY * sy, orbit.targetZ);
  };

  // Overview camera (pan and zoom) from before a flower opened, so closing it returns there.
  // Null in the overview.
  let viewBeforeFocus: typeof orbitTarget | null = null;

  const openFlower = (i: number) => {
    const c = flowers[i];
    if (!c) return;
    // Save the view only when leaving the overview. Moving between flowers keeps the first one.
    if (focusIndex < 0) viewBeforeFocus = { ...orbitTarget };
    focusIndex = i;
    Object.assign(orbitTarget, {
      targetX: c.center.x,
      targetY: c.center.y + c.radius * 0.3,
      targetZ: c.center.z,
      distance: focusDistance(c),
      phi: 0.001,
    });
    setHover(-1);
    callbacks.onFocusChange(i);
  };
  const showAll = () => {
    focusIndex = -1;
    // Return to the saved overview view (zoom and pan), keeping the current rotation.
    // With no saved view, show the whole map.
    Object.assign(orbitTarget, viewBeforeFocus ?? orbitHome, { theta: orbitTarget.theta });
    viewBeforeFocus = null;
    callbacks.onFocusChange(-1);
  };

  let flowerLabelEls: Array<HTMLElement | null> = [];
  const flowerLabelSize = new WeakMap<HTMLElement, { w: number; h: number; text: string }>();
  const labelSizeOf = (el: HTMLElement) => {
    const known = flowerLabelSize.get(el);
    if (known && known.text === el.textContent) return known;
    const size = { w: el.offsetWidth, h: el.offsetHeight, text: el.textContent ?? "" };
    flowerLabelSize.set(el, size);
    return size;
  };
  const labelPoint = new THREE.Vector3();
  const placeFlowerLabels = () => {
    const w = viewWidth(),
      h = viewHeight();
    const placed: { l: number; r: number; t: number; b: number }[] = [];
    // Biggest flowers first, so they keep their tag when two overlap
    const order = flowerLabelEls
      .map((el, i) => (el ? i : -1))
      .filter((i) => i >= 0 && flowers[i])
      .sort((a, b) => flowers[b].radius - flowers[a].radius);
    for (const i of order) {
      const el = flowerLabelEls[i]!;
      const k = flowers[i];
      if (focusIndex >= 0 || hidden) {
        el.style.visibility = "hidden";
        continue;
      }
      labelPoint.set(k.center.x, k.center.y * flatten, k.center.z).project(camera);
      const x = (labelPoint.x * 0.5 + 0.5) * w,
        y = (-labelPoint.y * 0.5 + 0.5) * h;
      // Flower radius on screen (the camera looks straight down from orbit.distance)
      const rPx = (k.radius * h) / (2 * orbit.distance * HALF_FOV_TAN);
      const ly = y + rPx * 0.45;
      const size = labelSizeOf(el);
      const box = { l: x - size.w / 2, r: x + size.w / 2, t: ly - size.h / 2, b: ly + size.h / 2 };
      const offScreen = box.l < 4 || box.r > w - 4 || box.t < 4 || box.b > h - 4;
      const overlaps = placed.some((p) => box.l < p.r + 4 && p.l < box.r + 4 && box.t < p.b + 2 && p.t < box.b + 2);
      if (offScreen || overlaps) {
        el.style.visibility = "hidden";
        continue;
      }
      placed.push(box);
      el.style.visibility = "visible";
      el.style.translate = `${x}px ${ly}px`;
      el.style.opacity = hoverIndex >= 0 && hoverIndex !== i ? "0.25" : "1";
    }
  };

  const pickFlower = () => {
    raycaster.setFromCamera(mouse, camera);
    let best = -1,
      bestDistance = 1e9;
    flowers.forEach((k, i) => {
      if (raycaster.ray.intersectSphere(k.hitSphere, hitPoint)) {
        const d = hitPoint.distanceTo(camera.position);
        if (d < bestDistance) {
          bestDistance = d;
          best = i;
        }
      }
    });
    return best;
  };

  // Orbit centre on screen, relative to the canvas, for turning the 2D map
  const pivotOnScreen = new THREE.Vector3();
  const pointerAngle = (e: PointerEvent): number | null => {
    const r = canvas.getBoundingClientRect();
    pivotOnScreen
      .set(orbit.targetX, orbit.targetY * flatten, orbit.targetZ)
      .project(camera);
    const px = r.left + (pivotOnScreen.x * 0.5 + 0.5) * r.width,
      py = r.top + (-pivotOnScreen.y * 0.5 + 0.5) * r.height;
    const dx = e.clientX - px,
      dy = e.clientY - py;
    // Near the centre, tiny moves swing the angle wildly
    return Math.hypot(dx, dy) < 24 ? null : Math.atan2(dy, dx);
  };

  const abortController = new AbortController();
  const listenerOptions = { signal: abortController.signal };
  reducedMotionQuery.addEventListener(
    "change",
    (e) => (reducedMotion = e.matches),
    listenerOptions,
  );
  const setMouse = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    mouse.set(
      ((e.clientX - r.left) / r.width) * 2 - 1,
      -((e.clientY - r.top) / r.height) * 2 + 1,
    );
  };
  canvas.addEventListener(
    "pointerleave",
    () => {
      mouse.set(-2, -2);
    },
    listenerOptions,
  );
  canvas.addEventListener(
    "pointercancel",
    (e) => {
      pointers.delete(e.pointerId);
      drag = null;
      pinchDistance = 0;
      twistAngle = null;
    },
    listenerOptions,
  );
  canvas.addEventListener(
    "pointerdown",
    (e) => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      drag = {
        x: e.clientX,
        y: e.clientY,
        angle: pointerAngle(e),
        // Touch: one finger moves the map and two fingers zoom and turn it, like a map app.
        // A mouse drag turns it.
        pan: e.pointerType === "touch",
        id: e.pointerId,
      };
      dragDistance = 0;
      dragVelocity = 0;
      lastDragTime = e.timeStamp;
      orbitTarget.theta = orbit.theta;
      canvas.setPointerCapture(e.pointerId);
    },
    listenerOptions,
  );
  canvas.addEventListener(
    "pointermove",
    (e) => {
      setMouse(e);
      if (pointers.has(e.pointerId))
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pointers.size === 2) {
        const [p, q] = [...pointers.values()],
          d = Math.hypot(p.x - q.x, p.y - q.y);
        if (pinchDistance)
          orbitTarget.distance = Math.min(
            maxDistance(),
            Math.max(3, (orbitTarget.distance * pinchDistance) / d),
          );
        pinchDistance = d;
        // Twisting two fingers turns the map (clockwise raises theta, as for a drag)
        const a = Math.atan2(q.y - p.y, q.x - p.x);
        if (twistAngle !== null) {
          let turn = a - twistAngle;
          if (turn > Math.PI) turn -= 2 * Math.PI;
          else if (turn < -Math.PI) turn += 2 * Math.PI;
          orbitTarget.theta += turn;
        }
        twistAngle = a;
        dragDistance += 10;
        return;
      }
      twistAngle = null;
      if (drag?.pan && drag.id !== e.pointerId) {
        // Another finger is now moving (e.g. after a pinch): carry on from here
        drag = { ...drag, id: e.pointerId, x: e.clientX, y: e.clientY };
        return;
      }
      if (drag?.pan) {
        // Move the map with the finger: shift the camera target the opposite way, in world units per
        // screen pixel, along the screen's right and up directions on the ground
        const dx = e.clientX - drag.x,
          dy = e.clientY - drag.y;
        dragDistance += Math.abs(dx) + Math.abs(dy);
        const k = (2 * orbit.distance * HALF_FOV_TAN) / viewHeight(),
          s = Math.sin(orbit.theta),
          c = Math.cos(orbit.theta);
        let x = orbitTarget.targetX - (c * dx + s * dy) * k,
          z = orbitTarget.targetZ + (s * dx - c * dy) * k;
        const ox = x - mapCircle.x,
          oz = z - mapCircle.z,
          far = Math.hypot(ox, oz);
        if (far > sceneExtent) {
          x = mapCircle.x + (ox / far) * sceneExtent;
          z = mapCircle.z + (oz / far) * sceneExtent;
        }
        orbitTarget.targetX = x;
        orbitTarget.targetZ = z;
        drag = { ...drag, x: e.clientX, y: e.clientY };
        return;
      }
      if (drag) {
        const dx = e.clientX - drag.x,
          dy = e.clientY - drag.y;
        dragDistance += Math.abs(dx) + Math.abs(dy);
        let turn = 0;
        // Turn the map by how far the pointer moved around the centre, so the grabbed spot stays under
        // the pointer (clockwise raises theta)
        const angle = pointerAngle(e);
        if (angle !== null && drag.angle !== null) {
          turn = angle - drag.angle;
          if (turn > Math.PI) turn -= 2 * Math.PI;
          else if (turn < -Math.PI) turn += 2 * Math.PI;
        }
        orbitTarget.theta += turn;
        const dt = e.timeStamp - lastDragTime;
        if (dt > 0) dragVelocity = dragVelocity * 0.3 + (turn / dt) * 0.7;
        lastDragTime = e.timeStamp;
        drag = { x: e.clientX, y: e.clientY, angle };
      }
    },
    listenerOptions,
  );
  canvas.addEventListener(
    "pointerup",
    (e) => {
      // Released mid spin: keep the speed and ease to a stop. The camera closes 8% of the gap per
      // 60fps frame, so a gap of speed / 0.08 starts at that exact speed.
      if (drag && !drag.pan && !reducedMotion && e.timeStamp - lastDragTime < 60) {
        const glide = (dragVelocity * (1000 / 60)) / 0.08;
        orbitTarget.theta += Math.max(-1.5, Math.min(1.5, glide));
      }
      pointers.delete(e.pointerId);
      pinchDistance = 0;
      twistAngle = null;
      if (drag?.pan && pointers.size > 0) return;
      drag = null;
      if (dragDistance > 5) return;
      setMouse(e);
      raycaster.setFromCamera(mouse, camera);
      if (focusIndex < 0) {
        const picked = pickFlower();
        if (picked >= 0) openFlower(picked);
      }
    },
    listenerOptions,
  );
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      orbitTarget.distance = Math.min(
        maxDistance(),
        Math.max(3, orbitTarget.distance * (1 + e.deltaY * 0.001)),
      );
    },
    { passive: false, signal: abortController.signal },
  );

  let frameId = 0,
    lastTime = 0;
  // Easing amounts were tuned at 60fps ("close 8% of the gap each frame") and are scaled by
  // the real frame time, so motion keeps its speed at 120Hz or when frames drop. `frames` is
  // that time in 60fps frames, capped so returning to a background tab doesn't jump.
  const approach = (perFrame: number, frames: number) =>
    1 - Math.pow(1 - perFrame, frames);
  const frame = (now: number) => {
    // Clamped at 0 too: after a long task, Chrome can give a frame an earlier timestamp than the last
    const frames = lastTime
      ? Math.max(0, Math.min((now - lastTime) / (1000 / 60), 4))
      : 1;
    lastTime = Math.max(lastTime, now);
    frameId = requestAnimationFrame(frame);
    if (host.clientWidth === 0 || hidden) return;
    const move = reducedMotion ? 1 : approach(0.08, frames); // camera jumps when motion is reduced
    const fade = approach(0.15, frames);
    let moving = dirty || flatten !== flattenTarget || flattenDirty;
    for (const key of [
      "theta",
      "phi",
      "distance",
      "targetX",
      "targetY",
      "targetZ",
    ] as const) {
      const gap = orbitTarget[key] - orbit[key];
      // While dragging, rotation (and position, for a finger moving the map) follows the pointer
      // directly instead of easing
      const follows =
        key === "theta" || key === "phi" || (drag?.pan && (key === "targetX" || key === "targetZ"));
      const follow = drag && follows ? 1 : move;
      // Done once the remaining move is too small to see (under about 0.006° or 0.001 units), so the
      // loop goes idle
      if (Math.abs(gap) < (key === "theta" || key === "phi" ? 1e-4 : 1e-3))
        orbit[key] = orbitTarget[key];
      else {
        orbit[key] += gap * follow;
        moving = true;
      }
    }
    if (flatten !== flattenTarget || flattenDirty) {
      flatten += (flattenTarget - flatten) * move;
      if (Math.abs(flattenTarget - flatten) < 0.0005) flatten = flattenTarget;
      scene.scale.y = flatten;
      flattenDirty = false;
      flowers.forEach((k) =>
        k.hitSphere.center.set(k.center.x, k.center.y * flatten, k.center.z),
      );
    }
    placeCamera();
    if (focusIndex < 0 && !drag) {
      const best = mouse.x < -1.5 ? -1 : pickFlower();
      setHover(best);
      canvas.style.cursor = best >= 0 ? "pointer" : "grab";
    }
    flowers.forEach((k, i) => {
      let o = k.baseOpacity;
      if (focusIndex >= 0) o = i === focusIndex ? 0.9 : 0.07;
      // The hovered flower stays as it is; only the others fade back
      else if (hoverIndex >= 0)
        o = i === hoverIndex ? k.baseOpacity : k.baseOpacity * 0.08;
      const fadeTarget = Math.min(1, o / k.baseOpacity) * 0.95;
      const bridge =
        focusIndex >= 0
          ? 0.05
          : hoverIndex >= 0
            ? hoverIndex === i
              ? 0.95
              : 0.04
            : 0.55;
      if (
        Math.abs(o - k.petalMaterial.opacity) < 0.001 &&
        Math.abs(fadeTarget - k.fade.opacity) < 0.001 &&
        k.bridgeMaterial.opacity === bridge
      ) {
        k.petalMaterial.opacity = o;
        k.fade.opacity = fadeTarget;
      } else {
        moving = true;
        k.petalMaterial.opacity += (o - k.petalMaterial.opacity) * fade;
        k.fade.opacity += (fadeTarget - k.fade.opacity) * fade;
      }
      k.cupMaterial.opacity = k.petalMaterial.opacity * PETAL.cupOpacity;
      k.pistilMaterial.opacity = k.fade.opacity;
      k.pocketMaterial.opacity = (0.8 * k.fade.opacity) / 0.95;
      k.bridgeMaterial.opacity = bridge;
    });
    if (!moving) return;
    dirty = false;
    placeFlowerLabels();
    renderer.render(scene, camera);
  };
  frameId = requestAnimationFrame(frame);

  return {
    openFlower,
    showAll,
    setFlowerLabels(els) {
      flowerLabelEls = els;
      dirty = true;
    },
    invalidate() {
      dirty = true;
    },
    setHidden(h) {
      hidden = h;
      dirty = true;
    },
    setFrameInsets(top, bottom) {
      top = Math.max(0, Math.round(top));
      bottom = Math.max(0, Math.round(bottom));
      if (top === insetTop && bottom === insetBottom) return;
      insetTop = top;
      insetBottom = bottom;
      this.resize();
    },
    resize() {
      dirty = true;
      renderer.setSize(viewWidth(), viewHeight(), false);
      camera.aspect = viewWidth() / viewHeight();
      applyViewOffset(); // sets the projection matrix offset
      camera.updateProjectionMatrix();
      // Keep the chosen zoom, scaled to the new screen shape. On phones the toolbar resizes the view
      // as it shows and hides.
      const scale = overviewDistance() / orbitHome.distance;
      orbitHome.distance *= scale;
      if (viewBeforeFocus) viewBeforeFocus.distance *= scale;
      fitFarPlane();
      if (focusIndex < 0) {
        orbitTarget.distance *= scale;
        orbit.distance *= scale;
      } else {
        orbitTarget.distance = focusDistance(flowers[focusIndex]);
      }
    },
    dispose() {
      cancelAnimationFrame(frameId);
      abortController.abort();
      scene.traverse((obj) => {
        const o = obj as THREE.Mesh | THREE.Line | THREE.Points;
        o.geometry?.dispose();
        const m = o.material;
        if (Array.isArray(m)) m.forEach((x) => x.dispose());
        else m?.dispose();
      });
      dotTex.dispose();
      rivers.dispose();
      renderer.renderLists.dispose();
    },
  };
}
