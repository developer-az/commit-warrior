// Sculpts a rigged, fur-ready pet GLB from a small JSON recipe. No paid
// generation and no 3D editor: the body is a signed-distance field meshed with
// surface nets, skin weights come from the distance to each bone's primitives,
// and the coat is painted per vertex. Every pet gets the same skeleton (see
// public/pet3d/rig.mjs), which is why all pets share all actions.
//
// Axes: +z is where the pet looks, +y is up, the ground is y = 0. One unit is
// roughly the shoulder height of a kitten. Rest rotations are all identity.
import { BONES } from "../public/pet3d/rig.mjs";

// --- small vector helpers --------------------------------------------------
const TAU = Math.PI * 2;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const scale = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const norm = (a) => scale(a, 1 / (len(a) || 1));
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const mirror = (p) => [-p[0], p[1], p[2]];

export function hexToLinear(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [n >> 16, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
}

// Smooth, deterministic value noise so stripes look grown rather than ruled.
function hash3(x, y, z) {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
}
function noise3(p, f) {
  const q = scale(p, f);
  const i = q.map(Math.floor);
  const u = q.map((v, k) => smooth(0, 1, v - i[k]));
  let sum = 0;
  for (let c = 0; c < 8; c++) {
    const o = [c & 1, (c >> 1) & 1, c >> 2];
    const w = o.reduce((acc, bit, k) => acc * (bit ? u[k] : 1 - u[k]), 1);
    sum += w * hash3(i[0] + o[0], i[1] + o[1], i[2] + o[2]);
  }
  return sum * 2 - 1;
}

// --- distance primitives ----------------------------------------------------
function sdEllipsoid(p, c, r) {
  const q = sub(p, c);
  const k0 = Math.hypot(q[0] / r[0], q[1] / r[1], q[2] / r[2]);
  const k1 = Math.hypot(q[0] / (r[0] * r[0]), q[1] / (r[1] * r[1]), q[2] / (r[2] * r[2]));
  return k1 < 1e-6 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
}
function sdCapsule(p, a, b, ra, rb) {
  const pa = sub(p, a);
  const ba = sub(b, a);
  const h = clamp(dot(pa, ba) / dot(ba, ba));
  return len(sub(pa, scale(ba, h))) - mix(ra, rb, h);
}
const smin = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

// Upright ear: a cupped, rounded triangle. `ear` gives size and tilt.
function sdEar(p, ear, side) {
  let q = sub(p, [ear.at[0] * side, ear.at[1], ear.at[2]]);
  q = [q[0] * side, q[1], q[2]];
  const ca = Math.cos(ear.tilt);
  const sa = Math.sin(ear.tilt);
  q = [q[0] * ca - q[1] * sa, q[0] * sa + q[1] * ca, q[2]];
  const cy = Math.cos(ear.turn);
  const sy = Math.sin(ear.turn);
  q = [q[0] * cy - q[2] * sy, q[1], q[0] * sy + q[2] * cy];
  const v = clamp((q[1] + 0.05) / (ear.height + 0.05));
  const half = ear.width * 0.5 * Math.sqrt(Math.max(0, 1 - v ** 2)) * (1 - 0.3 * v);
  const cup = 2.6 * q[0] * q[0] - 0.02 * v;
  const side2 = (Math.abs(q[0]) - half) * 0.8;
  const depth = Math.abs(q[2] - cup) - mix(0.03, 0.013, v);
  const cap = Math.max(q[1] - ear.height, -q[1] - 0.06);
  const d = Math.max(side2, cap);
  const m = Math.max(d, depth);
  const round = 0.012;
  return m > 0 ? Math.hypot(Math.max(d + round, 0), Math.max(depth + round, 0)) - round : m;
}

// --- anatomy ----------------------------------------------------------------
// Primitives carry the bone they follow; that is all the auto-rigging needs.
function anatomy(recipe, joints) {
  const b = recipe.body;
  const h = recipe.head;
  const at = (name) => joints[name];
  const body = [
    { bone: "hips", d: (p) => sdEllipsoid(p, add(at("hips"), [0, -0.01, -0.03]), b.rump), k: 0.12 },
    { bone: "spine", d: (p) => sdEllipsoid(p, add(at("spine"), [0, -0.035, 0.0]), b.belly), k: 0.12 },
    { bone: "chest", d: (p) => sdEllipsoid(p, add(at("chest"), [0, -0.03, 0.04]), b.ribs), k: 0.12 },
    { bone: "neck", d: (p) => sdCapsule(p, add(at("neck"), [0, -0.06, -0.06]), add(at("head"), [0, 0.0, 0.0]), b.neck * 1.12, b.neck), k: 0.12 },
  ];
  for (const s of ["L", "R"]) {
    const j = (name) => at(name + s);
    body.push(
      { bone: `frontUpper${s}`, d: (p) => sdCapsule(p, j("frontUpper"), j("frontLower"), b.leg * 1.25, b.leg * 1.02), k: 0.08 },
      { bone: `frontLower${s}`, d: (p) => sdCapsule(p, j("frontLower"), j("frontPaw"), b.leg * 1.0, b.leg * 0.8), k: 0.05 },
      { bone: `frontPaw${s}`, d: (p) => sdPaw(p, j("frontPaw"), b), k: 0.04 },
      { bone: `hindUpper${s}`, d: (p) => sdEllipsoidAlong(p, j("hindUpper"), j("hindLower"), b.thigh), k: 0.09 },
      { bone: `hindLower${s}`, d: (p) => sdCapsule(p, j("hindLower"), j("hindPaw"), b.leg * 1.05, b.leg * 0.84), k: 0.05 },
      { bone: `hindPaw${s}`, d: (p) => sdPaw(p, j("hindPaw"), b), k: 0.04 }
    );
  }
  const tail = recipe.tail;
  for (let i = 1; i <= 6; i++) {
    const a = at(`tail${i}`);
    const e = i < 6 ? at(`tail${i + 1}`) : add(a, sub(a, at("tail5")));
    const ra = tail.radius * mix(1, tail.tip, (i - 1) / 6);
    const rb = tail.radius * mix(1, tail.tip, i / 6);
    body.push({ bone: `tail${i}`, d: (p) => sdCapsule(p, a, e, ra, rb), k: i === 1 ? 0.08 : 0.004 });
  }
  const c = at("skull");
  const m = h.muzzle;
  const headPrims = [
    { bone: "head", d: (p) => sdEllipsoid(p, c, h.skull), k: 0.05 },
    { bone: "head", d: (p) => sdEllipsoid(p, add(c, [0, h.brow, h.skull[2] * 0.36]), [h.skull[0] * 0.72, h.skull[1] * 0.66, h.skull[2] * 0.62]), k: 0.08 },
  ];
  for (const s of [1, -1]) {
    headPrims.push(
      { bone: "head", d: (p) => sdEllipsoid(p, add(c, [h.cheek.at[0] * s, h.cheek.at[1], h.cheek.at[2]]), h.cheek.r), k: 0.09 },
      { bone: "head", d: (p) => sdEllipsoid(p, add(c, [m.at[0] * s, m.at[1], m.at[2]]), m.r), k: 0.045 }
    );
  }
  headPrims.push(
    { bone: "head", d: (p) => sdEllipsoid(p, add(c, m.chin), m.chinR), k: 0.05 },
    { bone: "head", d: (p) => sdCapsule(p, add(c, [0, h.nose.at[1] + 0.09, h.nose.at[2] - 0.075]), add(c, [0, h.nose.at[1] + 0.008, h.nose.at[2] - 0.036]), m.bridge, m.bridge * 0.72), k: 0.06 }
  );
  if (h.ear.type === "upright") {
    for (const [s, side] of [["L", 1], ["R", -1]]) {
      headPrims.push({ bone: `ear${s}`, ear: side, d: (p) => sdEar(sub(p, c), h.ear, side), k: 0.03 });
    }
  } else {
    // Folded ears hang from the side of the skull as a flattened drop.
    for (const [s, side] of [["L", 1], ["R", -1]]) {
      const a = h.ear.at;
      const drop = h.ear.height;
      const root = add(c, [a[0] * side, a[1], a[2]]);
      const elbow = add(root, [0.055 * side, 0.0, 0.012]);
      const tip = add(elbow, [0.034 * side, -drop, 0.035]);
      const flat = (p, q0, q1, r0, r1) => {
        // Flatten sideways by stretching x around the segment before measuring.
        const t = clamp((p[1] - q0[1]) / (q1[1] - q0[1] || 1));
        const cx = mix(q0[0], q1[0], t);
        const st = [cx + (p[0] - cx) * 2.3, p[1], p[2]];
        return sdCapsule(st, q0, q1, r0, r1) * 0.55;
      };
      headPrims.push({
        bone: `ear${s}`, ear: side, k: 0.03,
        d: (p) => smin(sdCapsule(p, root, elbow, 0.036, 0.034), flat(p, elbow, tip, h.ear.width * 0.36, h.ear.width * 0.5), 0.05),
      });
    }
  }
  return { body, head: headPrims };
}
function sdPaw(p, at, b) {
  // Rounded mitten with shallow toe grooves on the front edge.
  const c = add(at, [0, -0.012, 0.03]);
  let d = sdEllipsoid(p, c, [b.paw * 1.0, b.paw * 0.74, b.paw * 1.2]);
  const x = p[0] - c[0];
  const front = smooth(0.02, 0.09, p[2] - c[2]);
  const groove = Math.exp(-(((Math.abs(x) - b.paw * 0.34) / 0.012) ** 2));
  d += 0.012 * groove * front;
  return Math.max(d, 0.004 - p[1]); // flat sole
}
function sdEllipsoidAlong(p, a, b, r) {
  return sdCapsule(p, a, add(a, scale(sub(b, a), 0.9)), r, r * 0.72);
}

// --- surface nets -------------------------------------------------------------
function meshField(field, lo, hi, cell) {
  const n = [0, 1, 2].map((k) => Math.ceil((hi[k] - lo[k]) / cell) + 1);
  const at = (i, j, k) => i + n[0] * (j + n[1] * k);
  const grid = new Float32Array(n[0] * n[1] * n[2]);
  for (let k = 0; k < n[2]; k++)
    for (let j = 0; j < n[1]; j++)
      for (let i = 0; i < n[0]; i++) grid[at(i, j, k)] = field([lo[0] + i * cell, lo[1] + j * cell, lo[2] + k * cell]);
  const ids = new Int32Array(grid.length).fill(-1);
  const verts = [];
  for (let k = 0; k < n[2] - 1; k++)
    for (let j = 0; j < n[1] - 1; j++)
      for (let i = 0; i < n[0] - 1; i++) {
        const sum = [0, 0, 0];
        let hits = 0;
        const corner = (c) => grid[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))];
        for (let c = 0; c < 8; c++)
          for (const bit of [1, 2, 4]) {
            if (c & bit) continue;
            const v0 = corner(c);
            const v1 = corner(c | bit);
            if (v0 < 0 === v1 < 0) continue;
            const t = v0 / (v0 - v1);
            sum[0] += (c & 1) + (bit === 1 ? t : 0);
            sum[1] += ((c >> 1) & 1) + (bit === 2 ? t : 0);
            sum[2] += (c >> 2) + (bit === 4 ? t : 0);
            hits++;
          }
        if (!hits) continue;
        ids[at(i, j, k)] = verts.length;
        verts.push([lo[0] + (i + sum[0] / hits) * cell, lo[1] + (j + sum[1] / hits) * cell, lo[2] + (k + sum[2] / hits) * cell]);
      }
  const tris = [];
  const quad = (a, b, c, d, flip) => (flip ? tris.push([a, c, b], [a, d, c]) : tris.push([a, b, c], [a, c, d]));
  for (let k = 1; k < n[2] - 1; k++)
    for (let j = 1; j < n[1] - 1; j++)
      for (let i = 1; i < n[0] - 1; i++) {
        const v = grid[at(i, j, k)] < 0;
        if (v !== grid[at(i + 1, j, k)] < 0) quad(ids[at(i, j - 1, k - 1)], ids[at(i, j, k - 1)], ids[at(i, j, k)], ids[at(i, j - 1, k)], !v);
        if (v !== grid[at(i, j + 1, k)] < 0) quad(ids[at(i - 1, j, k - 1)], ids[at(i - 1, j, k)], ids[at(i, j, k)], ids[at(i, j, k - 1)], !v);
        if (v !== grid[at(i, j, k + 1)] < 0) quad(ids[at(i - 1, j - 1, k)], ids[at(i, j - 1, k)], ids[at(i, j, k)], ids[at(i - 1, j, k)], !v);
      }
  return { verts, tris };
}

