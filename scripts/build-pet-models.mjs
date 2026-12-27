// Build the shipped pet models from their recipes (free, offline, repeatable):
//   node scripts/build-pet-models.mjs            all recipes
//   node scripts/build-pet-models.mjs sir-commits
// assets/pet-source/<id>/recipe.json -> public/pets/<id>/model.glb
import { existsSync } from "node:fs";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { buildPetGlb } from "./pet-model.mjs";

const SRC = "assets/pet-source";
const wanted = process.argv.slice(2);
for (const id of wanted.length ? wanted : await readdir(SRC)) {
  const file = `${SRC}/${id}/recipe.json`;
  if (!existsSync(file)) {
    if (wanted.length) throw new Error(`no recipe at ${file}`);
    continue;
  }
  const { glb, vertices, triangles } = buildPetGlb(JSON.parse(await readFile(file, "utf8")));
  await mkdir(`public/pets/${id}`, { recursive: true });
  await writeFile(`public/pets/${id}/model.glb`, glb);
  console.log(`public/pets/${id}/model.glb  ${(glb.length / 1024).toFixed(0)} KB, ${vertices} vertices, ${triangles} triangles`);
}
