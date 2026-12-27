// Renders every clip of one pet and hands the frames to the Mac app, which stores
// them and closes this page. Runs once per pet and app version, in a hidden window.
// Hidden pages get slow timers, so nothing here waits for one.
import { clipsFor, strideFor } from "./clips.mjs";
import { loadManifest, pickPet, spriteSheets } from "./manifest.mjs";

const SCALE = 2; // frames are drawn for Retina; other displays scale them down
const W = 160 * SCALE;
const BELOW = 24; // points kept under the ground line, for paws stretched towards the viewer
const H = (228 + BELOW) * SCALE;
const PER_UNIT = 78 * SCALE;

// frames: bottom-up RGBA pictures of the whole window. Cuts them to the area the
// clip uses and packs them, top-down BGRA, in rows of one sheet.
export function pack(frames, width, height) {
  let [x0, y0, x1, y1] = [width, height, 0, 0];
  for (const frame of frames) {
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (frame[y * width + x] >>> 24 < 2) continue;
        if (x < x0) x0 = x;
        if (x >= x1) x1 = x + 1;
        if (y < y0) y0 = y;
        if (y >= y1) y1 = y + 1;
      }
    }
  }
  if (x1 <= x0) throw new Error("the pet came out blank");
  // Even edges keep whole points on Retina; the spare pixels stop neighbours bleeding in.
  x0 = Math.max(0, (x0 - 2) & ~1);
  y0 = Math.max(0, (y0 - 2) & ~1);
  x1 = Math.min(width, (x1 + 3) & ~1);
  y1 = Math.min(height, (y1 + 3) & ~1);
  const [w, h] = [x1 - x0, y1 - y0];
  const cols = Math.min(frames.length, Math.floor(8192 / w));
  const sheet = new Uint32Array(cols * w * Math.ceil(frames.length / cols) * h);
  frames.forEach((frame, i) => {
    const left = (i % cols) * w;
    const top = Math.floor(i / cols) * h;
    for (let y = 0; y < h; y++) {
      const from = (y1 - 1 - y) * width + x0;
      const to = (top + y) * cols * w + left;
      for (let x = 0; x < w; x++) {
        const p = frame[from + x];
        sheet[to + x] = (p & 0xff00ff00) | ((p & 0xff) << 16) | ((p >>> 16) & 0xff);
      }
    }
  });
  return { sheet, w, h, cols, x: x0 - width / 2, y: y0 - BELOW * SCALE };
}

async function bake3D(entry, send) {
  const { createPetRenderer } = await import("./renderer.mjs");
  const canvas = document.getElementById("pet-canvas");
  const pet = await createPetRenderer({ canvas, entry, reducedMotion: true, ratio: SCALE, below: BELOW });
  const stride = strideFor(pet.leg(), entry.scale ?? 1, PER_UNIT);
  // What he needs first comes first: he appears with the first clip.
  const all = [...clipsFor(-1, stride), ...clipsFor(1, stride)];
  const order = ["rest", "up", "walk", "turn"];
  const rank = (clip) => (order.indexOf(clip.name.replace(/[+-]$/, "")) + 1 || 9);
  for (const clip of all.sort((a, b) => rank(a) - rank(b))) {
    const frames = clip.poses.map((pose) => pet.shoot(pose));
    await send(clip, pack(frames, W, H));
  }
  pet.dispose();
}

// No WebGL: use the flat sprite sheets, which only sit and wave.
async function bakeSprites(manifest, id, send) {
  const sheets = spriteSheets(manifest, id);
  const canvas = new OffscreenCanvas(W, H);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  for (const [name, action] of [["rest", "idle"], ["wave", "wave"]]) {
    if (!sheets[action]) continue;
    const image = new Image();
    image.src = sheets[action];
    await image.decode();
    const cell = image.width / 49;
    for (const side of ["-", "+"]) {
      const frames = Array.from({ length: 49 }, (_, i) => {
        ctx.setTransform(side === "-" ? -1 : 1, 0, 0, -1, side === "-" ? W : 0, H - BELOW * SCALE); // bottom-up, as WebGL reads
        ctx.clearRect(0, 0, W, H);
        ctx.drawImage(image, i * cell, 0, cell, image.height, 8 * SCALE, (228 - 144) * SCALE, 144 * SCALE, 144 * SCALE);
        const { data } = ctx.getImageData(0, 0, W, H);
        for (let k = 0; k < data.length; k += 4) for (let c = 0; c < 3; c++) data[k + c] = (data[k + c] * data[k + 3]) / 255;
        return new Uint32Array(data.buffer);
      });
      await send({ name: name + side, fps: 12, ranges: name === "rest" ? { still: [0, 1], breath: [0, 49] } : { all: [0, 49] } }, pack(frames, W, H));
    }
  }
}

export async function bake(id, send) {
  const manifest = await loadManifest();
  const entry = pickPet(manifest, id);
  try {
    await bake3D(entry, send);
  } catch (error) {
    console.warn("Pet 3D unavailable, using the sprite fallback:", error);
    await bakeSprites(manifest, entry.id, send);
    return `sprites: ${error}`;
  }
  return "3d";
}

if (window.__CW_BAKE__) {
  const { invoke } = window.__TAURI_INTERNALS__;
  const send = ({ name, fps, ranges }, { sheet, ...box }) =>
    invoke("pet_clip", new Uint8Array(sheet.buffer), { headers: { "x-clip": JSON.stringify({ job: window.__CW_BAKE__.job, name, fps, ranges, ...box }) } });
  bake(window.__CW_BAKE__.id, send).then(
    (result) => invoke("pet_baked", { job: window.__CW_BAKE__.job, result, ok: true }),
    (error) => invoke("pet_baked", { job: window.__CW_BAKE__.job, result: String(error), ok: false })
  );
}