// --- build one skinned part -----------------------------------------------------
function buildPart(prims, lo, hi, cell, softness, smoothing) {
  const field = (p) => {
    let d = prims[0].d(p);
    for (let i = 1; i < prims.length; i++) d = smin(d, prims[i].d(p), prims[i].k);
    return d;
  };
  const { verts, tris } = meshField(field, lo, hi, cell);
  const e = 0.004;
  const normals = verts.map((p) =>
    norm([0, 1, 2].map((k) => {
      const q = [...p];
      q[k] += e;
      const f1 = field(q);
      q[k] -= 2 * e;
      return f1 - field(q);
    }))
  );
  // Closest-bone weights, then smoothed over the surface so joints bend softly.
  let weights = verts.map((p) => {
    const best = new Map();
    for (const prim of prims) best.set(prim.bone, Math.min(best.get(prim.bone) ?? Infinity, prim.d(p)));
    const dmin = Math.min(...best.values());
    const w = new Map();
    for (const [bone, d] of best) {
      const v = Math.exp(-(((d - dmin) / softness) ** 1.5));
      if (v > 0.01) w.set(bone, v);
    }
    return w;
  });
  const near = verts.map(() => new Set());
  for (const [a, b, c] of tris) {
    near[a].add(b).add(c);
    near[b].add(a).add(c);
    near[c].add(a).add(b);
  }
  for (let pass = 0; pass < smoothing; pass++) {
    weights = weights.map((w, i) => {
      const out = new Map(w);
      for (const j of near[i]) for (const [bone, v] of weights[j]) out.set(bone, (out.get(bone) || 0) + v / near[i].size);
      return out;
    });
  }
  weights = weights.map((w) => {
    const top = [...w].sort((a, b) => b[1] - a[1]).slice(0, 4);
    const total = top.reduce((s, [, v]) => s + v, 0);
    return top.map(([bone, v]) => [bone, v / total]);
  });
  return { verts, normals, tris, weights };
}

