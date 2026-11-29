// three.js code to create the home page animation
import * as THREE from "three";
import { cssHex } from "../../utils/cssVars";

/** One thing drawn as a flower (a research topic), with one filament per tip (a person). */
export interface FlowerData {
  name: string;
  /** One per filament, in order; the label is shown beside its tip */
  tips: { label: string; id?: string | number }[];
  /** Sets the flower's size (e.g. number of people) */
  size: number;
}

export interface SceneCallbacks {
  /** Flower being viewed up close, or -1 for the overview. */
  onFocusChange(index: number): void;
  /** Selected tip (person) on the focused flower, or -1. */
  onTipChange(index: number): void;
  /** Flower under the pointer in the overview, or -1. */
  onHoverChange(index: number): void;
  /** Tip (person) under the pointer on the focused flower, or -1. */
  onTipHoverChange?(index: number): void;
  onPlayingChange(playing: boolean): void;
}

export interface FlowerScene {
  openFlower(index: number): void;
  showAll(): void;
  selectTip(index: number): void;
  /** Tips to draw in gold on each flower (e.g. your matches from "Find people like me"), by flower index */
  setHighlights(tipsByFlower: ReadonlyArray<ReadonlyArray<number>>): void;
  setPlaying(playing: boolean): void;
  setNight(night: boolean): void;
  setMode3d(on: boolean): void;
  /** DOM nodes for the tip labels, indexed by tip (null where there's none). Only labels with the `is-shown` class are placed. */
  setLabelElements(els: Array<HTMLElement | null>): void;
  /** DOM nodes for the tip rings, indexed by tip (null where there's none). Each sits on its tip. */
  setDotElements(els: Array<HTMLElement | null>): void;
  /** Redraw on the next frame, e.g. after a label is shown or hidden. The scene skips frames while nothing moves. */
  invalidate(): void;
  /** Covered by something opaque (e.g. List view): stop drawing until shown again */
  setHidden(hidden: boolean): void;
  resize(): void;
  dispose(): void;
}

type Vec3 = [number, number, number];
type XZ = { x: number; z: number };

/** Everything the engine keeps for one drawn flower. */
interface FlowerMesh extends FlowerData {
  radius: number;
  center: THREE.Vector3;
  /** random turn so the lobes don't all line up */
  rotation: number;
  tipPositions: number[]; // xyz of each tip, in tip order
  /** Gold dots on the highlighted tips (see setHighlights). Only the tips: the filaments stay as they are. */
  highlight: { anthers: THREE.Points } | null;
  antherSize: number;
  /** Filaments and anthers get fainter as there are more of them, so busy flowers don't turn solid */
  density: number;
  petalMaterial: THREE.LineBasicMaterial;
  /** soft filled cup under the strands */
  cupMaterial: THREE.MeshBasicMaterial;
  cupGeometry: THREE.BufferGeometry;
  cupColorsDay: number[];
  cupColorsNight: number[];
  /** filaments + anthers: hidden in the overview, shown when hovered or open */
  detail: { opacity: number };
  filamentMaterial: THREE.LineBasicMaterial;
  antherMaterial: THREE.PointsMaterial;
  pistilMaterial: THREE.MeshBasicMaterial;
  pocketMaterial: THREE.PointsMaterial;
  bridgeMaterial: THREE.LineBasicMaterial;
  fade: { opacity: number };
  petalGeometry: THREE.BufferGeometry;
  pistilGeometry: THREE.BufferGeometry;
  petalColorsDay: number[];
  petalColorsNight: number[];
  pistilColorsDay: number[];
  pistilColorsNight: number[];
  baseOpacity: number;
  tipMarkers: THREE.Points;
  hitSphere: THREE.Sphere;
}

/** Raw (un-converted) color. The renderer is set to linear output so colors match the original r128 look. */
const hex = (h: number) =>
  new THREE.Color().setHex(h, THREE.LinearSRGBColorSpace);

/** Flower, river and bridge colours, read from the CSS variables in App.css (.flower-map { --scene-* }). */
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
  tip: number;
  bridge: number;
}
function readPalette(el: Element): Palette {
  // fallbacks only matter if the CSS isn't loaded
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
    tip: cssHex("--scene-tip", el, 0xffce00),
    bridge: cssHex("--scene-bridge", el, 0xe39b00),
  };
}
/* ---------- look (tunable) ---------- */

/** Flower size from session count: a gentle curve with a minimum size, so the biggest flower is
    about 6x the smallest. Bigger still means more sessions. */
const SIZE = { min: 2.2, scale: 0.9, power: 0.4 };
/** Petal strands, drawn as veins over a soft filled cup. */
const PETAL = {
  strandsBase: 140,
  strandsPerRadius: 14,
  lineOpacity: 0.6,
  cupOpacity: 0.5,
};
/** The overview fits every flower inside this share of the smaller screen side, leaving room for
    the title, buttons and search bar around the edges. */
const FRAME_FILL = 0.8;
/** Cup depth (the 3D view) grows with the flower up to a cap, so big tracks don't become walls
    that hide the small ones and the bridges. */
const CUP_HEIGHT = { ratio: 0.55, max: 5.5 };
const cupHeightFor = (radius: number) =>
  Math.min(radius * CUP_HEIGHT.ratio, CUP_HEIGHT.max);
/** Each flower gets its own shade of blue (hue and lightness shifted per flower, centre stays
    dark) so neighbouring flowers are easy to tell apart. 0 = all the same. */
const TRACK_TINT = { hue: 0.07, lightness: 0.06 };
/** The centre: a smaller pale disc, plus mountain laurel's ring of ten small pockets around it. */
const CENTRE = {
  discRatio: 0.11,
  pocketRing: 0.42,
  pocketSize: 0.3,
  pocketSizePerRadius: 0.06,
};

/** Line segments per filament */
const FILAMENT_STEPS = 28;

const HUB_RADIUS = 0.6; // radius of the center disc; hub bridges start on its edge
const MIN_FLOWER_GAP = 2.2; // minimum gap between flowers

