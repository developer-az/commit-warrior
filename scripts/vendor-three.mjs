// Rebuild public/vendor/three-pet.min.mjs: the parts of three.js the pet renderer
// uses, tree-shaken into one local file so the app works offline. Downloads the
// pinned packages into a temp folder; nothing is added to package.json.
//   node scripts/vendor-three.mjs
import { execFileSync } from "node:child_process";
import { copyFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const THREE = "0.188.0";
const ESBUILD = "0.28.2";
const OUT = join(process.cwd(), "public/vendor");
const ENTRY = `
export { WebGLRenderer, Scene, PerspectiveCamera, ShaderMaterial, Mesh, SkinnedMesh, Group, InstancedBufferGeometry, PlaneGeometry, Color, Vector2, Vector3, Vector4, Quaternion, GLSL3 } from "three";
export { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
`;
const dir = await mkdtemp(join(tmpdir(), "cw-three-"));
try {
  const run = (cmd, args) => execFileSync(cmd, args, { cwd: dir, stdio: "inherit" });
  await writeFile(join(dir, "package.json"), '{"private":true}');
  await writeFile(join(dir, "entry.mjs"), ENTRY);
  run("npm", ["install", "--silent", `three@${THREE}`, `esbuild@${ESBUILD}`]);
  run(join(dir, "node_modules/.bin/esbuild"), ["entry.mjs", "--bundle", "--minify", "--format=esm", "--legal-comments=inline", `--outfile=${join(OUT, "three-pet.min.mjs")}`]);
  await copyFile(join(dir, "node_modules/three/LICENSE"), join(OUT, "three-LICENSE.txt"));
} finally {
  await rm(dir, { recursive: true, force: true });
}
