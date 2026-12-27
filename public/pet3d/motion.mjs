// Shared procedural actions for every pet. Pure maths, no WebGL: an action is a
// function of time returning a pose (a flat bag of numbers), `solvePose` turns a
// pose into bone rotations with two-bone leg IK, and `Mover` blends actions.
//
// Lengths in a pose are in leg lengths and angles in radians, so the same action
// fits a short-legged kitten and a tall dog. The pet looks along +z.
import { BONES, LEGS } from "./rig.mjs";

const TAU = Math.PI * 2;
const rad = (deg) => (deg * Math.PI) / 180;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const mix = (a, b, t) => a + (b - a) * t;
export const ease = (t) => {
  const v = clamp(t);
  return v * v * (3 - 2 * v);
};
const bump = (t, a, b) => (t <= a || t >= b ? 0 : Math.sin(((t - a) / (b - a)) * Math.PI) ** 2);
// Rises over [a, b], holds, falls over [c, d].
const hold = (t, a, b, c, d) => ease((t - a) / (b - a)) * (1 - ease((t - c) / (d - c)));
// Layered sines with unrelated periods: organic drift without random state.
const drift = (t, seed) => (Math.sin(t * 0.61 + seed) + Math.sin(t * 0.37 + seed * 2.3) * 0.8 + Math.sin(t * 1.07 + seed * 4.1) * 0.35) / 2.15;

// --- pose vocabulary --------------------------------------------------------
const PAW_KEYS = LEGS.flatMap((leg) => ["X", "Y", "Z", "Pitch"].map((k) => leg + k));
export const POSE_KEYS = [
  "yaw", "lift", "swing",
  "hipY", "hipZ", "hipPitch", "hipRoll", "hipYaw", "spine", "chest", "chestYaw",
  "neckPitch", "headPitch", "headYaw", "headRoll",
  "tailUp", "tailCurl", "tailYaw", "tailBend",
  "earL", "earR", "lid", "smile", "breath", "splay",
  ...PAW_KEYS,
];
const STAND = Object.freeze({
  ...Object.fromEntries(POSE_KEYS.map((k) => [k, 0])),
  yaw: rad(50), hipY: -0.06, tailUp: rad(74), tailCurl: rad(-9),
});
// Upright on the haunches with both front paws tucked, like the key pose.
const SIT = Object.freeze({
  ...STAND,
  yaw: rad(14),
  splay: 0.3, hipY: -0.74, hipZ: 0.62, hipPitch: rad(66), spine: rad(6), chest: rad(4), neckPitch: rad(14),
  headPitch: rad(1),
  tailUp: rad(3), tailCurl: 0, tailYaw: rad(-62), tailBend: rad(-15),
  frontLX: -0.09, frontRX: 0.09, frontLY: 0.92, frontRY: 0.92, frontLZ: 0.4, frontRZ: 0.4,
  frontLPitch: rad(-62), frontRPitch: rad(-62),
  hindLX: 0.06, hindRX: -0.06, hindLZ: 1.4, hindRZ: 1.4,
});

const breathing = (t, seconds) => 0.5 - 0.5 * Math.cos((t / seconds) * TAU);
const earFlick = (t, every, at) => bump(t % every, at, at + 0.16) + 0.7 * bump(t % every, at + 0.2, at + 0.34);

// --- gait ---------------------------------------------------------------------
// Four-beat cat walk. Phase comes from distance travelled, so a paw in stance
// moves back exactly as fast as the window moves forward and stays planted.
export const GAIT = { stride: 0.98, duty: 0.66, offset: { hindL: 0, frontL: 0.25, hindR: 0.5, frontR: 0.75 } };
export function gaitPaw(leg, cycles) {
  const phase = (((cycles + GAIT.offset[leg]) % 1) + 1) % 1;
  const reach = (GAIT.duty * GAIT.stride) / 2;
  if (phase < GAIT.duty) return { planted: true, along: mix(reach, -reach, phase / GAIT.duty), up: 0, pitch: 0 };
  const s = (phase - GAIT.duty) / (1 - GAIT.duty);
  return {
    planted: false,
    along: mix(-reach, reach, s * s * s * (s * (6 * s - 15) + 10)),
    up: 0.24 * Math.sin(Math.PI * s) ** 1.4,
    pitch: rad(-34) * Math.sin(Math.PI * s) * (1 - s * 0.9),
  };
}