// --- coat -------------------------------------------------------------------------
// Returns { color, fur, flow } for a vertex. `fur` is strand length in units.
function paintCoat(recipe, joints, p, n, w, part) {
  const pal = recipe.palette;
  const F = recipe.fur;
  const has = (re) => w.reduce((s, [bone, v]) => s + (re.test(bone) ? v : 0), 0);
  const c = joints.skull;
  const h = recipe.head;
  const wob = noise3(p, 7) * 0.5 + noise3(p, 15) * 0.3;
  let color = mix3(pal.base, pal.light, clamp(0.35 + 0.5 * noise3(p, 4)));
  let fur = F.body;
  let flow = [0, -0.45, -1];
  const stripes = recipe.stripes;
  const stripe = (phase, sharp = 0.25) => smooth(-sharp, sharp + 0.35, Math.sin(phase)) * stripes;

  if (part === "head") {
    const q = sub(p, c);
    const nose = h.nose.at;
    const front = smooth(-0.05, 0.12, q[2]);
    const ear = has(/^ear/);
    // Fur lies away from the nose, back over the skull and cheeks.
    flow = norm(sub(q, [0, nose[1] + 0.02, nose[2] + 0.02]));
    fur = mix(F.face, F.head, smooth(0.12, 0.3, len(sub(q, nose))));
    fur = mix(fur, F.cheek, smooth(0.13, 0.24, Math.abs(q[0])) * smooth(0.08, -0.08, q[1]));
    for (const s of [1, -1]) {
      const de = len(sub(q, [h.eye.at[0] * s, h.eye.at[1], h.eye.at[2]]));
      const socket = smooth(h.eye.r * 1.75, h.eye.r * 1.12, de);
      fur = mix(fur, 0.006, socket);
      color = mix3(color, pal.light, smooth(h.eye.r * 2.1, h.eye.r * 1.2, de) * 0.6);
    }
    // Forehead lines run front to back; cheek bars run back from the eyes.
    if (stripes > 0) {
      const top = smooth(0.05, 0.13, q[1] + 0.12 * (1 - front));
      const fan = q[0] / (0.75 + 1.2 * clamp(q[1] - 0.05));
      color = mix3(color, pal.dark, top * stripe(Math.cos(fan * 46) * 1.6 + wob * 0.9 - 0.35) * smooth(0.19, 0.12, Math.abs(q[0])) * 0.9);
      const cheek = smooth(0.12, 0.17, Math.abs(q[0])) * smooth(0.1, 0.02, q[1]) * smooth(-0.17, -0.1, q[1]);
      color = mix3(color, pal.dark, cheek * stripe(q[1] * 58 + Math.abs(q[0]) * 14 + wob) * 0.85);
    }
    const blaze = recipe.white.blaze;
    const width = mix(recipe.white.muzzle, blaze, smooth(nose[1] - 0.01, nose[1] + 0.1, q[1]));
    const whiteFace = smooth(width + 0.03, width - 0.015, Math.abs(q[0]) + wob * 0.022) * front * smooth(recipe.white.top + 0.04, recipe.white.top - 0.04, q[1]);
    const jaw = smooth(recipe.white.jaw + 0.035, recipe.white.jaw - 0.03, q[1] + wob * 0.02 + Math.abs(q[0]) * 0.12);
    color = mix3(color, pal.white, Math.max(whiteFace, jaw));
    // Soft blush right around the nose and mouth keeps the muzzle from looking chalky.
    color = mix3(color, pal.skin, 0.35 * smooth(0.06, 0.025, len(sub(q, add(nose, [0, -0.015, 0])))));
    if (ear > 0.15) {
      if (h.ear.type === "upright") {
        const inside = smooth(0.1, 0.55, n[2]) * smooth(0.25, 0.75, ear);
        // Bare pink skin with cream tufts growing in from the front edge.
        const tuft = smooth(0.5, 0.15, (q[1] - h.ear.at[1]) / h.ear.height) + 0.5 * smooth(0.2, 0.6, wob);
        color = mix3(color, mix3(pal.earInner, pal.tuft, clamp(tuft) * 0.8), inside * 0.9);
        fur = mix(mix(fur, F.ear, smooth(0.15, 0.6, ear)), F.ear * mix(0.5, 1.9, clamp(tuft)), inside);
        flow = norm([q[0] * 1.5, 1, -0.3]);
      } else {
        color = mix3(color, pal.dark, smooth(0.25, 0.8, ear) * 0.85);
        fur = mix(fur, F.ear, smooth(0.15, 0.6, ear));
        flow = [0, -1, 0.05];
      }
    }
  } else {
    const leg = has(/^(front|hind)/);
    const paw = has(/Paw/);
    const tail = has(/^tail/);
    if (tail > 0.5) {
      const t = (joints.tail1[2] - p[2]) / (joints.tail1[2] - joints.tail6[2]);
      color = mix3(color, pal.dark, stripe(t * 21 + wob) * 0.7);
      color = mix3(color, pal.tailTip, smooth(0.8, 1.15, t));
      flow = [0, 0.05, -1];
    } else {
      const flank = smooth(0.38, 0.55, p[1]);
      color = mix3(color, pal.dark, flank * stripe(p[2] * 27 + p[1] * 7 + wob * 2.2, 0.1) * 0.75);
      color = mix3(color, pal.dark, 0.55 * Math.min(stripes + 0.35, 1) * smooth(0.05, 0.0, Math.abs(p[0]) + wob * 0.02) * smooth(0.72, 0.8, p[1]));
      flow = mix3(flow, [0, -1, 0.08], clamp(leg * 1.3));
      if (leg > 0.3) color = mix3(color, pal.dark, stripe(p[1] * 44 + wob * 1.4) * 0.6 * smooth(0.22, 0.32, p[1]));
    }
    fur = mix(fur, F.tail, smooth(0.3, 0.9, tail));
    fur = mix(fur, F.leg, smooth(0.35, 0.95, leg) * smooth(0.46, 0.3, p[1]));
    fur = mix(fur, F.paw, smooth(0.3, 0.8, paw));
    // White bib, belly and socks.
    const W = recipe.white;
    const bib = smooth(W.bib - 0.08, W.bib + 0.05, p[2] + n[2] * 0.09 - Math.abs(p[0]) * 0.55 + wob * 0.03) * (1 - tail);
    const belly = smooth(W.belly + 0.04, W.belly - 0.05, p[1] + wob * 0.03 + Math.abs(p[0]) * 0.25 + smooth(-0.4, -0.56, p[2]) * 0.2) * (1 - smooth(0.35, 0.8, leg)) * (1 - tail);
    const sockFront = has(/^front/) * smooth(W.sockFront + 0.05, W.sockFront - 0.05, p[1] + wob * 0.04);
    const sockHind = has(/^hind/) * smooth(W.sockHind + 0.04, W.sockHind - 0.04, p[1] + wob * 0.03);
    color = mix3(color, pal.white, clamp(Math.max(bib, belly, sockFront, sockHind)));
    if (paw > 0.5) {
      const at = joints[w[0][0]] || p;
      const x = Math.abs(p[0] - at[0]);
      const groove = Math.exp(-(((x - recipe.body.paw * 0.34) / 0.011) ** 2)) * smooth(0.03, 0.09, p[2] - at[2]) * smooth(0.0, 0.03, p[1]);
      color = mix3(color, pal.crease, groove * 0.6);
      fur *= 1 - 0.6 * groove;
    }
    if (p[1] < 0.02) fur = 0.004;
    if (leg > 0.5 && n[1] < -0.45 && p[1] < 0.06) {
      fur = 0.006;
      // Paw pads: one big bean and three toes, seen when he waves.
      const at = joints[`${/^front/.test(w[0][0]) ? "front" : "hind"}Paw${p[0] > 0 ? "L" : "R"}`];
      const u = (p[0] - at[0]) / recipe.body.paw;
      const v = (p[2] - at[2] - 0.03) / recipe.body.paw;
      const bean = (x, y, rx, ry) => smooth(1.3, 0.8, Math.hypot((u - x) / rx, (v - y) / ry));
      const pads = Math.max(bean(0, -0.2, 0.44, 0.34), ...[-0.5, 0, 0.5].map((x) => bean(x, 0.62 - 0.7 * x * x, 0.19, 0.22)));
      color = mix3(pal.white, pal.pad, pads);
    }
  }
  // Fur lies flat under the collar, or it would grow through the fabric.
  const col = recipe.collar;
  const fromCollar = sub(p, add(joints.neck, col.at));
  const above = Math.abs(fromCollar[1] * Math.cos(col.tilt) + fromCollar[2] * Math.sin(col.tilt));
  fur = mix(fur, Math.min(fur, 0.022), smooth(0.075, 0.03, above) * smooth(0.36, 0.3, len(fromCollar)));
  // Project the comb direction onto the surface.
  flow = sub(flow, scale(n, dot(flow, n)));
  flow = len(flow) > 0.05 ? norm(flow) : [0, 0, 0];
  return { color: color.map((v) => clamp(v)), fur, flow };
}

