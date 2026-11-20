// three.js code to create the home page animation  
import * as THREE from 'three';

export interface LocationCount {
  room: string;
  n: number;
}
export interface Group {
  name: string;
  locs: LocationCount[];
  count: number;
}

export interface SceneCallbacks {
  /** Flower being viewed up close, or -1 for the overview. */
  onFocusChange(index: number): void;
  /** Selected tip (location) on the focused flower, or -1. */
  onTipChange(index: number): void;
  /** Flower under the pointer in the overview, or -1. */
  onHoverChange(index: number): void;
  onPlayingChange(playing: boolean): void;
}

export interface RadialScene {
  enter(index: number): void;
  leave(): void;
  selectTip(index: number): void;
  setPlaying(playing: boolean): void;
  setNight(night: boolean): void;
  setMode3d(on: boolean): void;
  /** DOM nodes for the location labels, in tip order. The engine positions them every frame. */
  setLabelElements(els: Array<HTMLElement | null>): void;
  resize(): void;
  dispose(): void;
}

type Vec3 = [number, number, number];
type XZ = { x: number; z: number };

interface Cluster extends Group {
  R: number;
  c: THREE.Vector3;
  off: number;
  tips: number[]; // xyz of each tip, in location order
  lm: THREE.LineBasicMaterial;
  sm: THREE.LineBasicMaterial;
  pkm: THREE.PointsMaterial;
  pm: THREE.MeshBasicMaterial;
  em: THREE.LineBasicMaterial;
  fm: { opacity: number };
  lg: THREE.BufferGeometry;
  pg: THREE.BufferGeometry;
  cols: number[];
  colsN: number[];
  pca: number[];
  pcaN: number[];
  base: number;
  rimPts: THREE.Points;
  hit: THREE.Sphere;
}

/** Raw (un-converted) color. The renderer is set to linear output so colors match the original r128 look. */
const hex = (h: number) => new THREE.Color().setHex(h, THREE.LinearSRGBColorSpace);

const INK = 0x294270;
const CR = 0.6; // radius of the center disc; hub bridges start on its edge
const SCAT = 2.2; // minimum gap between flowers

// Pittsburgh's three rivers, traced from a map ([x, y] in map units)
const RIVERS: Record<'ohio' | 'allegheny' | 'mon', Array<[number, number]>> = {
  ohio: [[345, 330], [325, 310], [300, 285], [262, 280], [238, 255], [210, 215], [205, 180], [185, 140], [150, 145], [125, 170], [100, 190], [70, 180], [50, 160], [0, 180], [-60, 200]],
  allegheny: [[345, 330], [370, 305], [400, 298], [438, 295], [445, 262], [490, 255], [492, 232], [535, 200], [530, 150], [560, 130], [600, 120], [625, 95], [635, 50], [630, 15], [655, -40]],
  mon: [[345, 330], [405, 350], [440, 380], [455, 392], [415, 420], [410, 455], [365, 485], [380, 520], [430, 535], [430, 560], [410, 570], [440, 640]],
};

/* ---------- layout ---------- */

function segDist(p: XZ, q: XZ, o: XZ): number {
  const dx = q.x - p.x, dz = q.z - p.z, l2 = dx * dx + dz * dz;
  const t = l2 ? Math.max(0, Math.min(1, ((o.x - p.x) * dx + (o.z - p.z) * dz) / l2)) : 0;
  return Math.hypot(p.x + dx * t - o.x, p.z + dz * t - o.z);
}