// Pittsburgh's three rivers, traced from a map ([x, y] in map units)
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

/** River map units -> world units, and how many steps each curve between two traced points gets */
const RIVER_MAP_SCALE = 0.11,
  RIVER_CURVE_STEPS = 10;
/** The rivers are drawn within this distance of the hub, on each axis (see addRivers); past it there's no river */
const RIVER_VISIBLE = 50; // the furthest river end is ~44 out along one axis, plus room for its glow
const riverToWorld = (x: number, y: number): [number, number] => [
  (x - 345) * RIVER_MAP_SCALE,
  (y - 330) * RIVER_MAP_SCALE,
];
/** A traced river as a smooth line in world units (quadratic curves through the midpoints) */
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

/* ---------- layout ---------- */

/** Distance from point o to the segment p-q. */
function distanceToSegment(p: XZ, q: XZ, o: XZ): number {
  const dx = q.x - p.x,
    dz = q.z - p.z,
    l2 = dx * dx + dz * dz;
  const t = l2
    ? Math.max(0, Math.min(1, ((o.x - p.x) * dx + (o.z - p.z) * dz) / l2))
    : 0;
  return Math.hypot(p.x + dx * t - o.x, p.z + dz * t - o.z);
}

/** Do segments a-b and c-d cross? (Meeting at an end doesn't count.) */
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

/** A close fit for the smallest circle holding every disc (Badoiu-Clarkson: step toward the furthest edge, in shrinking steps). */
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

/** Where each flower goes, and what its bridge connects it to: the hub (-1) or another flower. */
interface FlowerLayout {
  positions: THREE.Vector3[];
  parents: number[];
  /** each flower's turn (see createFlowerScene) */
  rotations?: number[];
}

/** Gaps (world units): between flowers, between a flower and the river's glow, and between a bridge and any flower it passes */
const LAYOUT_GAP = {
  flower: MIN_FLOWER_GAP,
  river: 2.4,
  bridge: 0.6,
  hub: 2.8,
};

/** Seeded layout, built so that bridges join topics that share people.
    The biggest flower goes by the hub and bridges to it. Then, one at a time, the flower that shares the most
    people with one already placed goes as close to that partner as it fits, and bridges to it. Every placement
    keeps clear of the other flowers and the river, and its bridge may not pass over another flower or cross
    another bridge (nor may the new flower sit on an existing bridge); among the spots next to its partner it takes
    the one nearest the hub, so the map stays round about the rivers. Then everything is pulled in toward the hub
    under the same rules. A flower that shares no one with the placed ones links to whatever it can reach nearest. */
/** Layouts already worked out, by flower sizes + shared people, so switching back to a map doesn't redo it */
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

function layoutFlowers(radii: number[], shared: number[][]): FlowerLayout {
  let seed = 7;
  const random = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const n = radii.length;
  const reach = radii.map((r) => r * 1.1); // the lobes reach 10% past the radius
  // each flower's own extra elbow room, so the gaps vary: about a third sit snug, the rest spread out, a few far apart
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
  /** The bridge of flower c (at p, or where it is), as a ground segment from its parent's rim (or the hub) to its own rim */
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
  /** Flower i at p clears the hub, the river and every other placed flower */
  const bodyFits = (i: number, p: XZ) =>
    Math.hypot(p.x, p.z) >= reach[i] + LAYOUT_GAP.hub &&
    pos.every(
      (o, m) =>
        !o ||
        m === i ||
        Math.hypot(p.x - o.x, p.z - o.z) >=
          reach[i] + reach[m] + LAYOUT_GAP.flower + space[i] + space[m],
    ) &&
    riverDistance(p, reach[i]) >= reach[i] + LAYOUT_GAP.river; // cheapest checks first: this one walks every river segment
  /** Bridge c (as span s) passes no flower but its own two ends, and crosses no other placed bridge */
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
  /** Placing new flower i at p with this parent keeps every rule */
  const canPlace = (i: number, p: XZ, parent: number) => {
    if (!bodyFits(i, p)) return false;
    // the new flower mustn't sit on an existing bridge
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

  /** Where the placed flowers' weight sits (area-weighted), relative to the hub */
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
  /** Lower is better: near the hub, and on the side away from where the map already leans */
  const LEAN_PULL = 1.5;
  const spotScore = (p: XZ, lean: XZ) =>
    Math.hypot(p.x, p.z) +
    (LEAN_PULL * (p.x * lean.x + p.z * lean.z)) /
      (Math.hypot(lean.x, lean.z) || 1);

  // 1. the biggest flower, by the hub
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
  // 2. the rest, each next to the placed flower it shares the most people with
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
    // partners to try: those sharing people with it, most first; then the rest of the placed flowers
    const partners = [...Array(n).keys()]
      .filter((m) => parents[m] !== -2)
      .sort((a, b) => shared[i][b] - shared[i][a]);
    for (const j of partners) {
      if (pos[i]) break;
      if (shared[i][j] === 0 && best > 0) continue; // only fall back to strangers if nobody shares people with it
      // the closest ring around the partner that has room; on it, the best spot for balance (see spotScore),
      // so the map grows evenly around the hub and the rivers stay in the middle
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
    // nowhere next to any partner: anywhere around the map, linked to the best placed flower it can reach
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
        // last resort, far out: link to the hub even if it means crossing
        if (!pos[i] && r > 400) place(i, p, -1);
      }
    }
  }

  // 3. tighten: pull each flower toward the hub and nudge it sideways, keeping every rule
  const allClear = () => {
    for (let c = 0; c < n; c++)
      if (!spanClear(c, spanOf(c), parents[c], pos[c] as XZ)) return false;
    return true;
  };
  for (let pass = 0; pass < 60; pass++) {
    // toward the hub, aimed a little past it on the light side, so the map's weight settles back on the rivers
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
  // 4. round out: keep pulling in whichever flower reaches furthest from the hub, so no side sticks out
  //    and the flowers fill a circle with the rivers' meeting point in the middle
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
    if (!moved) break; // the furthest one can't come in any more, so the circle can't shrink
  }
  return {
    positions: pos.map((p) => new THREE.Vector3((p as XZ).x, 0, (p as XZ).z)),
    parents,
  };
}