// --- actions -------------------------------------------------------------------
// `length` is how long a one-shot takes to read fully; loops have none. `fps` is
// the frame rate the action needs to look smooth. `still` is the reduced-motion
// moment. ctx: { cycles, facing, yaw } from the Mover.
export const ACTIONS = {
  idle: {
    fps: 24, still: 3,
    pose(t, ctx) {
      // Slow head tilt: lean one way, rest, then the other.
      const tilt = hold(t % 15, 9.4, 11, 13.2, 14.8) * rad(9) - hold(t % 15, 0.6, 2.2, 7.2, 8.8) * rad(16);
      const breath = breathing(t, 3.6);
      return {
        ...SIT, breath,
        hipRoll: rad(1.2) * drift(t, 1),
        chest: SIT.chest + rad(1.1) * breath,
        headYaw: rad(7) * drift(t * 0.7, 3), headPitch: SIT.headPitch + rad(2.5) * drift(t * 0.8, 5) + rad(0.8) * breath, headRoll: tilt,
        tailYaw: SIT.tailYaw * ctx.facing, tailBend: (SIT.tailBend + rad(5) * drift(t * 1.3, 2)) * ctx.facing,
        earL: earFlick(t, 9.7, 5.1), earR: earFlick(t, 12.3, 8.4),
        frontLY: SIT.frontLY + 0.02 * breath, frontRY: SIT.frontRY + 0.02 * breath,
      };
    },
  },
  walk: {
    fps: 60, still: 0,
    pose(t, ctx) {
      const step = ctx.cycles * TAU;
      const pose = {
        ...STAND,
        yaw: rad(74),
        breath: breathing(t, 2),
        hipY: -0.1 + 0.022 * Math.cos(step * 2), hipRoll: rad(2.6) * Math.sin(step), hipYaw: rad(3.2) * Math.cos(step),
        hipPitch: rad(0.9) * Math.sin(step * 2), chestYaw: rad(-5) * Math.cos(step),
        headYaw: rad(-30) * ctx.facing + rad(1.5) * Math.sin(step), headPitch: rad(1) + rad(1.4) * Math.sin(step * 2 + 0.8), headRoll: rad(-3) * ctx.facing,
        tailUp: rad(76) + rad(3) * Math.sin(step * 2), tailCurl: rad(-10) + rad(2) * Math.sin(step + 1), tailYaw: rad(7) * Math.sin(step + 0.6), tailBend: rad(3.5) * Math.sin(step - 0.5),
      };
      // World +x (the way the window moves) seen from the turned body.
      const way = Math.sign(ctx.facing) || 1;
      const ax = Math.cos(ctx.yaw) * way;
      const az = Math.sin(ctx.yaw) * way;
      for (const leg of LEGS) {
        const paw = gaitPaw(leg, ctx.cycles);
        pose[leg + "X"] = ax * paw.along - (leg.endsWith("L") ? 0.06 : -0.06);
        pose[leg + "Z"] = az * paw.along;
        pose[leg + "Y"] = paw.up;
        pose[leg + "Pitch"] = paw.pitch;
      }
      return pose;
    },
  },
  wave: {
    fps: 30, length: 2.9, still: 1.05,
    pose(t, ctx) {
      const u = t % 4.4;
      const up = hold(u, 0.05, 0.6, 2.2, 2.8);
      const swing = Math.sin(clamp((u - 0.55) / 1.6) * TAU * 2.5) * up;
      const base = ACTIONS.idle.pose(t + 0.9, ctx);
      return {
        ...base,
        headRoll: mix(base.headRoll, rad(-11), up), headYaw: mix(base.headYaw, 0, up), smile: up * 0.4,
        hipRoll: rad(-2.5) * up,
        frontRX: mix(SIT.frontRX, -0.42 + 0.17 * swing, up), frontRY: mix(base.frontRY, 2.02 + 0.05 * Math.abs(swing), up), frontRZ: mix(SIT.frontRZ, 0.62, up),
        frontRPitch: mix(SIT.frontRPitch, rad(72), up),
      };
    },
  },
  jump: {
    fps: 60, length: 1.25, still: 0.5,
    pose(t) {
      const u = Math.min(t, 1.6);
      const crouch = hold(u, 0, 0.2, 0.24, 0.34) + 0.75 * hold(u, 0.7, 0.78, 0.84, 1.15);
      const air = clamp((u - 0.28) / 0.46);
      const lift = 4 * air * (1 - air) * 0.62;
      const tuck = Math.sin(air * Math.PI);
      const front = 0.34 * tuck;
      return {
        ...STAND,
        yaw: rad(34), lift, breath: breathing(t, 1.6),
        hipY: -0.08 - 0.42 * crouch, hipPitch: rad(15) * Math.cos(air * Math.PI) * (air > 0 && air < 1 ? 1 : 0) * tuck - rad(3) * crouch,
        headPitch: rad(9) * tuck - rad(4) * crouch, headRoll: rad(5) * tuck, smile: 0.45 * ease(u / 0.4),
        tailUp: rad(66) + rad(18) * tuck - rad(26) * crouch, tailCurl: rad(-7),
        earL: 0.5 * tuck, earR: 0.5 * tuck,
        frontLY: front, frontRY: front, frontLZ: 0.3 * tuck, frontRZ: 0.3 * tuck, frontLPitch: rad(-40) * tuck, frontRPitch: rad(-40) * tuck,
        hindLY: front * 0.7, hindRY: front * 0.7, hindLZ: -0.3 * tuck, hindRZ: -0.3 * tuck, hindLPitch: rad(-50) * tuck, hindRPitch: rad(-50) * tuck,
      };
    },
  },
  sleep: {
    fps: 12, still: 6,
    pose(t, ctx) {
      const breath = breathing(t, 4.8);
      // Heavy eyelids first, then the head sinks onto the paws.
      const down = ease((t - 0.5) / 2.2);
      const nod = rad(-5) * bump(t, 0.4, 1.4);
      return {
        ...STAND,
        yaw: rad(42), breath: breath * 1.5, splay: 0.6,
        hipY: -0.8, hipZ: -0.25, hipRoll: rad(3), spine: rad(-3), chest: mix(rad(4), rad(-13), down),
        neckPitch: mix(rad(-12), rad(-66), down), headPitch: mix(0, rad(-7), down) + nod + rad(0.7) * breath, headRoll: rad(8) * down, headYaw: rad(-8) * down,
        tailUp: rad(-22), tailCurl: rad(-4.4), tailYaw: rad(48) * ctx.facing, tailBend: rad(24) * ctx.facing,
        lid: ease((t - 0.1) / 1.5),
        earL: 0.25 * down + 0.5 * earFlick(t, 17, 11), earR: 0.25 * down,
        frontLZ: 0.32, frontRZ: 0.32, frontLX: -0.06, frontRX: 0.06, hindLZ: 0.32, hindRZ: 0.32, hindLX: 0.16, hindRX: -0.16,
      };
    },
  },
  carry: {
    fps: 30, still: 0.4,
    pose(t) {
      const sway = Math.sin(t * 2.6);
      const lag = Math.sin(t * 2.6 - 0.7);
      return {
        ...STAND,
        yaw: rad(16), swing: rad(5) * sway, breath: breathing(t, 2.4),
        hipY: 0.05, hipZ: 0.62, hipPitch: rad(74), spine: rad(-4), chest: rad(-4), neckPitch: rad(12),
        headPitch: rad(3), headRoll: rad(-4) * sway, headYaw: rad(4) * lag,
        tailUp: rad(-52), tailCurl: rad(-13), tailYaw: rad(8) * lag, tailBend: rad(4) * lag,
        earL: 0.3, earR: 0.3,
        frontLX: 0.1, frontRX: -0.1, frontLY: 1.72 + 0.06 * lag, frontRY: 1.72 - 0.06 * lag, frontLZ: 0.62, frontRZ: 0.62, frontLPitch: rad(-48), frontRPitch: rad(-48),
        hindLY: 0.42 + 0.07 * lag, hindRY: 0.42 - 0.07 * lag, hindLZ: 1.35 + 0.06 * lag, hindRZ: 1.35 - 0.06 * lag, hindLPitch: rad(-38), hindRPitch: rad(-38),
      };
    },
  },
};
// States of the pet window that reuse an action.
const ACTION_FOR_STATE = new Map([["wait", "wave"]]);
export const actionFor = (state) => ACTION_FOR_STATE.get(state) || (Object.hasOwn(ACTIONS, state) ? state : "idle");