/** Seeded search for a loose scatter: flowers keep SCAT apart, and every hub bridge runs clear of every flower it is not attached to. */
function layoutFlowers(RR: number[]): THREE.Vector3[] {
  let sd = 7;
  const rn = () => {
    sd = (sd + 0x6d2b79f5) | 0;
    let t = Math.imul(sd ^ (sd >>> 15), 1 | sd);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const hubP = (p: XZ): XZ => {
    const d = Math.hypot(p.x, p.z) || 1;
    return { x: (p.x / d) * CR, z: (p.z / d) * CR };
  };
  const ok = (L: THREE.Vector3[]) =>
    L.every((p, i) => {
      const h = hubP(p);
      return (
        Math.hypot(p.x, p.z) >= RR[i] + 2.8 &&
        L.every((o, m) => m === i || (Math.hypot(p.x - o.x, p.z - o.z) >= RR[i] + RR[m] + SCAT && segDist(h, p, o) >= RR[m] * 1.12 + 0.3))
      );
    });
  const gen = (r: number) =>
    RR.map((_, i) => {
      const a = rn() * Math.PI * 2, d = Math.max(RR[i] + 2.8, r * (0.4 + rn()));
      return new THREE.Vector3(Math.cos(a) * d, 0, Math.sin(a) * d);
    });

  let found: THREE.Vector3[] | null = null;
  for (let r = 16; r < 200 && !found; r += 0.5) {
    for (let k = 0; k < 3000 && !found; k++) {
      const c = gen(r);
      if (ok(c)) found = c;
    }
  }
  if (!found) return gen(60);
  const L = found;
  // tighten: pull each flower toward the hub, and nudge it sideways, while everything stays valid
  for (let it = 0; it < 150; it++) {
    for (let i = 0; i < L.length; i++) {
      const o = L[i].clone(), a = rn() * Math.PI * 2, s = 0.9 + rn() * 0.1;
      L[i].set((o.x + Math.cos(a) * 0.6 * rn()) * s, 0, (o.z + Math.sin(a) * 0.6 * rn()) * s);
      if (!ok(L)) L[i].copy(o);
    }
  }
  return L;
}

/* ---------- bridges ---------- */

/** Suspension bridge: straight deck from rim to rim, arched cable, vertical hangers. */
function bridge(a: THREE.Vector3, b: THREE.Vector3): THREE.BufferGeometry {
  const p: number[] = [], N = 24, lift = Math.min(5, 1.2 + a.distanceTo(b) * 0.12), up = new THREE.Vector3(0, 1, 0);
  let pd = a.clone(), pc = a.clone();
  for (let s = 1; s <= N; s++) {
    const t = s / N, d = a.clone().lerp(b, t), cb = d.clone().addScaledVector(up, lift * 4 * t * (1 - t));
    p.push(pd.x, pd.y, pd.z, d.x, d.y, d.z, pc.x, pc.y, pc.z, cb.x, cb.y, cb.z);
    if (s % 2 === 0 && s < N) p.push(d.x, d.y, d.z, cb.x, cb.y, cb.z);
    pd = d;
    pc = cb;
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
}

/** Bridges land on the outer edge of a flower, at the height of its rim, so they meet the petals instead of hanging below them. */
function anchor(c: THREE.Vector3, R: number, off: number, toward: THREE.Vector3): THREE.Vector3 {
  const d = toward.clone().sub(c);
  d.y = 0;
  d.normalize();
  const u = Math.atan2(d.z, d.x) - off, lb = Math.cos(5 * u), cr = Math.cos(20 * u), r = R * (1 + 0.1 * lb) * 1.02, p = c.clone();
  p.x += d.x * r;
  p.z += d.z * r;
  p.y = c.y + R * 0.55 * (1 + 0.14 * lb + 0.05 * cr);
  return p;
}

/* ---------- rivers ---------- */

/** Rivers are drawn from a distance map (distance to the nearest river line for every ground point), so the three merge into
    one shape and stay sharp at any zoom. A shader paints the soft glow + core and fades it with distance from the center. */
function addRivers(scene: THREE.Scene) {
  const K = 0.11, SM = 10, Y = -1.5, N = 1024, HS = 42, MAXD = 6; // map units -> world units; the map covers +-HS world units at N x N
  const W3 = (x: number, y: number): [number, number] => [(x - 345) * K, (y - 330) * K];
  const sample = (p: Array<[number, number]>) => {
    const o = [W3(...p[0])];
    let cur = p[0];
    for (let i = 1; i < p.length - 1; i++) {
      const e: [number, number] = [(p[i][0] + p[i + 1][0]) / 2, (p[i][1] + p[i + 1][1]) / 2];
      for (let s = 1; s <= SM; s++) {
        const t = s / SM, u = 1 - t;
        o.push(W3(u * u * cur[0] + 2 * u * t * p[i][0] + t * t * e[0], u * u * cur[1] + 2 * u * t * p[i][1] + t * t * e[1]));
      }
      cur = e;
    }
    const l = p[p.length - 1];
    for (let s = 1; s <= 8; s++) {
      const t = s / 8;
      o.push(W3(cur[0] + (l[0] - cur[0]) * t, cur[1] + (l[1] - cur[1]) * t));
    }
    return o;
  };

  const field = new Float32Array(N * N).fill(MAXD), cell = (2 * HS) / N;
  const seg = (ax: number, az: number, bx: number, bz: number) => {
    const x0 = Math.max(0, Math.floor((Math.min(ax, bx) - MAXD + HS) / cell)), x1 = Math.min(N - 1, Math.ceil((Math.max(ax, bx) + MAXD + HS) / cell));
    const z0 = Math.max(0, Math.floor((Math.min(az, bz) - MAXD + HS) / cell)), z1 = Math.min(N - 1, Math.ceil((Math.max(az, bz) + MAXD + HS) / cell));
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
    for (let j = z0; j <= z1; j++) {
      const pz = -HS + (j + 0.5) * cell;
      for (let i = x0; i <= x1; i++) {
        const px = -HS + (i + 0.5) * cell;
        let t = ((px - ax) * dx + (pz - az) * dz) / l2;
        t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = px - ax - dx * t, ez = pz - az - dz * t, d = Math.sqrt(ex * ex + ez * ez), o = j * N + i;
        if (d < field[o]) field[o] = d;
      }
    }
  };
  Object.values(RIVERS).forEach((path) => {
    const pts = sample(path);
    for (let i = 0; i < pts.length - 1; i++) seg(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
  });
  const bytes = new Uint8Array(N * N);
  for (let i = 0; i < bytes.length; i++) bytes[i] = Math.round((field[i] / MAXD) * 255);

  const tex = new THREE.DataTexture(bytes, N, N, THREE.RedFormat, THREE.UnsignedByteType);
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.unpackAlignment = 1;
  tex.needsUpdate = true;

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: {
      uT: { value: tex },
      uG: { value: new THREE.Color(95 / 255, 127 / 255, 176 / 255) },
      uC: { value: new THREE.Color(41 / 255, 66 / 255, 112 / 255) },
    },
    vertexShader: 'varying vec2 vP;void main(){vP=position.xz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `uniform sampler2D uT;uniform vec3 uG,uC;varying vec2 vP;
      vec4 over(vec4 acc,vec3 c,float a){return vec4(c*a,a)+acc*(1.-a);}
      void main(){float d=texture2D(uT,(vP+${HS}.)/${2 * HS}.).r*${MAXD}.,fe=max(fwidth(d),.03);
        #define COV(h) (1.-smoothstep((h)-fe,(h),d))
        vec4 acc=vec4(0.);
        acc=over(acc,uG,.05*COV(5.28));acc=over(acc,uG,.06*COV(4.18));acc=over(acc,uG,.08*COV(3.19));acc=over(acc,uG,.10*COV(2.2));acc=over(acc,uC,.45*COV(.88));
        float r=length(vP),f=r<9.6?mix(1.,.8,r/9.6):r<22.4?mix(.8,.3,(r-9.6)/12.8):mix(.3,0.,clamp((r-22.4)/17.6,0.,1.));
        float al=acc.a*f;if(al<.002)discard;gl_FragColor=vec4(acc.rgb/max(acc.a,1e-4),al);}`,
  });
  const geo = new THREE.PlaneGeometry(2 * HS, 2 * HS);
  geo.rotateX(-Math.PI / 2);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -3;
  mesh.position.y = Y;
  scene.add(mesh);

  return {
    set(night: boolean) {
      (mat.uniforms.uG.value as THREE.Color).copy(hex(night ? 0x8fa8d4 : 0x5f7fb0));
      (mat.uniforms.uC.value as THREE.Color).copy(hex(night ? 0xaec4e8 : 0x294270));
    },
    dispose() {
      tex.dispose();
    },
  };
}

/* ---------- engine ---------- */

export function createRadialScene(host: HTMLElement, groups: Group[], cb: SceneCallbacks): RadialScene {
  const vw = () => Math.max(1, host.clientWidth);
  const vh = () => Math.max(1, host.clientHeight);
  const coarse = window.matchMedia('(pointer:coarse)').matches;
  const reduce = window.matchMedia('(prefers-reduced-motion:reduce)').matches;

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.outputColorSpace = THREE.LinearSRGBColorSpace; // keep colors identical to the original (no sRGB conversion)
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, coarse ? 1.5 : 2));
  renderer.setSize(vw(), vh(), false); // CSS sizes the canvas
  const cv = renderer.domElement;
  cv.setAttribute('role', 'img');
  cv.setAttribute(
    'aria-label',
    'Interactive 3D visualization of conference tracks drawn as flowers. Flower size shows the number of sessions and each tip is a location. Use the search box to explore tracks and locations.',
  );
  host.appendChild(cv);

  const scene = new THREE.Scene();
  const cam = new THREE.PerspectiveCamera(45, vw() / vh(), 0.1, 500);
  const clusters: Cluster[] = [];
  const rnd = (a: number, b: number) => a + Math.random() * (b - a);

  const dotTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(32, 32, 30, 0, 7);
    g.fill();
    return new THREE.CanvasTexture(c);
  })();

  // flower area is proportional to the number of sessions
  const radius = (n: number) => Math.sqrt(n) * 1.05;
  const RR = groups.map((g) => radius(g.count));
  const LAY = layoutFlowers(RR);
  const EXT = Math.max(...LAY.map((v, i) => Math.hypot(v.x, v.z) + RR[i]), 1); // how far the scatter reaches, used to frame the camera
  const tmp = new THREE.Color();

  groups.forEach((g, gi) => {
    const R = RR[gi], c = LAY[gi].clone();
    // mountain laurel: shaded five-lobed cup with crimped rim, ribbon stamens, white pistil
    const P = g.locs.length, SEG = 28, L = 5, ht = R * 0.55, off = rnd(0, 6.28);
    const pos: number[] = [], cols: number[] = [], colsN: number[] = [], rim: number[] = [];
    const cp = (ph: number, t: number): Vec3 => {
      const u = ph - off, lb = Math.cos(L * u), cr = Math.cos(L * 4 * u);
      const r = R * t * (1 + 0.1 * lb * t * t), y = ht * Math.pow(t, 1.7) * (1 + 0.14 * lb * t * t + 0.05 * cr * t * t * t);
      return [c.x + Math.cos(ph) * r, c.y + y, c.z + Math.sin(ph) * r];
    };
    const cA = hex(0x294270), cC = hex(0xf4f8ff);
    const fm = { opacity: 0.95 }; // shared fade value for this flower's layers

    // strings: fine strands from the center out to the lobed rim, bowing toward the middle of each lobe
    const n1 = hex(0x294270), n2 = hex(0x5f7fb0), n3 = hex(0xaec4e8), g1 = hex(0x294270), g2 = hex(0x3f5f98), g3 = hex(0x8fa8d4);
    const sw = 0.13, NS = 300 + Math.round(R * 30), SG = 14;
    for (let k = 0; k < NS; k++) {
      const ph1 = (k / NS) * Math.PI * 2 + rnd(-0.01, 0.01);
      let prev: Vec3 | null = null, pcol: Vec3 | null = null, pcolN: Vec3 | null = null;
      for (let q = 0; q <= SG; q++) {
        const u = q / SG, ph = ph1 - sw * Math.sin(L * (ph1 - off)) * Math.pow(u, 1.4), p = cp(ph, u);
        if (u < 0.5) tmp.copy(g1).lerp(g2, u * 2);
        else tmp.copy(g2).lerp(g3, (u - 0.5) * 2);
        const dr = tmp.r, dg = tmp.g, db = tmp.b;
        if (u < 0.5) tmp.copy(n1).lerp(n2, u * 2);
        else tmp.copy(n2).lerp(n3, (u - 0.5) * 2);
        if (prev && pcol && pcolN) {
          pos.push(...prev, ...p);
          cols.push(...pcol, dr, dg, db);
          colsN.push(...pcolN, tmp.r, tmp.g, tmp.b);
        }
        prev = p;
        pcol = [dr, dg, db];
        pcolN = [tmp.r, tmp.g, tmp.b];
      }
    }

    // filaments: one hair-thin strand per LOCATION, arcing from the center to the rim, with an anther dot on each tip
    const sp: number[] = [], sc: number[] = [];
    for (let k = 0; k < P; k++) {
      const a0 = off + ((k + 0.5) / P) * Math.PI * 2;
      let prev: Vec3 | null = null, pcl: Vec3 | null = null;
      for (let q = 0; q <= SEG; q++) {
        const u = q / SEG, ph = a0 + 0.35 * u, rr = R * 0.97 * u * (1 - 0.1 * u * u);
        const x = c.x + Math.cos(ph) * rr, y = c.y + ht * 0.9 * Math.pow(u, 1.7) + R * 0.22 * Math.sin(Math.PI * u), z = c.z + Math.sin(ph) * rr;
        tmp.copy(cC).lerp(cA, 0.35 + 0.6 * u);
        if (prev && pcl) {
          sp.push(...prev, x, y, z);
          sc.push(...pcl, tmp.r, tmp.g, tmp.b);
        }
        prev = [x, y, z];
        pcl = [tmp.r, tmp.g, tmp.b];
        if (q === SEG) rim.push(x, y, z);
      }
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    sg.setAttribute('color', new THREE.Float32BufferAttribute(sc, 3));
    const sm = new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.95, depthWrite: false });
    const smm = new THREE.LineSegments(sg, sm);
    smm.renderOrder = 3;
    scene.add(smm);

    // pistil: a small flower-shaped disc at the center of the bowl, darker in the middle
    const pr = R * 0.17, PN = 60, PT = 5;
    const ppa: number[] = [], pca: number[] = [], pcaN: number[] = [], pix: number[] = [];
    const pdk = hex(0x294270), pwh = hex(0xdbe6f7), pdkN = hex(0x3d5c96), pwhN = hex(0xffffff);
    const pf = (ph: number) => pr * (1 + 0.14 * Math.cos(5 * (ph - off)));
    for (let a = 0; a <= PN; a++) {
      const ph = (a / PN) * Math.PI * 2;
      for (let b = 0; b <= PT; b++) {
        const t = b / PT, r = pf(ph) * t, t2 = Math.min(1, t / 0.85);
        ppa.push(c.x + Math.cos(ph) * r, c.y + R * 0.015, c.z + Math.sin(ph) * r);
        tmp.copy(pdk).lerp(pwh, t2);
        pca.push(tmp.r, tmp.g, tmp.b);
        tmp.copy(pdkN).lerp(pwhN, t2);
        pcaN.push(tmp.r, tmp.g, tmp.b);
      }
    }
    for (let a = 0; a < PN; a++) {
      for (let b = 0; b < PT; b++) {
        const p = a * (PT + 1) + b, q = p + PT + 1;
        pix.push(p, q, p + 1, q, q + 1, p + 1);
      }
    }
    const pg = new THREE.BufferGeometry();
    pg.setAttribute('position', new THREE.Float32BufferAttribute(ppa, 3));
    pg.setAttribute('color', new THREE.Float32BufferAttribute(pca, 3));
    pg.setIndex(pix);
    const pm = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, opacity: 1, side: THREE.DoubleSide, depthWrite: false });
    const pmm = new THREE.Mesh(pg, pm);
    pmm.renderOrder = 2;
    scene.add(pmm);

    // anthers: one dot on the tip of each filament
    const pkg = new THREE.BufferGeometry();
    pkg.setAttribute('position', new THREE.Float32BufferAttribute(rim, 3));
    const pkm = new THREE.PointsMaterial({ color: hex(INK), size: 0.55, map: dotTex, alphaTest: 0.4, transparent: true, opacity: 0.85, depthWrite: false });
    const pkp = new THREE.Points(pkg, pkm);
    pkp.renderOrder = 4;
    scene.add(pkp);

    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    lg.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    const base = 0.7;
    const lm = new THREE.LineBasicMaterial({ color: hex(0xffffff), vertexColors: true, transparent: true, opacity: base, depthWrite: false });
    const lines = new THREE.LineSegments(lg, lm);
    lines.renderOrder = 1;
    scene.add(lines);

    // gold tip markers, only visible (and clickable) while this flower is focused
    const rg = new THREE.BufferGeometry();
    rg.setAttribute('position', new THREE.Float32BufferAttribute(rim, 3));
    const rm = new THREE.PointsMaterial({ color: hex(0xffce00), map: dotTex, alphaTest: 0.4, size: 0.5, transparent: true, opacity: 0.9, sizeAttenuation: true });
    const rimPts = new THREE.Points(rg, rm);
    rimPts.visible = false;
    rimPts.renderOrder = 5;
    scene.add(rimPts);

    // hub dot + curved edge
    const ha = Math.atan2(c.z, c.x), h = new THREE.Vector3(Math.cos(ha) * CR, 0, Math.sin(ha) * CR);
    const em = new THREE.LineBasicMaterial({ color: hex(0xe39b00), transparent: true, opacity: 0.55 });
    scene.add(new THREE.LineSegments(bridge(h, anchor(c, R, off, h)), em));

    clusters.push({ ...g, R, c, off, tips: rim, lm, sm, pkm, pm, em, fm, lg, pg, cols, colsN, pca, pcaN, base, rimPts, hit: new THREE.Sphere(c.clone(), R) });
  });

  const rivers = addRivers(scene);

  // center: a small solid disc in the bridge color
  const deck = new THREE.CircleGeometry(CR, 64);
  deck.rotateX(-Math.PI / 2);
  scene.add(new THREE.Mesh(deck, new THREE.MeshBasicMaterial({ color: hex(0xe39b00), polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1, side: THREE.DoubleSide })));

  /* ---------- orbit state ---------- */
  const S = { th: 0.3, ph: 1.15, d: 62, tx: 0, ty: 0, tz: 0 };
  const T = { ...S }, home = { ...S };
  // camera distances that fit whatever the container shape is: the whole scatter on the narrow side, or one flower when focused
  const TAN = Math.tan((22.5 * Math.PI) / 180);
  const fitD = () => Math.max(30, (EXT * 0.9) / (TAN * Math.min(1, vw() / vh())));
  const focusD = (c: Cluster) => (c.R * 1.35) / (TAN * Math.min(1, vw() / vh()));
  const zmax = () => Math.max(200, home.d * 2);
  S.d = T.d = home.d = fitD();
  S.ph = T.ph = home.ph = 0.001;

  let playing = true, focus = -1, hover = -1, moved = 0;
  let mode3d = false, fyT = 0.02, fy = 0.02, flatDirty = true;
  let drag: { x: number; y: number } | null = null;
  let pinch = 0;
  let labelEls: Array<HTMLElement | null> = [];
  scene.scale.y = fy;

  const ray = new THREE.Raycaster();
  const mouse = new THREE.Vector2(-2, -2);
  const ptrs = new Map<number, { x: number; y: number }>();
  const P3 = new THREE.Vector3();

  const setPlaying = (b: boolean) => {
    playing = b;
    cb.onPlayingChange(b);
  };
  const selectTip = (j: number) => cb.onTipChange(j);
  const setHover = (i: number) => {
    if (i !== hover) {
      hover = i;
      cb.onHoverChange(i);
    }
  };

  const place = () => {
    const sy = scene.scale.y, r = S.d * Math.sin(S.ph);
    cam.position.set(S.tx + r * Math.sin(S.th), S.ty * sy + S.d * Math.cos(S.ph), S.tz + r * Math.cos(S.th));
    cam.lookAt(S.tx, S.ty * sy, S.tz);
  };

  const enter = (i: number) => {
    const c = clusters[i];
    if (!c) return;
    focus = i;
    Object.assign(T, { tx: c.c.x, ty: c.c.y + c.R * 0.3, tz: c.c.z, d: focusD(c), ph: mode3d ? 0.55 : 0.001 });
    setPlaying(false);
    clusters.forEach((k, j) => {
      k.rimPts.visible = j === i;
    });
    setHover(-1);
    selectTip(-1);
    cb.onFocusChange(i);
  };
  const leave = () => {
    focus = -1;
    Object.assign(T, home);
    clusters.forEach((k) => {
      k.rimPts.visible = false;
    });
    setPlaying(true);
    selectTip(-1);
    cb.onFocusChange(-1);
  };

  const setNight = (on: boolean) => {
    clusters.forEach((k) => {
      (k.lg.getAttribute('color') as THREE.BufferAttribute).array.set(on ? k.colsN : k.cols);
      k.lg.getAttribute('color').needsUpdate = true;
      (k.pg.getAttribute('color') as THREE.BufferAttribute).array.set(on ? k.pcaN : k.pca);
      k.pg.getAttribute('color').needsUpdate = true;
      k.pkm.color.copy(hex(on ? 0xdbe6f7 : 0x294270));
    });
    rivers.set(on);
  };
  const setMode3d = (on: boolean) => {
    mode3d = on;
    fyT = on ? 1 : 0.02;
    home.ph = on ? 1.15 : 0.001;
    T.ph = focus < 0 ? home.ph : on ? 0.55 : 0.001;
  };

  const pick = () => {
    ray.setFromCamera(mouse, cam);
    let best = -1, bd = 1e9;
    clusters.forEach((k, i) => {
      if (ray.ray.intersectSphere(k.hit, P3)) {
        const d = P3.distanceTo(cam.position);
        if (d < bd) {
          bd = d;
          best = i;
        }
      }
    });
    return best;
  };

  /** Project the focused flower's tips to the screen and place their labels just outside the flower. */
  const LV = new THREE.Vector3(), LC = new THREE.Vector3();
  const updLabels = () => {
    const k = clusters[focus];
    if (!k) return;
    const w = vw(), h = vh();
    LC.copy(k.c);
    LC.y *= fy;
    LC.project(cam);
    const cx = (LC.x * 0.5 + 0.5) * w, cy = (-LC.y * 0.5 + 0.5) * h;
    labelEls.forEach((el, j) => {
      if (!el || j >= k.locs.length) return;
      LV.set(k.tips[j * 3], k.tips[j * 3 + 1] * fy, k.tips[j * 3 + 2]).project(cam);
      if (LV.z > 1) {
        el.style.display = 'none';
        return;
      }
      const x = (LV.x * 0.5 + 0.5) * w, y = (-LV.y * 0.5 + 0.5) * h, dx = x - cx, dy = y - cy, m = Math.hypot(dx, dy) || 1;
      el.style.display = 'block';
      el.style.left = x + (dx / m) * 20 + 'px';
      el.style.top = y + (dy / m) * 20 + 'px';
    });
  };

  /* ---------- pointer input ---------- */
  const ac = new AbortController();
  const opt = { signal: ac.signal };
  const setMouse = (e: PointerEvent) => {
    const r = cv.getBoundingClientRect();
    mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
  };
  cv.addEventListener('pointerleave', () => mouse.set(-2, -2), opt);
  cv.addEventListener('pointercancel', (e) => { ptrs.delete(e.pointerId); drag = null; pinch = 0; }, opt);
  cv.addEventListener('pointerdown', (e) => {
    ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    drag = { x: e.clientX, y: e.clientY };
    moved = 0;
    cv.setPointerCapture(e.pointerId);
  }, opt);
  cv.addEventListener('pointermove', (e) => {
    setMouse(e);
    if (ptrs.has(e.pointerId)) ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (ptrs.size === 2) {
      const [p, q] = [...ptrs.values()], d = Math.hypot(p.x - q.x, p.y - q.y);
      if (pinch) T.d = Math.min(zmax(), Math.max(3, (T.d * pinch) / d));
      pinch = d;
      moved += 10;
      return;
    }
    if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      moved += Math.abs(dx) + Math.abs(dy);
      T.th -= dx * 0.006;
      if (mode3d) T.ph = Math.min(2.6, Math.max(0.25, T.ph - dy * 0.006));
      drag = { x: e.clientX, y: e.clientY };
    }
  }, opt);
  cv.addEventListener('pointerup', (e) => {
    drag = null;
    ptrs.delete(e.pointerId);
    pinch = 0;
    if (moved > 5) return;
    setMouse(e);
    ray.setFromCamera(mouse, cam);
    if (focus < 0) {
      const hi = pick();
      if (hi >= 0) enter(hi);
    } else {
      (ray.params.Points as { threshold: number }).threshold = e.pointerType === 'touch' ? 0.7 : 0.25;
      const h = ray.intersectObject(clusters[focus].rimPts)[0];
      selectTip(h && h.index !== undefined ? h.index : -1);
    }
  }, opt);
  cv.addEventListener('wheel', (e) => {
    e.preventDefault();
    T.d = Math.min(zmax(), Math.max(3, T.d * (1 + e.deltaY * 0.001)));
  }, { passive: false, signal: ac.signal });

  /* ---------- render loop ---------- */
  let raf = 0;
  const frame = () => {
    if (playing && !drag && !reduce) T.th += 0.0005;
    for (const k of ['th', 'ph', 'd', 'tx', 'ty', 'tz'] as const) S[k] += (T[k] - S[k]) * 0.08;
    if (fy !== fyT || flatDirty) {
      fy += (fyT - fy) * 0.08;
      if (Math.abs(fyT - fy) < 0.0005) fy = fyT;
      scene.scale.y = fy;
      flatDirty = false;
      clusters.forEach((k) => k.hit.center.set(k.c.x, k.c.y * fy, k.c.z));
    }
    place();
    if (focus < 0 && !drag) {
      const best = mouse.x < -1.5 ? -1 : pick();
      setHover(best);
      cv.style.cursor = best >= 0 ? 'pointer' : 'grab';
    }
    clusters.forEach((k, i) => {
      let o = k.base;
      if (focus >= 0) o = i === focus ? 0.9 : 0.07;
      else if (hover >= 0) o = i === hover ? Math.min(1, k.base + 0.35) : k.base * 0.08;
      k.lm.opacity += (o - k.lm.opacity) * 0.15;
      const tt = Math.min(1, o / k.base) * 0.95;
      k.fm.opacity += (tt - k.fm.opacity) * 0.15;
      k.sm.opacity = k.fm.opacity;
      k.pkm.opacity = (0.85 * k.fm.opacity) / 0.95;
      k.pm.opacity = k.fm.opacity;
      k.em.opacity = focus >= 0 ? 0.05 : hover >= 0 ? (hover === i ? 0.95 : 0.04) : 0.55;
    });
    if (focus >= 0) updLabels();
    renderer.render(scene, cam);
    raf = requestAnimationFrame(frame);
  };
  frame();

  return {
    enter,
    leave,
    selectTip,
    setPlaying,
    setNight,
    setMode3d,
    setLabelElements(els) {
      labelEls = els;
    },
    resize() {
      renderer.setSize(vw(), vh(), false);
      cam.aspect = vw() / vh();
      cam.updateProjectionMatrix();
      home.d = fitD();
      T.d = focus < 0 ? home.d : focusD(clusters[focus]);
    },
    dispose() {
      cancelAnimationFrame(raf);
      ac.abort();
      scene.traverse((obj) => {
        const o = obj as THREE.Mesh | THREE.Line | THREE.Points;
        o.geometry?.dispose();
        const m = o.material;
        if (Array.isArray(m)) m.forEach((x) => x.dispose());
        else m?.dispose();
      });
      dotTex.dispose();
      rivers.dispose();
      renderer.dispose();
      cv.remove();
    },
  };
}
