// Build transparent sprite sheets from the generated action clips.
//
//   node scripts/build-pet-sprites.mjs            (all clips present)
//   node scripts/build-pet-sprites.mjs idle wave  (only the named clips)
//
// Each assets/pet-source/sir-commits/<action>.mp4 (97 frames @24fps) becomes
// public/pets/sir-commits/<action>-sheet.webp: decoded at 12fps (49 frames) and
// 256px, blue-screen keyed in pet-keying.mjs, then tiled into a single-row sheet
// that pet.js plays with WAAPI steps() (which fully replaces each frame, unlike
// animated WebP whose disposal flags left ghost frames in WebViews).
//
// Framing is per clip: each clip is cropped to its own alpha bounding box,
// centered horizontally and bottom-aligned 2px above the cell's bottom edge, so
// every state stands on the same ground line without one wide pose (walk)
// shrinking the sitting poses.
import { execFile, spawn } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { estimateKey, keyBlueScreenFrame } from "./pet-keying.mjs";

const run = promisify(execFile);
const SRC = "assets/pet-source/sir-commits"; // generated MP4s (not shipped)
const OUT = "public/pets/sir-commits"; // sprite sheets (shipped with the app)
const ALL = ["idle", "walk", "wave", "jump", "sleep", "carry"];
const FRAMES = 49; // 97 source frames @24fps -> 49 @12fps (every 2nd)
const SIZE = 256;
const CELL = SIZE * SIZE * 4;
const PAD_BOTTOM = 2;
const wanted = (process.argv.slice(2).length ? process.argv.slice(2) : ALL).filter((a) =>
  existsSync(`${SRC}/${a}.mp4`)
);
if (!wanted.length) {
  console.log("no source clips found, nothing to build");
  process.exit(0);
}

function decodeFrames(input) {
  return new Promise((resolve, reject) => {
    const proc = spawn("ffmpeg", [
      "-v", "error", "-i", input,
      "-vf", `fps=12,scale=${SIZE}:${SIZE}:flags=lanczos,format=rgba`,
      "-frames:v", String(FRAMES), "-f", "rawvideo", "-",
    ]);
    const chunks = [];
    let stderr = "";
    proc.stdout.on("data", (d) => chunks.push(d));
    proc.stderr.on("data", (d) => (stderr += d));
    proc.on("error", reject);
    proc.on("close", (code) =>
      code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(`ffmpeg failed (${code}): ${stderr.slice(0, 300)}`))
    );
  });
}

const work = await mkdtemp(join(tmpdir(), "cw-pet-sprites-"));
try {
  for (const action of wanted) {
    const raw = await decodeFrames(`${SRC}/${action}.mp4`);
    const got = raw.length / CELL;
    if (got < 1) throw new Error(`${action}: no frames decoded`);
    if (got > FRAMES) raw.fill(0, FRAMES * CELL); // trim extra frames
    if (got < FRAMES) {
      // fps=12 can land one frame short on a 97-frame 24fps clip; hold the last.
      const last = raw.subarray((Math.floor(got) - 1) * CELL, Math.floor(got) * CELL);
      const padded = Buffer.alloc(FRAMES * CELL);
      raw.copy(padded, 0, 0, Math.floor(got) * CELL);
      for (let f = Math.floor(got); f < FRAMES; f++) last.copy(padded, f * CELL);
      raw.fill(0);
      padded.copy(raw);
      console.log(`${action}: padded ${Math.floor(got)} -> ${FRAMES} frames`);
    }

    // Key every frame and measure the alpha union across the clip.
    const b = { x0: SIZE, y0: SIZE, x1: -1, y1: -1 };
    for (let f = 0; f < FRAMES; f++) {
      const frame = raw.subarray(f * CELL, (f + 1) * CELL);
      keyBlueScreenFrame(frame, SIZE, { key: estimateKey(frame, SIZE) });
      for (let y = 0; y < SIZE; y++) {
        for (let x = 0; x < SIZE; x++) {
          if (frame[(y * SIZE + x) * 4 + 3] <= 16) continue;
          if (x < b.x0) b.x0 = x;
          if (x > b.x1) b.x1 = x;
          if (y < b.y0) b.y0 = y;
          if (y > b.y1) b.y1 = y;
        }
      }
    }
    if (b.x1 < 0) throw new Error(`${action}: keyed frames are empty`);
    const cw = b.x1 - b.x0 + 1;
    const ch = b.y1 - b.y0 + 1;
    if (cw > SIZE || ch > SIZE - PAD_BOTTOM) {
      throw new Error(
        `${action}: content ${cw}x${ch} does not fit a ${SIZE}px cell (bounds ` +
          `x ${b.x0}..${b.x1}, y ${b.y0}..${b.y1}); scale the clip down first`
      );
    }
    console.log(`${action} content box: x ${b.x0}..${b.x1}  y ${b.y0}..${b.y1}`);

    // Tile the cropped, centered, bottom-aligned frames into one row.
    const sheetW = SIZE * FRAMES;
    const sheet = Buffer.alloc(sheetW * SIZE * 4);
    const dstX = Math.floor((SIZE - cw) / 2);
    const dstY = SIZE - PAD_BOTTOM - ch;
    for (let f = 0; f < FRAMES; f++) {
      const frame = raw.subarray(f * CELL, (f + 1) * CELL);
      for (let row = 0; row < ch; row++) {
        const src = ((b.y0 + row) * SIZE + b.x0) * 4;
        const dst = ((dstY + row) * sheetW + f * SIZE + dstX) * 4;
        frame.copy(sheet, dst, src, src + cw * 4);
      }
    }

    const rawPath = join(work, `${action}.rgba`);
    const pngPath = join(work, `${action}.png`);
    const output = `${OUT}/${action}-sheet.webp`;
    await writeFile(rawPath, sheet);
    await run("ffmpeg", [
      "-y", "-v", "error",
      "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${sheetW}x${SIZE}`, "-i", rawPath,
      "-frames:v", "1", "-c:v", "png", "-pred", "mixed", pngPath,
    ], { maxBuffer: 64 * 1024 * 1024 });
    // cwebp (not ffmpeg: the Homebrew ffmpeg bottle has no libwebp encoder).
    // -m 2 matches the old compression_level 2; level 6 was ~5 min/clip.
    await run("cwebp", [
      "-quiet", "-q", "85", "-m", "2", "-alpha_q", "100", "-metadata", "none",
      pngPath, "-o", output,
    ]);
    console.log(`built ${output} (${statSync(output).size} bytes)`);
  }
} finally {
  await rm(work, { recursive: true, force: true });
}