// --- quaternion helpers ([x, y, z, w]) --------------------------------------------
const qmul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const qinv = (q) => [-q[0], -q[1], -q[2], q[3]];
const qx = (a) => [Math.sin(a / 2), 0, 0, Math.cos(a / 2)];
const qy = (a) => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];
const qz = (a) => [0, 0, Math.sin(a / 2), Math.cos(a / 2)];
export function rotate(q, v) {
  const [x, y, z, w] = q;
  const tx = 2 * (y * v[2] - z * v[1]);
  const ty = 2 * (z * v[0] - x * v[2]);
  const tz = 2 * (x * v[1] - y * v[0]);
  return [v[0] + w * tx + y * tz - z * ty, v[1] + w * ty + z * tx - x * tz, v[2] + w * tz + x * ty - y * tx];
}
const nlerp = (a, b, t) => {
  const s = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3] < 0 ? -1 : 1;
  const q = a.map((v, i) => mix(v, b[i] * s, t));
  const l = Math.hypot(...q);
  return q.map((v) => v / l);
};
const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const length = (a) => Math.hypot(...a);
const unit = (a) => mul(a, 1 / (length(a) || 1));
function arc(from, to) {
  const a = unit(from);
  const b = unit(to);
  const w = 1 + dot(a, b);
  if (w < 1e-4) return [1, 0, 0, 0];
  const q = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0], w];
  const l = Math.hypot(...q);
  return q.map((v) => v / l);
}