// --- rigid accessories ------------------------------------------------------------
function sphere(center, r, detail = 18) {
  const verts = [];
  const normals = [];
  const tris = [];
  const rows = detail;
  const cols = detail * 2;
  for (let i = 0; i <= rows; i++)
    for (let j = 0; j <= cols; j++) {
      const a = (i / rows) * Math.PI;
      const b = (j / cols) * Math.PI * 2;
      const n = [Math.sin(a) * Math.sin(b), Math.cos(a), Math.sin(a) * Math.cos(b)];
      verts.push(add(center, [n[0] * r[0], n[1] * r[1], n[2] * r[2]]));
      normals.push(norm([n[0] / r[0], n[1] / r[1], n[2] / r[2]]));
      if (i < rows && j < cols) {
        const k = i * (cols + 1) + j;
        tris.push([k, k + cols + 1, k + 1], [k + 1, k + cols + 1, k + cols + 2]);
      }
    }
  return { verts, normals, tris };
}
function tube(points, radius, sides = 8) {
  const verts = [];
  const normals = [];
  const tris = [];
  points.forEach((p, i) => {
    const t = norm(sub(points[Math.min(i + 1, points.length - 1)], points[Math.max(i - 1, 0)]));
    const u = norm(cross(t, Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
    const v = cross(t, u);
    const r = typeof radius === "function" ? radius(i / (points.length - 1)) : radius;
    for (let s = 0; s < sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      const n = add(scale(u, Math.cos(a)), scale(v, Math.sin(a)));
      verts.push(add(p, scale(n, r)));
      normals.push(n);
      if (i < points.length - 1) {
        const k = i * sides + s;
        const k2 = i * sides + ((s + 1) % sides);
        tris.push([k, k2, k + sides], [k2, k2 + sides, k + sides]);
      }
    }
  });
  return { verts, normals, tris };
}
// Collar: a flat fabric band around the neck ellipse, tipped forward.
function band(center, rx, rz, height, thick, tilt) {
  const verts = [];
  const normals = [];
  const tris = [];
  const cols = 64;
  const profile = [[-1, -0.6], [-0.75, 1], [0.75, 1], [1, -0.6]];
  for (let j = 0; j <= cols; j++) {
    const a = (j / cols) * Math.PI * 2;
    for (const [y, o] of profile) {
      const p = [Math.sin(a) * (rx + o * thick), y * height, Math.cos(a) * (rz + o * thick)];
      const n = norm([Math.sin(a), y * 0.5, Math.cos(a)]);
      const rot = (v) => [v[0], v[1] * Math.cos(tilt) - v[2] * Math.sin(tilt), v[1] * Math.sin(tilt) + v[2] * Math.cos(tilt)];
      verts.push(add(center, rot(p)));
      normals.push(rot(n));
    }
    if (j < cols)
      for (let k = 0; k < 3; k++) {
        const q = j * 4 + k;
        tris.push([q, q + 4, q + 1], [q + 1, q + 4, q + 5]);
      }
  }
  return { verts, normals, tris };
}
function charm(center, r, shape) {
  const verts = [];
  const normals = [];
  const tris = [];
  const count = shape === "star" ? 10 : 24;
  const ring = [];
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const rr = shape === "star" && i % 2 ? r * 0.52 : r;
    ring.push([Math.sin(a) * rr, Math.cos(a) * rr]);
  }
  for (const s of [1, -1])
    for (let i = 0; i < count; i++) {
      const a = ring[i];
      const b = ring[(i + 1) % count];
      const tri = [[0, 0, s * r * 0.34], [a[0], a[1], s * r * 0.06], [b[0], b[1], s * r * 0.06]];
      if (s > 0) tri.reverse();
      const n = norm(cross(sub(tri[1], tri[0]), sub(tri[2], tri[0])));
      tris.push([verts.length, verts.length + 1, verts.length + 2]);
      for (const v of tri) {
        verts.push(add(center, v));
        normals.push(n);
      }
    }
  return { verts, normals, tris };
}
function merge(...parts) {
  const out = { verts: [], normals: [], tris: [] };
  for (const g of parts) {
    const o = out.verts.length;
    out.verts.push(...g.verts);
    out.normals.push(...g.normals);
    out.tris.push(...g.tris.map((t) => t.map((i) => i + o)));
  }
  return out;
}

function accessories(recipe, joints) {
  const c = joints.skull;
  const h = recipe.head;
  const n = add(c, h.nose.at);
  const list = [];
  for (const [s, side] of [["L", 1], ["R", -1]]) {
    // Eyes keep their own node at the eye centre: the renderer paints iris,
    // catchlight and eyelids on them in eye space.
    list.push({ name: `eye${s}`, bone: "head", at: add(c, [h.eye.at[0] * side, h.eye.at[1], h.eye.at[2]]), material: "eye", mesh: sphere([0, 0, 0], [h.eye.r, h.eye.r, h.eye.r], 20) });
  }
  const ns = h.nose.size;
  const nose = merge(
    sphere(add(n, [0, 0, 0]), [0.03 * ns, 0.017 * ns, 0.018 * ns], 12),
    sphere(add(n, [0, -0.011 * ns, 0.0]), [0.016 * ns, 0.014 * ns, 0.016 * ns], 10)
  );
  list.push({ name: "nose", bone: "head", material: "nose", mesh: nose });
  const m = h.mouth;
  const lip = add(c, m.at);
  const curve = (side) =>
    Array.from({ length: 9 }, (_, i) => {
      const t = i / 8;
      return add(lip, [side * m.width * t, -m.drop * Math.sin(t * Math.PI * 0.8) + m.lift * t * t, -m.depth * t * t]);
    });
  const lines = merge(
    tube([add(n, [0, -0.02 * ns, 0.006]), lip], 0.0045, 6),
    tube(curve(1), (t) => 0.0062 * (1 - 0.6 * t), 6),
    tube(curve(-1), (t) => 0.0062 * (1 - 0.6 * t), 6)
  );
  list.push({ name: "mouth", bone: "head", material: "mouth", mesh: lines });
  if (m.tongue) list.push({ name: "tongue", bone: "head", material: "tongue", mesh: sphere(add(lip, [0, -m.drop - m.tongue * 0.35, -0.006]), [m.tongue * 0.85, m.tongue * 0.72, m.tongue * 0.5], 12) });
  const whiskers = [];
  if (m.whisker[3] > 0)
  for (const side of [1, -1])
    for (let i = 0; i < 4; i++) {
      const root = add(c, [side * (m.whisker[0] + 0.006 * i), m.whisker[1] - 0.014 * i, m.whisker[2] - 0.006 * i]);
      const dir = norm([side, 0.16 - 0.17 * i, 0.1 - 0.05 * i]);
      const L = m.whisker[3] * (1 - 0.1 * Math.abs(i - 1.2));
      whiskers.push(tube(Array.from({ length: 7 }, (_, k) => {
        const t = k / 6;
        return add(root, add(scale(dir, L * t), [0, -0.05 * t * t, -0.05 * t * t]));
      }), (t) => 0.0024 * (1 - 0.75 * t), 4));
    }
  if (whiskers.length) list.push({ name: "whiskers", bone: "head", material: "whisker", mesh: merge(...whiskers) });
  const col = recipe.collar;
  const cc = add(joints.neck, col.at);
  list.push({ name: "collar", bone: "neck", material: "collar", mesh: band(cc, col.rx, col.rz, col.height, 0.012, col.tilt) });
  // The charm's node sits at its ring, so the renderer can let it dangle.
  const ring = add(cc, [0, -Math.sin(col.tilt) * col.rz - col.height * 0.6, Math.cos(col.tilt) * col.rz + 0.03]);
  const link = Array.from({ length: 13 }, (_, i) => [Math.sin((i / 12) * TAU) * 0.011, Math.cos((i / 12) * TAU) * 0.013 - 0.008, 0]);
  list.push({ name: "charm", bone: "neck", at: ring, material: "charm", mesh: merge(tube(link, 0.0035, 6), charm([0, -col.charm - 0.012, 0], col.charm, col.shape)) });
  return list;
}

// --- GLB -----------------------------------------------------------------------------
function writeGlb({ name, joints, skin, props, materials, extras }) {
  const chunks = [];
  let size = 0;
  const views = [];
  const accessors = [];
  const push = (typed, target, stride) => {
    const buf = Buffer.from(typed.buffer, typed.byteOffset, typed.byteLength);
    const pad = (4 - (size % 4)) % 4;
    if (pad) {
      chunks.push(Buffer.alloc(pad));
      size += pad;
    }
    views.push({ buffer: 0, byteOffset: size, byteLength: buf.length, ...(target && { target }), ...(stride && { byteStride: stride }) });
    chunks.push(buf);
    size += buf.length;
    return views.length - 1;
  };
  const accessor = (typed, componentType, type, count, opts = {}) => {
    accessors.push({ bufferView: push(typed, opts.target, opts.stride), componentType, type, count, ...(opts.normalized && { normalized: true }), ...(opts.min && { min: opts.min, max: opts.max }) });
    return accessors.length - 1;
  };
  const F32 = 5126;
  const geometry = (g) => {
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (const v of g.verts) for (let k = 0; k < 3; k++) {
      const f = Math.fround(v[k]);
      lo[k] = Math.min(lo[k], f);
      hi[k] = Math.max(hi[k], f);
    }
    const count = g.verts.length;
    const attributes = {
      POSITION: accessor(new Float32Array(g.verts.flat()), F32, "VEC3", count, { target: 34962, min: lo, max: hi }),
      NORMAL: accessor(Int8Array.from(g.normals.flatMap((n) => [...n.map((v) => Math.round(v * 127)), 0])), 5120, "VEC3", count, { target: 34962, stride: 4, normalized: true }),
    };
    const Index = count < 65536 ? Uint16Array : Uint32Array;
    const indices = accessor(new Index(g.tris.flat()), count < 65536 ? 5123 : 5125, "SCALAR", g.tris.length * 3, { target: 34963 });
    return { attributes, indices, count };
  };

  const boneNames = BONES.map(([bone]) => bone);
  const nodes = BONES.map(([bone, parent]) => ({ name: bone, translation: sub(joints[bone], parent ? joints[parent] : [0, 0, 0]) }));
  BONES.forEach(([, parent], i) => {
    if (parent) (nodes[boneNames.indexOf(parent)].children ??= []).push(i);
  });
  const materialNames = Object.keys(materials);
  const gltfMaterials = materialNames.map((key) => {
    const m = materials[key];
    return { name: key, pbrMetallicRoughness: { baseColorFactor: [...(m.color || [1, 1, 1]), 1], metallicFactor: m.metal ?? 0, roughnessFactor: m.rough ?? 0.8 } };
  });
  const meshes = [];

  const g = geometry(skin);
  const n = g.count;
  const color = new Uint8Array(n * 4);
  const flow = new Int8Array(n * 4);
  const joint = new Uint8Array(n * 4);
  const weight = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) {
    // sRGB-ish encoding (square root) keeps dark stripes free of banding.
    skin.color[i].forEach((v, k) => (color[i * 4 + k] = Math.round(Math.sqrt(v) * 255)));
    color[i * 4 + 3] = Math.round(clamp(skin.fur[i] / extras.furMax) * 255);
    skin.flow[i].forEach((v, k) => (flow[i * 4 + k] = Math.round(v * 127)));
    let left = 255;
    skin.weights[i].forEach(([bone, v], k) => {
      joint[i * 4 + k] = boneNames.indexOf(bone);
      weight[i * 4 + k] = Math.round(v * 255);
      left -= weight[i * 4 + k];
    });
    weight[i * 4] += left;
  }
  Object.assign(g.attributes, {
    COLOR_0: accessor(color, 5121, "VEC4", n, { target: 34962, normalized: true }),
    _FLOW: accessor(flow, 5120, "VEC4", n, { target: 34962, normalized: true }),
    JOINTS_0: accessor(joint, 5121, "VEC4", n, { target: 34962 }),
    WEIGHTS_0: accessor(weight, 5121, "VEC4", n, { target: 34962, normalized: true }),
  });
  meshes.push({ name: "coat", primitives: [{ attributes: g.attributes, indices: g.indices, material: materialNames.indexOf("coat") }] });
  const inverse = new Float32Array(boneNames.length * 16);
  boneNames.forEach((bone, i) => {
    const t = joints[bone];
    inverse.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -t[0], -t[1], -t[2], 1], i * 16);
  });
  const skins = [{ joints: boneNames.map((_, i) => i), skeleton: 0, inverseBindMatrices: accessor(inverse, F32, "MAT4", boneNames.length) }];
  nodes.push({ name: "coat", mesh: 0, skin: 0 });
  const roots = [0, nodes.length - 1];

  for (const prop of props) {
    const at = prop.at || joints[prop.bone];
    const mesh = prop.at ? prop.mesh : { ...prop.mesh, verts: prop.mesh.verts.map((v) => sub(v, at)) };
    const pg = geometry(mesh);
    meshes.push({ name: prop.name, primitives: [{ attributes: pg.attributes, indices: pg.indices, material: materialNames.indexOf(prop.material) }] });
    nodes.push({ name: prop.name, mesh: meshes.length - 1, translation: sub(at, joints[prop.bone]) });
    (nodes[boneNames.indexOf(prop.bone)].children ??= []).push(nodes.length - 1);
  }
  const json = {
    asset: { version: "2.0", generator: "commit-warrior scripts/pet-model.mjs", copyright: "Commit Warrior, original geometry", extras },
    extensionsUsed: ["KHR_mesh_quantization"],
    extensionsRequired: ["KHR_mesh_quantization"],
    scene: 0,
    scenes: [{ name, nodes: roots }],
    nodes, meshes, skins, materials: gltfMaterials, accessors, bufferViews: views,
    buffers: [{ byteLength: size }],
  };
  let head = Buffer.from(JSON.stringify(json));
  head = Buffer.concat([head, Buffer.alloc((4 - (head.length % 4)) % 4, 0x20)]);
  let bin = Buffer.concat(chunks);
  bin = Buffer.concat([bin, Buffer.alloc((4 - (bin.length % 4)) % 4)]);
  const chunk = (type, data) => {
    const b = Buffer.alloc(8);
    b.writeUInt32LE(data.length, 0);
    b.writeUInt32LE(type, 4);
    return Buffer.concat([b, data]);
  };
  const body = Buffer.concat([chunk(0x4e4f534a, head), chunk(0x004e4942, bin)]);
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546c67, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(body.length + 12, 8);
  return Buffer.concat([header, body]);
}

