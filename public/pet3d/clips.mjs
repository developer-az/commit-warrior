// The pet's life as short clips that all start and end sitting still. The Mac app
// renders them once (bake.mjs), keeps the frames and plays those, so nothing is
// computed while he is on screen. Pure maths, like motion.mjs, which it builds on.
import { ACTIONS, GAIT, POSE_KEYS } from "./motion.mjs";
import { LEGS } from "./rig.mjs";

const rad = (deg) => (deg * Math.PI) / 180;
const smooth = (t) => {
  const v = Math.min(1, Math.max(0, t));
  return v * v * v * (v * (6 * v - 15) + 10);
};
const at = (n, make) => Array.from({ length: n }, (_, i) => make(i));

const act = (name, t, dir, ctx) => {
  const pose = ACTIONS[name].pose(t, { cycles: 0, facing: dir, yaw: 0, ...ctx });
  return { ...pose, yaw: pose.yaw * dir };
};
// Sitting still; `breath` is 0 to 1.
export const rest = (dir, breath = 0) => {
  const pose = act("idle", 0, dir);
  pose.breath = breath;
  pose.chest += rad(1.1) * breath;
  pose.headPitch += rad(0.8) * breath;
  pose.frontLY += 0.02 * breath;
  pose.frontRY += 0.02 * breath;
  return pose;
};
export const walkPose = (dir, cycles) => act("walk", cycles * 2, dir, { cycles, yaw: rad(74) * dir });

// From one pose to another. Paws that have to travel step instead of sliding.
export function blend(from, to, t) {
  const e = smooth(t);
  const pose = Object.fromEntries(POSE_KEYS.map((k) => [k, from[k] + (to[k] - from[k]) * e]));
  for (const leg of LEGS) {
    const way = Math.hypot(to[leg + "X"] - from[leg + "X"], to[leg + "Z"] - from[leg + "Z"]);
    if (way > 0.05) pose[leg + "Y"] += 4 * e * (1 - e) * Math.min(0.16, way * 0.4);
  }
  return pose;
}

const CARRY_SECONDS = (Math.PI * 2) / 2.6;

// stridePx: whole screen pixels the window moves per walk cycle. The walk has one
// frame per two pixels, so a planted paw stays on its spot exactly.
// Returns [{ name, fps, poses, ranges? }]; names end in + (facing right) or -.
export function clipsFor(dir, stridePx) {
  const sit = rest(dir);
  const side = dir < 0 ? "-" : "+";
  const clip = (name, fps, poses, ranges) => ({ name: name + side, fps, poses, ranges: ranges || { all: [0, poses.length] } });
  const tilt = (roll, yaw) => ({ ...sit, headRoll: sit.headRoll + rad(roll), headYaw: sit.headYaw + rad(yaw), tailBend: sit.tailBend + rad(4) * dir });
  const wave = (t) => {
    const pose = act("wave", t, dir);
    const base = act("idle", t + 0.9, dir);
    return Object.fromEntries(POSE_KEYS.map((k) => [k, sit[k] + pose[k] - base[k]]));
  };
  const jump = (t) => {
    const air = act("jump", Math.max(0, t), dir);
    return t < 0.1 ? blend(sit, air, (t + 0.2) / 0.3) : blend(air, sit, (t - 0.95) / 0.5);
  };
  const still = [
    sit,
    ...at(5, (i) => ({ ...sit, lid: Math.sin(((i + 1) / 6) * Math.PI) ** 0.7 })),
    ...at(14, (i) => rest(dir, 0.5 - 0.5 * Math.cos(((i + 1) / 14) * Math.PI))),
    ...at(8, (i) => ({ ...sit, earL: Math.sin(((i + 1) / 9) * Math.PI * 2) ** 2 * (i < 4 ? 1 : 0.7) })),
  ];
  const list = [
    clip("rest", 24, still, { still: [0, 1], blink: [1, 6], breath: [6, 20], ear: [20, 28] }),
    clip("up", 30, at(18, (i) => blend(sit, walkPose(dir, 0), (i + 1) / 18))),
    clip("walk", 24, at(stridePx / 2, (i) => walkPose(dir, ((i + 1) * 2) / stridePx))),
    clip("carry", 24, at(58, (i) => ({ ...act("carry", (i / 58) * CARRY_SECONDS, dir), breath: 0.5 - 0.5 * Math.cos((i / 58) * Math.PI * 2) }))),
    clip("drop", 30, at(12, (i) => blend(act("carry", 0, dir), sit, (i + 1) / 12))),
    clip("jump", 30, at(50, (i) => jump(-0.2 + (i + 1) / 30))),
    clip("wave", 24, at(70, (i) => wave((i + 1) / 24))),
    clip("look", 24, at(24, (i) => blend(sit, tilt(-15, 5), (i + 1) / 24))),
    clip("peek", 24, at(20, (i) => blend(sit, tilt(9, -7), (i + 1) / 20))),
    clip("nap", 20, at(64, (i) => blend(sit, act("sleep", (i + 1) / 20, dir), (i + 1) / 18))),
    // Picks up where the nap ends and is one whole breath long.
    clip("sleep", 8, at(38, (i) => act("sleep", 3.2 + ((i + 1) / 38) * 4.8, dir))),
  ];
  if (dir > 0) list.push({ ...clip("turn", 30, at(15, (i) => blend(rest(1), rest(-1), (i + 1) / 16))), name: "turn" });
  return list;
}

// Whole, even pixels per walk cycle for a pet whose legs are `leg` units long.
export const strideFor = (leg, scale, pxPerUnit) => Math.max(8, 2 * Math.round((GAIT.stride * leg * scale * pxPerUnit) / 2));