/* ---------- bridges ---------- */

/** Suspension bridge: straight deck from rim to rim, arched cable, vertical hangers. */
function bridgeGeometry(
  a: THREE.Vector3,
  b: THREE.Vector3,
): THREE.BufferGeometry {
  const points: number[] = [],
    STEPS = 24,
    sag = Math.min(5, 1.2 + a.distanceTo(b) * 0.12),
    up = new THREE.Vector3(0, 1, 0);
  let prevDeck = a.clone(),
    prevCable = a.clone();
  for (let s = 1; s <= STEPS; s++) {
    const t = s / STEPS,
      deck = a.clone().lerp(b, t),
      cable = deck.clone().addScaledVector(up, sag * 4 * t * (1 - t));
    points.push(
      prevDeck.x,
      prevDeck.y,
      prevDeck.z,
      deck.x,
      deck.y,
      deck.z,
      prevCable.x,
      prevCable.y,
      prevCable.z,
      cable.x,
      cable.y,
      cable.z,
    );
    if (s % 2 === 0 && s < STEPS)
      points.push(deck.x, deck.y, deck.z, cable.x, cable.y, cable.z);
    prevDeck = deck;
    prevCable = cable;
  }
  return new THREE.BufferGeometry().setAttribute(
    "position",
    new THREE.Float32BufferAttribute(points, 3),
  );
}

/** Bridges land on the outer edge of a flower, at the height of its rim, so they meet the petals instead of hanging below them. */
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
    crimp = Math.cos(20 * u),
    r = radius * (1 + 0.1 * lobe) * 1.02,
    point = center.clone();
  point.x += dir.x * r;
  point.z += dir.z * r;
  point.y = center.y + cupHeightFor(radius) * (1 + 0.14 * lobe + 0.05 * crimp);
  return point;
}

/* ---------- rivers ---------- */

/** Each river is at full strength for this share of its length, then fades out to nothing at its end */
const RIVER_FADE = 0.55;

/** Rivers are drawn from a distance map (distance to the nearest river line for every ground point), so the three merge into
    one shape and stay sharp at any zoom. A shader paints the soft glow + core, and fades each river out along its last stretch (RIVER_FADE). */
const RIVER_TEX_SIZE = 1024,
  RIVER_MAX_DIST = 6; // the map covers +-RIVER_VISIBLE world units at RIVER_TEX_SIZE x RIVER_TEX_SIZE
/** The rivers never change, so their distance map is worked out once (it takes ~80ms) and shared by every scene */
let riverBytes: Uint8Array | null = null;
function riverDistanceBytes(): Uint8Array {
  if (riverBytes) return riverBytes;
  const TEX_SIZE = RIVER_TEX_SIZE,
    HALF_SIZE = RIVER_VISIBLE,
    MAX_DIST = RIVER_MAX_DIST;
  const distanceField = new Float32Array(TEX_SIZE * TEX_SIZE).fill(MAX_DIST),
    cellSize = (2 * HALF_SIZE) / TEX_SIZE;
  // how far along its river the nearest point is: 0 at the confluence, 1 at the river's end (so each end fades out)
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
  // two channels: distance to the river (red) and how far along it (green)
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
    // Draw transparent + DoubleSide in one pass, so three.js doesn't recompile the shader every frame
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
    set(night: boolean) {
      (material.uniforms.uGlow.value as THREE.Color).copy(
        hex(night ? palette.blueLight : palette.blueSoft),
      );
      (material.uniforms.uCore.value as THREE.Color).copy(
        hex(night ? palette.bluePale : palette.ink),
      );
    },
    dispose() {
      distanceTexture.dispose();
    },
  };
}

/* ---------- engine ---------- */

/** One renderer shared by every scene, since creating a WebGL context on each map switch is slow.
    Its canvas stays in the page, so the old frame shows until the new scene draws over it. */
let sharedRenderer: THREE.WebGLRenderer | null = null;
/** Built flower geometry, reused across scenes (see `reuse` in createFlowerScene); room for a few maps' worth */
const geometryCache = new Map<string, unknown>();
const GEOMETRY_CACHE_MAX = 600;