// --- entry ------------------------------------------------------------------------------
export function buildPetGlb(source) {
  const recipe = structuredClone(source);
  for (const key of Object.keys(recipe.palette)) recipe.palette[key] = hexToLinear(recipe.palette[key]);
  const joints = {};
  for (const [bone] of BONES) {
    const left = recipe.joints[bone] || recipe.joints[bone.replace(/[LR]$/, "")];
    if (!left) throw new Error(`recipe ${recipe.id} is missing joint ${bone}`);
    joints[bone] = /R$/.test(bone) ? mirror(left) : left;
  }
  joints.skull = recipe.joints.skull;
  const prims = anatomy(recipe, joints);
  const bodyPart = buildPart(prims.body, [-0.42, -0.075, -1.55], [0.42, 1.12, 0.62], recipe.detail?.body ?? 0.024, 0.05, 5);
  const s = joints.skull;
  const headPart = buildPart(prims.head, add(s, [-0.46, -0.36, -0.36]), add(s, [0.46, 0.5, 0.46]), recipe.detail?.head ?? 0.0155, 0.03, 2);
  const skin = { verts: [], normals: [], tris: [], weights: [], color: [], fur: [], flow: [] };
  for (const [part, name] of [[bodyPart, "body"], [headPart, "head"]]) {
    const o = skin.verts.length;
    part.verts.forEach((p, i) => {
      const coat = paintCoat(recipe, joints, p, part.normals[i], part.weights[i], name);
      skin.verts.push(p);
      skin.normals.push(part.normals[i]);
      skin.weights.push(part.weights[i]);
      skin.color.push(coat.color);
      skin.fur.push(coat.fur);
      skin.flow.push(coat.flow);
    });
    skin.tris.push(...part.tris.map((t) => t.map((i) => i + o)));
  }
  const pal = recipe.palette;
  const materials = {
    coat: { rough: 0.9 },
    eye: { color: pal.eye, rough: 0.05 },
    nose: { color: pal.nose, rough: 0.45 },
    mouth: { color: pal.mouth, rough: 0.8 },
    tongue: { color: pal.tongue, rough: 0.4 },
    whisker: { color: pal.whisker, rough: 0.6 },
    collar: { color: pal.collar, rough: 0.95 },
    charm: { color: pal.charm, rough: 0.25, metal: 1 },
  };
  const extras = { furMax: 0.14, lid: pal.lid, lash: pal.lash };
  const glb = writeGlb({ name: recipe.id, joints, skin, props: accessories(recipe, joints), materials, extras });
  return { glb, vertices: skin.verts.length, triangles: skin.tris.length };
}
