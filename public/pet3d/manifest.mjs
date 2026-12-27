// The pet catalogue: public/pets/manifest.json. One entry plus one model file is
// all it takes to add a pet; see docs/adding-a-pet.md.
export const PET_KEY = "cw:pet-id"; // localStorage: the chosen pet
const ID = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const LOCAL = /^\/pets\/[a-z0-9-]+(\/[\w.-]+)*$/; // shipped with the app, never remote

// Throws with a readable reason when the file is unusable as a whole; a single
// bad entry is dropped so one broken pet cannot take the others down.
export function parseManifest(json) {
  if (!json || !Array.isArray(json.pets)) throw new Error("pet manifest has no pets list");
  const seen = new Set();
  const problems = [];
  const pets = json.pets.filter((pet) => {
    const bad = checkPet(pet) || (seen.has(pet.id) && `duplicate id ${pet.id}`);
    if (bad) problems.push(bad);
    else seen.add(pet.id);
    return !bad;
  });
  if (!pets.length) throw new Error(`pet manifest has no usable pet: ${problems.join("; ")}`);
  return { pets, problems, fallback: pets.find((pet) => pet.id === json.default) || pets[0] };
}

function checkPet(pet) {
  if (!pet || !ID.test(pet.id || "")) return `invalid pet id ${JSON.stringify(pet?.id)}`;
  if (!pet.name || typeof pet.name !== "string") return `${pet.id}: missing name`;
  if (!LOCAL.test(pet.model || "") || !pet.model.endsWith(".glb")) return `${pet.id}: model must be a local /pets/….glb path`;
  if (pet.sprites !== undefined) {
    const sheets = Object.values(pet.sprites || {});
    if (!pet.sprites?.idle || !sheets.every((url) => typeof url === "string" && LOCAL.test(url))) return `${pet.id}: sprites must list local /pets/… sheets, at least idle`;
    if (!pet.spritesSource) return `${pet.id}: spritesSource is required with sprites`;
  }
  if (pet.scale !== undefined && !(pet.scale >= 0.5 && pet.scale <= 1.5)) return `${pet.id}: scale must be between 0.5 and 1.5`;
  if (!pet.source || !pet.license) return `${pet.id}: source and license are required`;
  return null;
}

// Unknown or removed ids (an old choice in localStorage) get the default pet.
export const pickPet = (manifest, id) => manifest.pets.find((pet) => pet.id === id) || manifest.fallback;

// { action: url } for the sprite fallback: the pet's own sheets, else the default
// pet's. Only listed sheets exist; other actions show idle.
export const spriteSheets = (manifest, id) => pickPet(manifest, id).sprites || manifest.fallback.sprites || {};

export async function loadManifest(url = "/pets/manifest.json") {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`pet manifest: HTTP ${res.status}`);
  return parseManifest(await res.json());
}
