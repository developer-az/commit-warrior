# Adding a pet

Desktop pets are drawn from a small 3D model: live on Windows, and once into
ready-made frames on macOS. All pets share one
renderer, one skeleton and one set of actions (idle, walk, wave, jump, sleep,
carry), so a new pet needs **one manifest entry and one model file**. There is
nothing to animate and nothing to pay for.

## 1. Make the model

The quickest way is a recipe, a JSON file with proportions, fur lengths and colours:

1. Copy `assets/pet-source/sir-commits/recipe.json` (upright ears, stripes) or
   `assets/pet-source/captain-merge/recipe.json` (folded ears, longer muzzle) to
   `assets/pet-source/<id>/recipe.json` and set its `id`.
2. Change what makes the pet itself:
   - `palette`: coat, eye, nose, collar and charm colours; `collar`: where the collar sits
   - `head`: skull, cheeks, muzzle, eyes; `ear.type` is `upright` or `folded`
   - `body`, `tail`, `joints`: build and leg length. Give joints for the left side
     only; the right side is mirrored. The ground is `y = 0`, the pet looks along `+z`.
   - `fur`: hair length per region; `stripes`: 0 (plain) to 1; `white`: where the
     muzzle, bib, belly and socks turn white
3. Run `node scripts/build-pet-models.mjs <id>`. It writes
   `public/pets/<id>/model.glb` (about 0.7 MB) in a second.

A model from elsewhere works too, if its licence allows shipping it, it is a GLB
under 1.5 MB and it has: the bones in `public/pet3d/rig.mjs`, in that order, with
no rest rotation; one skinned mesh named `coat` with `COLOR_0` (square root of
linear colour, hair length in alpha) and `_FLOW` (comb direction); two eye nodes
named `eyeL` and `eyeR` using a material named `eye`.

## 2. Add the manifest entry

In `public/pets/manifest.json`:

```json
{
  "id": "lady-rebase",
  "name": "Lady Rebase",
  "about": "grey kitten with white socks",
  "model": "/pets/lady-rebase/model.glb",
  "source": "Original geometry, built from assets/pet-source/lady-rebase/recipe.json",
  "license": "ISC, same as this project"
}
```

`source` and `license` are required. `scale` (0.5 to 1.5) is optional.

## 3. Check it

`npm test` loads every pet in the manifest, checks its skeleton and plays every
action on it. To look at it, run `npm start`, open `/pet.html?test=1` in a narrow
window, and pick the pet under **Character** in the menu of `/widget.html` in a second
window. The choice is stored in `localStorage` as `cw:pet-id`, and the pet window
follows it live.

## How it fits together

| File | Role |
| --- | --- |
| `public/pet3d/rig.mjs` | the shared skeleton |
| `public/pet3d/motion.mjs` | actions, gait, leg IK and blending (plain maths, tested in Node) |
| `public/pet3d/renderer.mjs`, `shaders.mjs` | WebGL drawing: shell fur, eyes and eyelids, shadow, frame pacing |
| `public/pet3d/manifest.mjs` | manifest checks and pet choice |
| `public/pet3d/clips.mjs` | macOS: the actions cut into short clips that join up |
| `public/pet3d/bake.mjs` | macOS: renders the clips once, in a hidden page |
| `src-tauri/src/pet.rs` | macOS: plays the clips; behaviour, bubble, dragging |
| `public/pet.js` | Windows: states, bubble, roaming, dragging, fallbacks |
| `scripts/pet-model.mjs` | recipe to GLB |
| `scripts/vendor-three.mjs` | rebuilds the local three.js bundle (MIT) |

A new action goes in `ACTIONS` in `motion.mjs` and works for every pet at once. For
macOS, also give it a clip in `clips.mjs` and play it in `pet.rs`. The frames are kept
in `~/Library/Caches/com.developeraz.commitwarrior/pets` and are made again when the
model, the renderer or a clip changes.
If WebGL or the chosen model fails at startup, the window shows Sir Commits' idle
and wave sprite sheets in `public/pets/sir-commits`, whichever pet was chosen,
then the drawing inside `pet.html`. A model that fails while switching leaves the
current pet on screen.