// --- rig ----------------------------------------------------------------------------
// rest: { bone: [x, y, z] } rest positions in model space.
export function createRig(rest) {
  const missing = BONES.filter(([bone]) => !rest[bone]).map(([bone]) => bone);
  if (missing.length) throw new Error(`pet model is missing bones: ${missing.join(", ")}`);
  const offset = {};
  for (const [bone, parent] of BONES) offset[bone] = parent ? sub(rest[bone], rest[parent]) : rest[bone];
  return { rest, offset, leg: length(offset.frontLowerL) + length(offset.frontPawL) };
}

// Returns { rotation: {bone: local quat}, position: {bone: local vec}, world: {bone: vec} }
// in pet space (before facing yaw).
export function solvePose(rig, pose) {
  const { rest, offset, leg: unitLen } = rig;
  const world = {};
  const turn = {};
  const rotation = {};
  const position = {};
  const place = (bone, parent, q, stretch = 1) => {
    position[bone] = stretch === 1 ? offset[bone] : mul(offset[bone], stretch);
    world[bone] = add(world[parent], rotate(turn[parent], position[bone]));
    turn[bone] = q;
    rotation[bone] = qmul(qinv(turn[parent]), q);
  };
  position.hips = add(rest.hips, [0, pose.hipY * unitLen + pose.lift * unitLen, pose.hipZ * unitLen]);
  world.hips = position.hips;
  turn.hips = rotation.hips = qmul(qy(pose.hipYaw), qmul(qx(-pose.hipPitch), qz(pose.hipRoll)));
  place("spine", "hips", qmul(turn.hips, qx(-pose.spine)));
  place("chest", "spine", qmul(turn.spine, qmul(qx(-pose.chest), qy(pose.chestYaw))));
  // Head and neck are set in pet space so the gaze stays level on any body pose.
  const head = qmul(qy(pose.headYaw), qmul(qx(-pose.headPitch), qz(pose.headRoll)));
  place("neck", "chest", nlerp(qx(-pose.neckPitch), head, 0.3));
  place("head", "neck", head);
  for (const [s, side] of [["L", 1], ["R", -1]]) {
    const back = pose["ear" + s];
    place("ear" + s, "head", qmul(head, qmul(qx(-0.3 * back), qz(-0.38 * back * side))));
  }
  for (const leg of LEGS) {
    const part = leg.slice(0, -1);
    const s = leg.slice(-1);
    const [upper, lower, paw] = [`${part}Upper${s}`, `${part}Lower${s}`, `${part}Paw${s}`];
    const parent = part === "front" ? "chest" : "hips";
    const root = add(world[parent], rotate(turn[parent], offset[upper]));
    const target = add(rest[paw], mul([pose[leg + "X"], pose[leg + "Y"] + pose.lift, pose[leg + "Z"]], unitLen));
    const a = length(offset[lower]);
    const b = length(offset[paw]);
    const to = sub(target, root);
    // Slightly elastic legs hide the pop of a fully straight knee.
    const stretch = clamp(length(to) / ((a + b) * 0.985), 1, 1.3);
    const d = clamp(length(to), Math.abs(a - b) + 1e-3, (a + b) * stretch * 0.9999);
    const dir = unit(to);
    const side = s === "L" ? 1 : -1;
    const hint = part === "front" ? rotate(turn[parent], [0.12 * side, 0, -1]) : [mix(0.42, 1.5, pose.splay) * side, mix(0.5, 0.05, pose.splay), 1];
    const pole = unit(sub(hint, mul(dir, dot(hint, dir))));
    const A = a * stretch;
    const B = b * stretch;
    const along = (A * A - B * B + d * d) / (2 * d);
    const out = Math.sqrt(Math.max(0, A * A - along * along));
    const knee = add(root, add(mul(dir, along), mul(pole, out)));
    const aim = (from, bone, q, goal) => qmul(arc(rotate(q, offset[bone]), sub(goal, from)), q);
    const qUpper = aim(root, lower, turn[parent], knee);
    place(upper, parent, qUpper);
    const qLower = aim(knee, paw, qUpper, target);
    place(lower, upper, qLower, stretch);
    place(paw, lower, qmul(qy(0.1 * side), qx(-pose[leg + "Pitch"])), stretch);
  }
  let q = qmul(qy(pose.tailYaw), qx(pose.tailUp));
  let parent = "hips";
  for (let i = 1; i <= 6; i++) {
    place(`tail${i}`, parent, q);
    parent = `tail${i}`;
    q = qmul(qy(pose.tailBend), qmul(q, qx(-pose.tailCurl)));
  }
  return { rotation, position, world, turn };
}

