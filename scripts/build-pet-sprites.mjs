// Build transparent animated WebP sprites from the generated action clips.
//
//   node scripts/build-pet-sprites.mjs            (all clips present)
//   node scripts/build-pet-sprites.mjs idle wave  (only the named clips)
//
// Each assets/pet-source/sir-commits/<action>.mp4 becomes a public <action>.webp:
// background color sampled from the clip's corner, chroma-keyed to
// transparency, downscaled to 12 fps / 256px, looping. Full frames are
// kept (no per-clip cropping) so every action shares the key pose's
// framing and switching states never changes Sir Commits' scale.
import { execFile } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { promisify } from "node:util";

const run = promisify(execFile);
const SRC = "assets/pet-source/sir-commits"; // generated MP4s (not shipped)
const OUT = "public/pets/sir-commits"; // WebP sprites (shipped with the app)
const ALL = ["idle", "wave", "jump", "sleep", "carry"];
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
  const output = `${OUT}/${action}.webp`;
  if (!existsSync(input)) {
    console.log(`skip ${action}: ${input} not generated yet`);
    continue;
  }
  const color = await sampleCornerColor(input);
  // similarity 0.15 was tuned on the idle clip: 0.08 leaves a thick pink
  // fringe, 0.22+ starts keying out the purple shield.
  const filter =
    `fps=12,chromakey=color=0x${color}:similarity=0.15:blend=0.25,` +
    `scale=256:256:flags=lanczos,format=rgba`;
  await run("ffmpeg", [
    "-y", "-v", "error", "-i", input,
    "-vf", filter,
    // compression_level 2 (not 6): level 6 took ~5 min per 48-frame clip
    // for a negligible size difference at 256px.
    "-c:v", "libwebp", "-lossless", "0", "-quality", "82", "-compression_level", "2",
    "-loop", "0", "-an", output,
  ], { maxBuffer: 64 * 1024 * 1024 });
  console.log(`built ${output} (keyed 0x${color}, ${statSync(output).size} bytes)`);
}
