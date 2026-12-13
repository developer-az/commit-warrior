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
// moving sprite in browsers/WebView2. Full frames are kept (no per-clip
// cropping) so every action shares the key pose's framing and scale.
import { execFile } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { promisify } from "node:util";

const run = promisify(execFile);
const SRC = "assets/pet-source/sir-commits"; // generated MP4s (not shipped)
const OUT = "public/pets/sir-commits"; // sprite sheets (shipped with the app)
const ALL = ["idle", "wave", "jump", "sleep", "carry"];
const FRAMES = 49; // 97 source frames @24fps -> 49 @12fps (every 2nd)
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : ALL;

async function sampleCornerColor(input) {
  const { stdout } = await run("ffmpeg", [
    "-v", "error", "-i", input, "-frames:v", "1",
    "-vf", "crop=4:4:4:4,format=rgb24", "-f", "rawvideo", "-",
  ], { maxBuffer: 1024 * 1024, encoding: "buffer" });
  const [r, g, b] = stdout;
  return [r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("");
}

for (const action of wanted) {
  const input = `${SRC}/${action}.mp4`;
  const output = `${OUT}/${action}-sheet.webp`;
  if (!existsSync(input)) {
    console.log(`skip ${action}: ${input} not generated yet`);
    continue;
  }
  const color = await sampleCornerColor(input);
  // colorkey (RGB distance), NOT chromakey (chroma distance): the shield
  // is magenta-family purple, so chromakey gave it ~50% alpha (measured)
  // and washed it out. With colorkey similarity 0.20 the shield measures
  // alpha ~252 while the backdrop measures ~0. compression_level 2:
  // level 6 took ~5 min/clip for a negligible size difference at 256px.
  const filter =
    `fps=12,colorkey=color=0x${color}:similarity=0.20:blend=0.02,` +
    `scale=256:256:flags=lanczos,format=rgba,tile=${FRAMES}x1:padding=0:margin=0`;
  await run("ffmpeg", [
    "-y", "-v", "error", "-i", input,
    "-vf", filter, "-frames:v", "1",
    "-c:v", "libwebp", "-lossless", "0", "-quality", "85", "-compression_level", "2",
    "-an", output,
  ], { maxBuffer: 64 * 1024 * 1024 });
  console.log(`built ${output} (keyed 0x${color}, ${statSync(output).size} bytes)`);
}