// --- blending ---------------------------------------------------------------------------
// Inertial blending: at a switch we remember how far the old motion is from the
// new one, and how fast that gap changes, then let the gap decay smoothly. The
// new action plays at full strength at once and velocity never jumps.
const BLEND_RATE = { jump: 13, carry: 11, sleep: 3.4, walk: 7.5, idle: 6.5, wave: 7 };

export class Mover {
  constructor(state = "idle", facing = 1) {
    this.action = actionFor(state);
    this.time = 0;
    this.cycles = 0;
    this.facing = facing; // smoothed -1..1
    this.facingSpeed = 0;
    this.facingGoal = facing;
    this.offset = null;
    this.look = { x: 0, y: 0, toX: 0, toY: 0 };
    this.pose = this.#raw();
    this.speed = Object.fromEntries(POSE_KEYS.map((k) => [k, 0]));
  }
  #raw() {
    const spec = ACTIONS[this.action];
    const pose = spec.pose(this.time, { cycles: this.cycles, facing: this.facing, yaw: this.bodyYaw ?? 0 });
    pose.yaw *= this.facing;
    if (this.action !== "sleep") {
      pose.headYaw += rad(20) * this.look.x;
      pose.headPitch -= rad(13) * this.look.y;
    }
    return pose;
  }
  play(state) {
    const next = actionFor(state);
    if (next === this.action) return false;
    const from = this.pose;
    this.action = next;
    this.time = 0;
    this.bodyYaw = from.yaw;
    const to = this.#raw();
    this.offset = Object.fromEntries(POSE_KEYS.map((k) => [k, [from[k] - to[k], this.speed[k]]]));
    this.since = 0;
    this.rate = BLEND_RATE[next];
    return true;
  }
  face(dir) {
    this.facingGoal = dir < 0 ? -1 : 1;
  }
  lookAt(x, y) {
    this.look.toX = x;
    this.look.toY = y;
  }
  // Distance the pet really moved, in leg lengths; drives the gait.
  travel(distance) {
    this.cycles += Math.abs(distance) / GAIT.stride;
  }
  // Still changing pose quickly: worth rendering at full rate.
  get busy() {
    return Boolean(this.offset) || Math.abs(this.facingGoal - this.facing) > 0.01 || Math.abs(this.look.toX - this.look.x) + Math.abs(this.look.toY - this.look.y) > 0.02;
  }
  step(dt) {
    this.time += dt;
    // Critically damped turn towards the travel direction.
    const w = 7.5;
    const gap = this.facing - this.facingGoal;
    const c = this.facingSpeed + w * gap;
    const fall = Math.exp(-w * dt);
    this.facing = this.facingGoal + (gap + c * dt) * fall;
    this.facingSpeed = (this.facingSpeed - w * c * dt) * fall;
    const follow = 1 - Math.exp(-dt * 7);
    this.look.x += (this.look.toX - this.look.x) * follow;
    this.look.y += (this.look.toY - this.look.y) * follow;
    this.bodyYaw = this.pose.yaw;
    const pose = this.#raw();
    if (this.offset) {
      this.since += dt;
      const r = this.rate;
      const e = Math.exp(-r * this.since);
      const gone = (k) => (this.offset[k][0] + (this.offset[k][1] + r * this.offset[k][0]) * this.since) * e;
      for (const k of POSE_KEYS) pose[k] += gone(k);
      // Paws that have to travel step over the ground instead of sliding.
      for (const leg of LEGS) {
        const start = Math.hypot(this.offset[leg + "X"][0], this.offset[leg + "Z"][0]);
        if (start < 0.05) continue;
        const left = clamp(Math.hypot(gone(leg + "X"), gone(leg + "Z")) / start);
        pose[leg + "Y"] += 4 * left * (1 - left) * Math.min(0.16, start * 0.4);
      }
      if (r * this.since > 9) this.offset = null;
    }
    for (const leg of LEGS) pose[leg + "Y"] = Math.max(0, pose[leg + "Y"]);
    pose.lid = clamp(pose.lid);
    if (dt > 0) for (const k of POSE_KEYS) this.speed[k] = (pose[k] - this.pose[k]) / dt;
    this.pose = pose;
    return pose;
  }
  // One settled frame of a state, for reduced motion and tests.
  settle(state, facing = this.facingGoal) {
    this.action = actionFor(state);
    this.offset = null;
    this.facing = this.facingGoal = facing;
    this.facingSpeed = 0;
    this.time = ACTIONS[this.action].still;
    this.cycles = 0.1;
    this.bodyYaw = facing * rad(74);
    this.pose = this.#raw();
    return this.pose;
  }
}