export function createFlowerScene(
  host: HTMLElement,
  flowerData: FlowerData[],
  callbacks: SceneCallbacks,
): FlowerScene {
  const palette = readPalette(host); // colours from App.css
  const viewWidth = () => Math.max(1, host.clientWidth);
  const viewHeight = () => Math.max(1, host.clientHeight);
  const isTouch = window.matchMedia("(pointer:coarse)").matches;
  // Reduced motion: no auto-rotation, and the camera and 2D/3D switch jump straight to where
  // they're going instead of flying there (fades still play). Kept up to date if the setting changes.
  const reducedMotionQuery = window.matchMedia(
    "(prefers-reduced-motion:reduce)",
  );
  let reducedMotion = reducedMotionQuery.matches;

  const renderer = (sharedRenderer ??= new THREE.WebGLRenderer({
    antialias: true,
    alpha: true,
  }));
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // keep colors identical to the original (no sRGB conversion)
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, isTouch ? 1.5 : 2));
  renderer.setSize(viewWidth(), viewHeight(), false); // CSS sizes the canvas
  const canvas = renderer.domElement;
  canvas.setAttribute("role", "img");
  canvas.setAttribute(
    "aria-label",
    "Map of research topics drawn as flowers: bigger flowers have more people, and each filament is a person presenting on that topic. The same topics and people are available as a list with the List view button, or through the search box.",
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
  // how many people each pair of flowers has in common (bridges join the pairs that share the most)
  // (counted per person over the flowers they're in, which is much faster than comparing every pair of sets)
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
  // each flower's turn is decided up front (and kept with the layout): a bridge lands on the rim of its parent flower too
  const { positions, parents, rotations = [] } = cachedLayout(radii, shared);
  const paletteKey = JSON.stringify(palette);
  /** The heavy per-flower geometry (petal strands, filaments, cup) is kept between scenes, keyed by everything it's
      built from, so switching back to a map reuses it instead of rebuilding every flower */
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
  // framed (and turned) around the middle of the smallest circle holding every flower and the hub, so the whole
  // map sits in the middle of the screen; the layout rounds itself out about the hub, so the rivers land there too
  const mapCircle = enclosingCircle([
    { x: 0, z: 0, r: HUB_RADIUS },
    ...positions.map((v, i) => ({ x: v.x, z: v.z, r: radii[i] })),
  ]);
  const sceneExtent = Math.max(mapCircle.r, 1);

  flowerData.forEach((data, fi) => {
    const radius = radii[fi],
      center = positions[fi].clone();
    // mountain laurel: shaded five-lobed cup with crimped rim, ribbon stamens, white pistil
    const tipCount = data.tips.length,
      LOBES = 5,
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
    const fade = { opacity: 0.95 }; // shared fade value for this flower's layers

    // strings: fine strands from the center out to the lobed rim, bowing toward the middle of each lobe
    const nightInner = hex(palette.ink),
      nightMid = hex(palette.blueSoft),
      nightOuter = hex(palette.bluePale),
      dayInner = hex(palette.ink),
      dayMid = hex(palette.blueMid),
      dayOuter = hex(palette.blueLight);
    // this track's shade: a golden-ratio step per flower spreads the shades evenly, in [-0.5, 0.5)
    const tint = ((fi * 0.618034) % 1) - 0.5;
    for (const c of [dayMid, dayOuter, nightMid, nightOuter])
      c.offsetHSL(tint * TRACK_TINT.hue, 0, tint * TRACK_TINT.lightness);
    const color = new THREE.Color();
    const swirl = 0.13;
    const { petalPositions, petalColorsDay, petalColorsNight } = reuse(
      "petals",
      fi,
      0,
      () => {
        const petalPositions: number[] = [],
          petalColorsDay: number[] = [],
          petalColorsNight: number[] = [];
        const strandCount =
            PETAL.strandsBase + Math.round(radius * PETAL.strandsPerRadius),
          strandSteps = 14;
        for (let k = 0; k < strandCount; k++) {
          const startAngle =
            (k / strandCount) * Math.PI * 2 + randomBetween(-0.01, 0.01);
          let prev: Vec3 | null = null,
            prevDay: Vec3 | null = null,
            prevNight: Vec3 | null = null;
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
            const dayR = color.r,
              dayG = color.g,
              dayB = color.b;
            if (u < 0.5) color.copy(nightInner).lerp(nightMid, u * 2);
            else color.copy(nightMid).lerp(nightOuter, (u - 0.5) * 2);
            if (prev && prevDay && prevNight) {
              petalPositions.push(...prev, ...p);
              petalColorsDay.push(...prevDay, dayR, dayG, dayB);
              petalColorsNight.push(...prevNight, color.r, color.g, color.b);
            }
            prev = p;
            prevDay = [dayR, dayG, dayB];
            prevNight = [color.r, color.g, color.b];
          }
        }
        return { petalPositions, petalColorsDay, petalColorsNight };
      },
    );

    // filaments: one hair-thin strand per tip (person), arcing from the center out toward the rim, with an anther dot on each tip.
    // They follow the cup's shape: bowing toward the middle of each lobe like the petal strands, reaching further
    // (and higher) under a lobe than in the notch between two, so the tips trace the five-lobed outline
    const { filamentPositions, filamentColors, tipPositions } = reuse(
      "filaments",
      fi,
      tipCount,
      () => {
        const filamentPositions: number[] = [],
          filamentColors: number[] = [],
          tipPositions: number[] = [];
        const filamentBase = hex(palette.ink),
          filamentTip = hex(palette.blueWhite),
          filamentColor = new THREE.Color();
        for (let k = 0; k < tipCount; k++) {
          const angle = rotation + ((k + 0.5) / tipCount) * Math.PI * 2;
          let prev: Vec3 | null = null,
            prevColor: Vec3 | null = null;
          for (let q = 0; q <= FILAMENT_STEPS; q++) {
            // lengths vary a little (golden-ratio steps), so on busy flowers the tips spread out instead of forming one ring
            const reach =
              tipCount > 24 ? 0.72 + 0.25 * ((k * 0.618034) % 1) : 0.97;
            const u = q / FILAMENT_STEPS,
              ph =
                angle -
                swirl * Math.sin(LOBES * (angle - rotation)) * Math.pow(u, 1.4);
            const lb = Math.cos(LOBES * (ph - rotation)),
              rr =
                radius * reach * u * (1 - 0.1 * u * u) * (1 + 0.1 * lb * u * u);
            const x = center.x + Math.cos(ph) * rr,
              z = center.z + Math.sin(ph) * rr;
            const y =
              center.y +
              cupHeight * 0.9 * Math.pow(u, 1.7) * (1 + 0.14 * lb * u * u) +
              radius * 0.22 * Math.sin(Math.PI * u);
            filamentColor.copy(filamentTip).lerp(filamentBase, 0.35 + 0.6 * u);
            if (prev && prevColor) {
              filamentPositions.push(...prev, x, y, z);
              filamentColors.push(
                ...prevColor,
                filamentColor.r,
                filamentColor.g,
                filamentColor.b,
              );
            }
            prev = [x, y, z];
            prevColor = [filamentColor.r, filamentColor.g, filamentColor.b];
            if (q === FILAMENT_STEPS) tipPositions.push(x, y, z);
          }
        }
        return { filamentPositions, filamentColors, tipPositions };
      },
    );
    const filamentGeometry = new THREE.BufferGeometry();
    filamentGeometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(filamentPositions, 3),
    );
    filamentGeometry.setAttribute(
      "color",
      new THREE.Float32BufferAttribute(filamentColors, 3),
    );
    const filamentMaterial = new THREE.LineBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
    });
    const filaments = new THREE.LineSegments(
      filamentGeometry,
      filamentMaterial,
    );
    filaments.renderOrder = 3;
    scene.add(filaments);

    // pistil: a small flower-shaped disc at the center of the bowl, darker in the middle
    const pistilRadius = radius * CENTRE.discRatio,
      PISTIL_SEGMENTS = 60,
      PISTIL_RINGS = 5;
    const pistilPositions: number[] = [],
      pistilColorsDay: number[] = [],
      pistilColorsNight: number[] = [],
      pistilIndices: number[] = [];
    const pistilCenterDay = hex(palette.ink),
      pistilEdgeDay = hex(palette.blueMist),
      pistilCenterNight = hex(palette.blueDeep),
      pistilEdgeNight = hex(palette.white);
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
        pistilColor.copy(pistilCenterNight).lerp(pistilEdgeNight, t2);
        pistilColorsNight.push(pistilColor.r, pistilColor.g, pistilColor.b);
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

    // pockets: mountain laurel's ring of ten small dark hollows, two per lobe, partway up the cup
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

    // anthers: one dot on the tip of each filament
    const antherGeometry = new THREE.BufferGeometry();
    antherGeometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(tipPositions, 3),
    );
    // smaller when there are many tips, so neighbouring anthers don't merge into a solid ring
    const antherSize = Math.max(
      0.16,
      Math.min(0.55, ((2 * Math.PI * radius) / Math.max(1, tipCount)) * 0.6),
    );
    const antherMaterial = new THREE.PointsMaterial({
      color: hex(palette.ink),
      size: antherSize,
      map: dotTex,
      alphaTest: 0.4,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    const anthers = new THREE.Points(antherGeometry, antherMaterial);
    anthers.renderOrder = 4;
    scene.add(anthers);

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

    // cup: the petal surface itself, the same shape as the strands, shaded dark in the middle to light at the rim
    const { cupPositions, cupColorsDay, cupColorsNight, cupIndices } = reuse(
      "cup",
      fi,
      0,
      () => {
        const CUP_SEGMENTS = 120,
          CUP_RINGS = 12;
        const cupPositions: number[] = [],
          cupColorsDay: number[] = [],
          cupColorsNight: number[] = [],
          cupIndices: number[] = [];
        for (let a = 0; a <= CUP_SEGMENTS; a++) {
          const ph = (a / CUP_SEGMENTS) * Math.PI * 2;
          for (let b = 0; b <= CUP_RINGS; b++) {
            const t = b / CUP_RINGS;
            cupPositions.push(...cupPoint(ph, t));
            if (t < 0.5) color.copy(dayInner).lerp(dayMid, t * 2);
            else color.copy(dayMid).lerp(dayOuter, (t - 0.5) * 2);
            cupColorsDay.push(color.r, color.g, color.b);
            if (t < 0.5) color.copy(nightInner).lerp(nightMid, t * 2);
            else color.copy(nightMid).lerp(nightOuter, (t - 0.5) * 2);
            cupColorsNight.push(color.r, color.g, color.b);
          }
        }
        for (let a = 0; a < CUP_SEGMENTS; a++) {
          for (let b = 0; b < CUP_RINGS; b++) {
            const p = a * (CUP_RINGS + 1) + b,
              q = p + CUP_RINGS + 1;
            cupIndices.push(p, q, p + 1, q, q + 1, p + 1);
          }
        }
        return { cupPositions, cupColorsDay, cupColorsNight, cupIndices };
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

    // tip markers (the click targets), only visible while this flower is focused. Ink like the
    // anthers, so gold is kept for the highlighted tips (setHighlights)
    const tipGeometry = new THREE.BufferGeometry();
    tipGeometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(tipPositions, 3),
    );
    const tipMaterial = new THREE.PointsMaterial({
      color: hex(palette.ink),
      map: dotTex,
      alphaTest: 0.4,
      size: tipCount > 24 ? antherSize : Math.max(antherSize, 0.3),
      transparent: true,
      opacity: Math.max(
        0.35,
        Math.min(0.9, Math.sqrt(40 / Math.max(1, tipCount))),
      ),
      sizeAttenuation: true,
    });
    const tipMarkers = new THREE.Points(tipGeometry, tipMaterial);
    tipMarkers.visible = false;
    tipMarkers.renderOrder = 5;
    scene.add(tipMarkers);

    // this flower's bridge: to the hub's edge, or to the rim of the flower it links to (see layoutFlowers)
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
      tipPositions,
      highlight: null,
      antherSize,
      density: Math.min(1, Math.sqrt(40 / Math.max(1, tipCount))),
      petalMaterial,
      cupMaterial,
      cupGeometry,
      cupColorsDay,
      cupColorsNight,
      detail: { opacity: 0 },
      filamentMaterial,
      antherMaterial,
      pistilMaterial,
      pocketMaterial,
      bridgeMaterial,
      fade,
      petalGeometry,
      pistilGeometry,
      petalColorsDay,
      petalColorsNight,
      pistilColorsDay,
      pistilColorsNight,
      baseOpacity,
      tipMarkers,
      hitSphere: new THREE.Sphere(center.clone(), radius),
    });
  });

  const rivers = addRivers(scene, palette);

  // center: a small solid disc in the bridge color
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

  /* ---------- orbit state ---------- */
  /** Camera orbit: current values ease toward orbitTarget every frame. */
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
  // camera distances that fit whatever the container shape is: the whole scatter on the narrow side, or one flower when focused
  const HALF_FOV_TAN = Math.tan((22.5 * Math.PI) / 180);
  const overviewDistance = () =>
    Math.max(
      30,
      sceneExtent /
        (FRAME_FILL * HALF_FOV_TAN * Math.min(1, viewWidth() / viewHeight())),
    );
  // How far out the camera sits when a flower is opened. Higher = more zoomed out; leaves room
  // for the title/description at the top and the buttons at the bottom so the tip labels don't overlap them.
  const FOCUS_ZOOM = 2.2;
  const focusDistance = (c: FlowerMesh) =>
    (c.radius * FOCUS_ZOOM) /
    (HALF_FOV_TAN * Math.min(1, viewWidth() / viewHeight()));
  const maxDistance = () => Math.max(200, orbitHome.distance * 2);
  orbit.distance =
    orbitTarget.distance =
    orbitHome.distance =
      overviewDistance();
  /** The far edge of what the camera draws: past the furthest zoom-out distance, plus the whole map. */
  const fitFarPlane = () => {
    camera.far = Math.max(500, maxDistance() + sceneExtent * 2);
    camera.updateProjectionMatrix();
  };
  fitFarPlane();
  orbit.phi = orbitTarget.phi = orbitHome.phi = 0.001;

  let playing = true,
    focusIndex = -1,
    hoverIndex = -1,
    dragDistance = 0;
  let mode3d = false,
    flattenTarget = 0.02,
    flatten = 0.02,
    flattenDirty = true;
  /** `angle`: the pointer's angle around the view's centre (2D view only), so the map turns with it */
  let drag: { x: number; y: number; angle: number | null } | null = null;
  /** Spin speed of the drag (radians per ms), for the glide after letting go */
  let dragVelocity = 0,
    lastDragTime = 0;
  let pinchDistance = 0;
  let labelEls: Array<HTMLElement | null> = [];
  /** Tips that have a dot or a label element, in order (see updateLabels) */
  let placedTips: number[] = [];
  let dotEls: Array<HTMLElement | null> = [];
  /** Something changed that the frame loop can't see (colours, labels): draw the next frame */
  let dirty = true;
  let hidden = false;
  scene.scale.y = flatten;

  const raycaster = new THREE.Raycaster();
  const mouse = new THREE.Vector2(-2, -2);
  const pointers = new Map<number, { x: number; y: number }>();
  const hitPoint = new THREE.Vector3();

  const setPlaying = (b: boolean) => {
    playing = b;
    callbacks.onPlayingChange(b);
  };
  const selectTip = (j: number) => callbacks.onTipChange(j);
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

  const openFlower = (i: number) => {
    const c = flowers[i];
    if (!c) return;
    focusIndex = i;
    Object.assign(orbitTarget, {
      targetX: c.center.x,
      targetY: c.center.y + c.radius * 0.3,
      targetZ: c.center.z,
      distance: focusDistance(c),
      phi: mode3d ? 0.55 : 0.001,
    });
    setPlaying(false);
    flowers.forEach((k, j) => {
      k.tipMarkers.visible = j === i;
    });
    setHover(-1);
    selectTip(-1);
    callbacks.onFocusChange(i);
  };
  const showAll = () => {
    focusIndex = -1;
    setTipHover(-1);
    // Back to the overview, keeping the current rotation angle.
    Object.assign(orbitTarget, orbitHome, { theta: orbitTarget.theta });
    flowers.forEach((k) => {
      k.tipMarkers.visible = false;
    });
    setPlaying(true);
    selectTip(-1);
    callbacks.onFocusChange(-1);
  };

  const setNight = (on: boolean) => {
    flowers.forEach((k) => {
      (
        k.petalGeometry.getAttribute("color") as THREE.BufferAttribute
      ).array.set(on ? k.petalColorsNight : k.petalColorsDay);
      k.petalGeometry.getAttribute("color").needsUpdate = true;
      (
        k.pistilGeometry.getAttribute("color") as THREE.BufferAttribute
      ).array.set(on ? k.pistilColorsNight : k.pistilColorsDay);
      k.pistilGeometry.getAttribute("color").needsUpdate = true;
      (k.cupGeometry.getAttribute("color") as THREE.BufferAttribute).array.set(
        on ? k.cupColorsNight : k.cupColorsDay,
      );
      k.cupGeometry.getAttribute("color").needsUpdate = true;
      k.antherMaterial.color.copy(hex(on ? palette.blueMist : palette.ink));
      k.pocketMaterial.color.copy(hex(on ? palette.blueMist : palette.ink));
      (k.tipMarkers.material as THREE.PointsMaterial).color.copy(
        hex(on ? palette.blueMist : palette.ink),
      );
    });
    rivers.set(on);
    dirty = true;
  };
  const setMode3d = (on: boolean) => {
    mode3d = on;
    flattenTarget = on ? 1 : 0.02;
    orbitHome.phi = on ? 1.15 : 0.001;
    orbitTarget.phi = focusIndex < 0 ? orbitHome.phi : on ? 0.55 : 0.001;
  };

  /** Gold dots on the given tips (your matches), drawn over the flower in every view. The filaments
      keep their normal colour. */
  const setHighlights = (
    tipsByFlower: ReadonlyArray<ReadonlyArray<number>>,
  ) => {
    flowers.forEach((k, i) => {
      if (k.highlight) {
        scene.remove(k.highlight.anthers);
        k.highlight.anthers.geometry.dispose();
        (k.highlight.anthers.material as THREE.Material).dispose();
        k.highlight = null;
      }
      const tips = tipsByFlower[i] ?? [];
      if (!tips.length) return;
      const antherPositions: number[] = [];
      for (const j of tips) {
        if (j < 0 || j >= k.tips.length) continue;
        antherPositions.push(...k.tipPositions.slice(j * 3, j * 3 + 3));
      }
      const antherGeometry = new THREE.BufferGeometry();
      antherGeometry.setAttribute(
        "position",
        new THREE.Float32BufferAttribute(antherPositions, 3),
      );
      const anthers = new THREE.Points(
        antherGeometry,
        new THREE.PointsMaterial({
          color: hex(palette.tip),
          size: Math.max(k.antherSize * 1.4, 0.35),
          map: dotTex,
          alphaTest: 0.4,
          transparent: true,
          opacity: k.fade.opacity,
          depthWrite: false,
        }),
      );
      anthers.renderOrder = 5;
      scene.add(anthers);
      k.highlight = { anthers };
    });
    dirty = true;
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

  /** Label sizes, measured once (and again if the text changes) to avoid layout work every frame. */
  const LABEL_GAP = 8;
  const labelSizes = new WeakMap<
    HTMLElement,
    { w: number; h: number; text: string }
  >();
  const labelSize = (el: HTMLElement) => {
    const text = el.textContent ?? "";
    let size = labelSizes.get(el);
    if (!size || size.text !== text || size.w === 0) {
      size = { w: el.offsetWidth, h: el.offsetHeight, text };
      labelSizes.set(el, size);
    }
    return size;
  };

  /** Project the focused flower's tips to the screen: a dot on every tip, and a label just outside
      the flower for the shown ones (hovered, focused or selected). */
  const tipOnScreen = new THREE.Vector3(),
    centerOnScreen = new THREE.Vector3();
  const updateLabels = () => {
    const k = flowers[focusIndex];
    if (!k) return;
    const w = viewWidth(),
      h = viewHeight();
    centerOnScreen.copy(k.center);
    centerOnScreen.y *= flatten;
    centerOnScreen.project(camera);
    const cx = (centerOnScreen.x * 0.5 + 0.5) * w,
      cy = (-centerOnScreen.y * 0.5 + 0.5) * h;
    // Labels already placed this frame, so later ones can steer clear of them
    const placed: { l: number; r: number; t: number; b: number }[] = [];
    // Only the tips that have a dot or label element (hovered, selected, matched), not every
    // person on the flower, to avoid updating thousands of elements each frame.
    for (const j of placedTips) {
      if (j >= k.tips.length) continue;
      const el = labelEls[j],
        dot = dotEls[j];
      tipOnScreen
        .set(
          k.tipPositions[j * 3],
          k.tipPositions[j * 3 + 1] * flatten,
          k.tipPositions[j * 3 + 2],
        )
        .project(camera);
      const behind = tipOnScreen.z > 1;
      const x = (tipOnScreen.x * 0.5 + 0.5) * w,
        y = (-tipOnScreen.y * 0.5 + 0.5) * h;
      if (dot) {
        dot.style.display = behind ? "none" : "block";
        if (!behind) dot.style.translate = `${x}px ${y}px`;
      }
      if (!el) continue;
      if (behind || !el.classList.contains("is-shown")) {
        el.style.display = "none";
        continue;
      }
      const dx = x - cx,
        dy = y - cy,
        m = Math.hypot(dx, dy) || 1;
      const ux = dx / m,
        uy = dy / m;
      el.style.display = "block";
      const size = labelSize(el);
      // Start just outside the tip (allowing for the label's own width/height in that direction),
      // then slide further out along the same line until it no longer overlaps a placed label.
      let off =
        LABEL_GAP + Math.abs(ux) * (size.w / 2) + Math.abs(uy) * (size.h / 2);
      let lx = x + ux * off,
        ly = y + uy * off;
      let box = { l: 0, r: 0, t: 0, b: 0 };
      for (let tries = 0; tries < 80; tries++) {
        lx = x + ux * off;
        ly = y + uy * off;
        box = {
          l: lx - size.w / 2 - 3,
          r: lx + size.w / 2 + 3,
          t: ly - size.h / 2 - 3,
          b: ly + size.h / 2 + 3,
        };
        if (
          !placed.some(
            (p) => box.l < p.r && p.l < box.r && box.t < p.b && p.t < box.b,
          )
        )
          break;
        off += 4;
      }
      placed.push(box);
      // `translate` (not left/top) so moving the labels every frame doesn't trigger layout
      el.style.translate = `${lx}px ${ly}px`;
    }
  };

  const tipsWithElements = () => {
    const out: number[] = [];
    for (let j = 0; j < Math.max(labelEls.length, dotEls.length); j++)
      if (labelEls[j] || dotEls[j]) out.push(j);
    return out;
  };

  /** The orbit centre on screen, relative to the canvas, for turning the 2D map around it */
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
    // Too close to the centre, the angle swings wildly with tiny moves
    return Math.hypot(dx, dy) < 24 ? null : Math.atan2(dy, dx);
  };

  /* ---------- pointer input ---------- */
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
  /** Person under the pointer on the open flower (picked against the tips the scene draws,
      so the page doesn't need an element per person to know what's hovered) */
  let tipHover = -1;
  const setTipHover = (j: number) => {
    if (j === tipHover) return;
    tipHover = j;
    callbacks.onTipHoverChange?.(j);
  };
  const pickTip = (e: PointerEvent) => {
    const k = flowers[focusIndex];
    if (!k || drag || pointers.size > 1) return setTipHover(-1);
    (raycaster.params.Points as { threshold: number }).threshold =
      e.pointerType === "touch" ? 0.7 : 0.25;
    raycaster.setFromCamera(mouse, camera);
    const h = raycaster.intersectObject(k.tipMarkers)[0];
    const j = h && h.index !== undefined ? h.index : -1;
    setTipHover(j);
    canvas.style.cursor = j >= 0 ? "pointer" : "grab";
  };
  canvas.addEventListener(
    "pointerleave",
    () => {
      mouse.set(-2, -2);
      setTipHover(-1);
    },
    listenerOptions,
  );
  canvas.addEventListener(
    "pointercancel",
    (e) => {
      pointers.delete(e.pointerId);
      drag = null;
      pinchDistance = 0;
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
        angle: mode3d ? null : pointerAngle(e),
      };
      dragDistance = 0;
      dragVelocity = 0;
      lastDragTime = e.timeStamp;
      // Grab the map where it is right now (not where it was still easing to)
      orbitTarget.theta = orbit.theta;
      canvas.setPointerCapture(e.pointerId);
    },
    listenerOptions,
  );
  canvas.addEventListener(
    "pointermove",
    (e) => {
      setMouse(e);
      if (focusIndex >= 0 && e.pointerType !== "touch") pickTip(e);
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
        dragDistance += 10;
        return;
      }
      if (drag) {
        const dx = e.clientX - drag.x,
          dy = e.clientY - drag.y;
        dragDistance += Math.abs(dx) + Math.abs(dy);
        let turn = 0;
        let angle: number | null = null;
        if (mode3d) {
          // Tilted view: sideways drag orbits (the near side follows the pointer), up/down tilts
          turn = -dx * 0.006;
          orbitTarget.phi = Math.min(
            2.6,
            Math.max(0.25, orbitTarget.phi - dy * 0.006),
          );
        } else {
          // Top-down view: turn the map by how far the pointer went around the centre, so the
          // spot you grabbed stays under the pointer (clockwise on screen = theta going up)
          angle = pointerAngle(e);
          if (angle !== null && drag.angle !== null) {
            turn = angle - drag.angle;
            if (turn > Math.PI) turn -= 2 * Math.PI;
            else if (turn < -Math.PI) turn += 2 * Math.PI;
          }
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
      // Let go mid-spin: carry on at the same speed and ease to a stop. The camera closes 8% of the
      // gap per 60fps frame, so a gap of (speed per frame / 0.08) starts it at exactly that speed.
      if (drag && !reducedMotion && e.timeStamp - lastDragTime < 60) {
        const glide = (dragVelocity * (1000 / 60)) / 0.08;
        orbitTarget.theta += Math.max(-1.5, Math.min(1.5, glide));
      }
      drag = null;
      pointers.delete(e.pointerId);
      pinchDistance = 0;
      if (dragDistance > 5) return;
      setMouse(e);
      raycaster.setFromCamera(mouse, camera);
      if (focusIndex < 0) {
        const picked = pickFlower();
        if (picked >= 0) openFlower(picked);
      } else {
        (raycaster.params.Points as { threshold: number }).threshold =
          e.pointerType === "touch" ? 0.7 : 0.25;
        const h = raycaster.intersectObject(flowers[focusIndex].tipMarkers)[0];
        selectTip(h && h.index !== undefined ? h.index : -1);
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

  /* ---------- render loop ---------- */
  let frameId = 0,
    lastTime = 0;
  // The easing amounts below were tuned at 60fps ("close 8% of the gap each frame"). They're
  // scaled by the real time since the last frame, so motion runs at the same speed on a 120Hz
  // screen or when frames drop. `frames` is that time in 60fps frames (capped, so coming back
  // to a background tab doesn't jump).
  const approach = (perFrame: number, frames: number) =>
    1 - Math.pow(1 - perFrame, frames);
  const frame = (now: number) => {
    // Also clamped at 0, since after a long task (like building the scene) Chrome can give a
    // frame a timestamp earlier than the last one.
    const frames = lastTime
      ? Math.max(0, Math.min((now - lastTime) / (1000 / 60), 4))
      : 1;
    lastTime = Math.max(lastTime, now);
    frameId = requestAnimationFrame(frame);
    // Hidden (phones while a panel is open, or List view): don't draw at all
    if (host.clientWidth === 0 || hidden) return;
    const move = reducedMotion ? 1 : approach(0.08, frames); // camera + 2D/3D: jump when reduced
    const fade = approach(0.15, frames);
    if (playing && !drag && !reducedMotion)
      orbitTarget.theta += 0.0005 * frames;
    // Nothing is moving and nothing changed: skip the frame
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
      // While dragging, the rotation follows the pointer directly instead of easing behind it
      const follow = drag && (key === "theta" || key === "phi") ? 1 : move;
      // "Arrived" once the rest of the move is too small to see (an angle under ~0.006°, a distance
      // under 0.001 units), so the loop goes idle instead of easing invisibly for seconds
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
      // hovering leaves the hovered flower exactly as it is; only the others fade back
      else if (hoverIndex >= 0)
        o = i === hoverIndex ? k.baseOpacity : k.baseOpacity * 0.08;
      const fadeTarget = Math.min(1, o / k.baseOpacity) * 0.95;
      // filaments only show on the open flower (not on hover, so hovering doesn't change how a flower looks)
      const detailTarget = i === focusIndex ? fadeTarget : 0;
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
        Math.abs(detailTarget - k.detail.opacity) < 0.001 &&
        k.bridgeMaterial.opacity === bridge
      ) {
        k.petalMaterial.opacity = o;
        k.fade.opacity = fadeTarget;
        k.detail.opacity = detailTarget;
      } else {
        moving = true;
        k.petalMaterial.opacity += (o - k.petalMaterial.opacity) * fade;
        k.fade.opacity += (fadeTarget - k.fade.opacity) * fade;
        k.detail.opacity += (detailTarget - k.detail.opacity) * fade;
      }
      k.cupMaterial.opacity = k.petalMaterial.opacity * PETAL.cupOpacity;
      k.filamentMaterial.opacity = k.detail.opacity * k.density;
      if (k.highlight) {
        (k.highlight.anthers.material as THREE.PointsMaterial).opacity =
          k.fade.opacity;
      }
      k.antherMaterial.opacity =
        ((0.85 * k.detail.opacity) / 0.95) * Math.max(0.5, k.density);
      k.pistilMaterial.opacity = k.fade.opacity;
      k.pocketMaterial.opacity = (0.8 * k.fade.opacity) / 0.95;
      k.bridgeMaterial.opacity = bridge;
    });
    if (!moving) return;
    dirty = false;
    if (focusIndex >= 0) updateLabels();
    renderer.render(scene, camera);
  };
  frameId = requestAnimationFrame(frame);

  return {
    openFlower,
    showAll,
    selectTip,
    setHighlights,
    setPlaying,
    setNight,
    setMode3d,
    setLabelElements(els) {
      labelEls = els;
      placedTips = tipsWithElements();
      dirty = true;
    },
    setDotElements(els) {
      dotEls = els;
      placedTips = tipsWithElements();
      dirty = true;
    },
    invalidate() {
      dirty = true;
    },
    setHidden(h) {
      hidden = h;
      dirty = true;
    },
    resize() {
      dirty = true;
      renderer.setSize(viewWidth(), viewHeight(), false);
      camera.aspect = viewWidth() / viewHeight();
      camera.updateProjectionMatrix();
      orbitHome.distance = overviewDistance();
      fitFarPlane();
      orbitTarget.distance =
        focusIndex < 0
          ? orbitHome.distance
          : focusDistance(flowers[focusIndex]);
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
      // the renderer and its canvas are kept for the next scene (see sharedRenderer)
    },
  };
}
