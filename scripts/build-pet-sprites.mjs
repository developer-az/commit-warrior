// Build transparent sprite sheets from the generated action clips.
//
//   node scripts/build-pet-sprites.mjs            (all clips present)
//   node scripts/build-pet-sprites.mjs idle wave  (only the named clips)
//
// Each assets/pet-source/sir-commits/<action>.mp4 (97 frames @24fps) becomes
// public/pets/sir-commits/<action>-sheet.webp: background color sampled from
// the clip's corner, chroma-keyed to transparency, downscaled to 256px,
// sampled at 12fps (49 frames) and tiled into a single-row sheet. pet.js
// animates it with CSS steps(), which fully replaces each frame — unlike
// animated WebP, whose disposal flags left ghost frames stacked behind the
// moving sprite in browsers/WebView2.
//
// Framing: pass 1 measures the alpha bounding box of every frame of every
// clip; pass 2 crops all clips to a shared horizontal rect (same scale and
// center in every state) and pads back to a 256px square bottom-aligned
// per clip — each clip's own lowest foot pixel lands on the cell's bottom
// edge. Bottoms differ per clip (grounded states share y=229; carry
// dangles to y=250), so a single global union would leave grounded feet
// floating ~10% of a cell above the surface they stand on.
import { execFile, spawn } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { promisify } from "node:util";

const run = promisify(execFile);
const SRC = "assets/pet-source/sir-commits"; // generated MP4s (not shipped)
const OUT = "public/pets/sir-commits"; // sprite sheets (shipped with the app)
const ALL = ["idle", "wave", "jump", "sleep", "carry"];
const FRAMES = 49; // 97 source frames @24fps -> 49 @12fps (every 2nd)
const SIZE = 256;
const wanted = (process.argv.slice(2).length ? process.argv.slice(2) : ALL).filter((a) =>
  existsSync(`${SRC}/${a}.mp4`)
);
if (!wanted.length) {
  console.log("no source clips found, nothing to build");
  process.exit(0);
}

async function sampleCornerColor(input) {
  const { stdout } = await run("ffmpeg", [
    "-v", "error", "-i", input, "-frames:v", "1",
    "-vf", "crop=4:4:4:4,format=rgb24", "-f", "rawvideo", "-",
  ], { maxBuffer: 1024 * 1024, encoding: "buffer" });
  const [r, g, b] = stdout;
  return [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
}

// colorkey (RGB distance), NOT chromakey (chroma distance): the shield is
// magenta-family purple, so chromakey gave it ~50% alpha (measured) and
// washed it out. With colorkey similarity 0.20 the shield measures alpha
// ~252 while the backdrop measures ~0 (measured on jump frame 48).
const keyFilter = (color) =>
  `fps=12,colorkey=color=0x${color}:similarity=0.20:blend=0.02,scale=${SIZE}:${SIZE}:flags=lanczos,format=rgba`;

function decodeFrames(input, filter) {
  return new Promise((resolve, reject) => {
    const proc = spawn("ffmpeg", ["-v", "error", "-i", input, "-vf", filter, "-f", "rawvideo", "-"]);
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

const colors = new Map();
for (const a of wanted) colors.set(a, await sampleCornerColor(`${SRC}/${a}.mp4`));

// Pass 1: per-clip alpha bounding boxes + the shared horizontal union.
const boxes = new Map();
let unionX0 = SIZE;
let unionX1 = -1;
for (const a of wanted) {
  const raw = await decodeFrames(`${SRC}/${a}.mp4`, keyFilter(colors.get(a)));
  const b = { x0: SIZE, y0: SIZE, x1: -1, y1: -1 };
  for (let off = 3; off < raw.length; off += 4) {
    if (raw[off] <= 16) continue;
    const px = (off - 3) / 4;
    const x = px % SIZE;
    const y = Math.floor(px / SIZE) % SIZE;
    if (x < b.x0) b.x0 = x;
    if (x > b.x1) b.x1 = x;
    if (y < b.y0) b.y0 = y;
    if (y > b.y1) b.y1 = y;
  }
  boxes.set(a, b);
  if (b.x0 < unionX0) unionX0 = b.x0;
  if (b.x1 > unionX1) unionX1 = b.x1;
  console.log(`${a} content box: x ${b.x0}..${b.x1}  y ${b.y0}..${b.y1}`);
}
const PAD_X = 6;
const PAD_BOTTOM = 2;
const cx0 = Math.max(0, unionX0 - PAD_X);
const cw = Math.min(SIZE - cx0, unionX1 - unionX0 + 1 + PAD_X * 2);
console.log(`shared crop x=${cx0} w=${cw}; per-clip bottoms padded to cell bottom`);

// Pass 2: crop to the shared rect, pad back to a bottom-aligned square, tile.
for (const action of wanted) {
  const input = `${SRC}/${action}.mp4`;
  const output = `${OUT}/${action}-sheet.webp`;
  // Per-clip crop height: from the top of the frame to just below this
  // clip's own lowest foot pixel, then bottom-align in the square cell.
  const ch = Math.min(SIZE, boxes.get(action).y1 + PAD_BOTTOM + 1);
  const filter =
    `${keyFilter(colors.get(action))},crop=${cw}:${ch}:${cx0}:0,` +
    `pad=${SIZE}:${SIZE}:floor((${SIZE}-${cw})/2):${SIZE - ch}:color=0x00000000,` +
    `tile=${FRAMES}x1:padding=0:margin=0`;
  await run("ffmpeg", [
    "-y", "-v", "error", "-i", input,
    "-vf", filter, "-frames:v", "1",
    // compression_level 2: level 6 took ~5 min/clip for a negligible size
    // difference at 256px.
    "-c:v", "libwebp", "-lossless", "0", "-quality", "85", "-compression_level", "2",
    "-an", output,
  ], { maxBuffer: 64 * 1024 * 1024 });
  console.log(`built ${output} (keyed 0x${colors.get(action)}, ${statSync(output).size} bytes)`);
}
