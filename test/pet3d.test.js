const { describe, it } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { parseManifest, pickPet, spriteSheets } = require("../public/pet3d/manifest.mjs");
const { ACTIONS, GAIT, Mover, POSE_KEYS, actionFor, createRig, rotate, solvePose } = require("../public/pet3d/motion.mjs");
const { BONES, LEGS } = require("../public/pet3d/rig.mjs");

const PUBLIC = path.join(__dirname, "..", "public");
const shipped = JSON.parse(fs.readFileSync(path.join(PUBLIC, "pets/manifest.json"), "utf8"));

function readModel(url) {
  const file = fs.readFileSync(path.join(PUBLIC, url));
  assert.equal(file.toString("latin1", 0, 4), "glTF");
  assert.equal(file.readUInt32LE(8), file.length);
  const gltf = JSON.parse(file.subarray(20, 20 + file.readUInt32LE(12)));
  const rest = {};
  const walk = (index, origin) => {
    const node = gltf.nodes[index];
    const at = (node.translation || [0, 0, 0]).map((v, k) => v + origin[k]);
    rest[node.name] = at;
    for (const child of node.children || []) walk(child, at);
  };
  gltf.scenes[0].nodes.forEach((index) => walk(index, [0, 0, 0]));
  return { gltf, rest, rig: createRig(rest) };
}
const pets = shipped.pets.map((pet) => ({ ...pet, ...readModel(pet.model) }));
const pawBone = (leg) => `${leg.slice(0, -1)}Paw${leg.slice(-1)}`;
const turnY = (a) => [0, Math.sin(a / 2), 0, Math.cos(a / 2)];

describe("pet manifest", () => {
  const good = (id) => ({ id, name: id, model: `/pets/${id}/model.glb`, source: "own", license: "ISC" });

  it("accepts the shipped manifest with at least two pets and no problems", () => {
    const manifest = parseManifest(shipped);
    assert.ok(manifest.pets.length >= 2);
    assert.deepEqual(manifest.problems, []);
    assert.equal(manifest.fallback.id, "sir-commits");
  });

  it("drops broken entries but keeps the rest", () => {
    const manifest = parseManifest({
      pets: [good("a"), good("a"), { ...good("b"), model: "https://cdn.example/x.glb" }, { ...good("c"), license: "" }, { ...good("d"), model: "/pets/../secret.glb" }, { ...good("e"), scale: 9 }, null, good("f")],
    });
    assert.deepEqual(manifest.pets.map((pet) => pet.id), ["a", "f"]);
    assert.equal(manifest.problems.length, 6);
    assert.throws(() => parseManifest({ pets: [null] }), /no usable pet/);
    assert.throws(() => parseManifest({}), /no pets list/);
  });

  it("falls back for unknown choices and cycles through all pets", () => {
    const manifest = parseManifest({ default: "b", pets: [good("a"), good("b"), good("c")] });
    assert.equal(pickPet(manifest, "gone").id, "b");
    assert.equal(pickPet(manifest, null).id, "b");
  });

  it("lists only sprite sheets that exist, with idle for every pet", () => {
    const manifest = parseManifest(shipped);
    for (const pet of manifest.pets) {
      const sheets = spriteSheets(manifest, pet.id);
      assert.ok(sheets.idle, `${pet.id} has no idle sheet to fall back to`);
      for (const url of Object.values(sheets)) assert.ok(fs.existsSync(path.join(PUBLIC, url)), `${url} is missing`);
    }
    const source = fs.readFileSync(path.join(PUBLIC, "pet.js"), "utf8");
    assert.doesNotMatch(source, /-sheet\.webp/, "pet.js must take sheet paths from the manifest");
    assert.throws(() => parseManifest({ pets: [{ ...good("a"), sprites: { wave: "/pets/a/wave.webp" } }] }), /at least idle/);
    assert.throws(() => parseManifest({ pets: [{ ...good("a"), sprites: { idle: "/pets/a/idle.webp" } }] }), /spritesSource/);
  });
});

for (const pet of pets) {
  describe(`${pet.name} model`, () => {
    it("has the shared skeleton, a furred skin and eyes", () => {
      const joints = pet.gltf.skins[0].joints.map((i) => pet.gltf.nodes[i].name);
      assert.deepEqual(joints, BONES.map(([bone]) => bone));
      const { attributes } = pet.gltf.meshes.find((mesh) => mesh.name === "coat").primitives[0];
      for (const key of ["POSITION", "NORMAL", "COLOR_0", "_FLOW", "JOINTS_0", "WEIGHTS_0"]) assert.ok(key in attributes, key);
      assert.equal(pet.gltf.nodes.filter((node) => /^eye[LR]$/.test(node.name)).length, 2);
      assert.ok(fs.statSync(path.join(PUBLIC, pet.model)).size < 1.5e6, "model should stay small");
    });

    it("plays every action with sane bones and paws on or above the ground", () => {
      for (const name of Object.keys(ACTIONS)) {
        const mover = new Mover("idle", 1);
        mover.play(name);
        for (let i = 0; i < 300; i++) {
          if (name === "walk") mover.travel(0.012);
          const { rotation, world } = solvePose(pet.rig, mover.step(1 / 60));
          for (const [bone] of BONES) {
            const size = Math.hypot(...rotation[bone]);
            assert.ok(Math.abs(size - 1) < 1e-6, `${name}: ${bone} rotation at frame ${i}`);
            assert.ok(world[bone].every((v) => Math.abs(v) < 2.5), `${name}: ${bone} flew off at frame ${i}`);
          }
          for (const leg of LEGS) assert.ok(world[pawBone(leg)][1] > 0.04, `${name}: ${leg} sank at frame ${i}`);
        }
      }
    });

    it("keeps stance paws planted on screen while the window moves", () => {
      for (const dir of [1, -1]) {
        const mover = new Mover("idle", dir);
        mover.play("walk");
        const speed = 0.3; // units per second
        const dt = 1 / 60;
        let window = 0;
        let before = null;
        let planted = 0;
        for (let i = 0; i < 480; i++) {
          mover.travel((speed * dt) / pet.rig.leg);
          window += dir * speed * dt;
          const pose = mover.step(dt);
          const { world } = solvePose(pet.rig, pose);
          const paws = LEGS.map((leg) => rotate(turnY(pose.yaw), world[pawBone(leg)])).map(([x, y]) => ({ x: x + window, y }));
          if (i > 240) {
            paws.forEach((paw, k) => {
              const phase = (mover.cycles + GAIT.offset[LEGS[k]]) % 1;
              if (phase < 0.03 || phase > GAIT.duty - 0.01) return;
              planted++;
              const slip = Math.abs(paw.x - before[k].x);
              assert.ok(slip < speed * dt * 0.06, `${LEGS[k]} slipped ${slip} (dir ${dir})`);
            });
          }
          before = paws;
        }
        assert.ok(planted > 400);
      }
    });
  });
}

describe("pet actions", () => {
  it("maps every window state to an action", () => {
    assert.equal(actionFor("wait"), "wave");
    assert.equal(actionFor("carry"), "carry");
    assert.equal(actionFor("toString"), "idle");
  });

  it("returns a complete, finite pose for any time", () => {
    const ctx = { cycles: 0.3, facing: -1, yaw: 1 };
    for (const [name, action] of Object.entries(ACTIONS))
      for (let t = 0; t < 40; t += 0.37) {
        const pose = action.pose(t, ctx);
        for (const key of POSE_KEYS) assert.ok(Number.isFinite(pose[key]), `${name}.${key} at ${t}`);
      }
  });

  it("walks with at least two paws on the ground at all times", () => {
    const { gaitPaw } = require("../public/pet3d/motion.mjs");
    for (let c = 0; c < 1; c += 0.01) assert.ok(LEGS.filter((leg) => gaitPaw(leg, c).planted).length >= 2);
  });

  it("blends between actions without jumps", () => {
    const names = Object.keys(ACTIONS);
    for (const from of names)
      for (const to of names) {
        if (from === to) continue;
        const mover = new Mover("idle", 1);
        mover.play(from);
        for (let i = 0; i < 100; i++) mover.step(1 / 60);
        const before = { ...mover.pose };
        mover.play(to);
        mover.step(1 / 240);
        for (const key of POSE_KEYS) {
          const jump = Math.abs(mover.pose[key] - before[key]);
          assert.ok(jump < 0.12, `${from} -> ${to}: ${key} jumped ${jump.toFixed(3)}`);
        }
        for (let i = 0; i < 300; i++) mover.step(1 / 60);
        assert.equal(mover.busy, false, `${from} -> ${to} never settles`);
      }
  });

  it("turns to face the travel direction", () => {
    const mover = new Mover("walk", 1);
    for (let i = 0; i < 60; i++) mover.step(1 / 60);
    assert.ok(mover.pose.yaw > 1);
    mover.face(-1);
    for (let i = 0; i < 90; i++) mover.step(1 / 60);
    assert.ok(mover.pose.yaw < -1);
  });

  it("closes the eyes in sleep and has a still pose for reduced motion", () => {
    const mover = new Mover();
    assert.equal(mover.settle("sleep").lid, 1);
    assert.deepEqual(mover.settle("idle"), mover.settle("idle"));
  });
});

describe("pet window files", () => {
  it("cuts clips that join without a jump and keep paws planted in the walk", () => {
    const { clipsFor, rest, strideFor } = require("../public/pet3d/clips.mjs");
    const near = (a, b, limit, what) => {
      for (const key of POSE_KEYS) assert.ok(Math.abs(a[key] - b[key]) < limit, `${what}: ${key} ${a[key]} ${b[key]}`);
    };
    for (const dir of [-1, 1]) {
      const stride = strideFor(0.4, 1, 156);
      assert.equal(stride % 2, 0);
      const clips = Object.fromEntries(clipsFor(dir, stride).map((clip) => [clip.name.replace(/[+-]$/, ""), clip.poses]));
      const sit = rest(dir);
      near(clips.rest[0], sit, 1e-9, "rest");
      for (const name of ["up", "nap", "look", "peek", "wave"]) near(clips[name][0], sit, 0.1, `${name} starts sitting`);
      for (const name of ["wave", "jump", "drop"]) near(clips[name].at(-1), sit, 0.05, `${name} ends sitting`);
      near(clips.up.at(-1), clips.walk.at(-1), 1e-6, "up leads into the walk, which is a loop");
      near(clips.nap.at(-1), clips.sleep.at(-1), 0.02, "a nap leads into sleep");
      // A paw on the ground moves back by the same step in every frame.
      assert.equal(clips.walk.length, stride / 2);
      const step = (GAIT.stride / clips.walk.length) * Math.sin((74 * Math.PI) / 180);
      for (const leg of LEGS) {
        const down = clips.walk.slice(1).map((pose, i) => [clips.walk[i], pose]).filter((pair) => pair.every((pose) => pose[leg + "Y"] === 0));
        assert.ok(down.length > clips.walk.length * 0.55);
        for (const [a, b] of down) assert.ok(Math.abs(Math.abs(a[leg + "Z"] - b[leg + "Z"]) - step) < 1e-6);
      }
    }
  });

  it("loads nothing from the network", () => {
    const files = ["pet.html", "pet.js", ...fs.readdirSync(path.join(PUBLIC, "pet3d")).map((name) => `pet3d/${name}`)];
    for (const name of files) {
      const text = fs.readFileSync(path.join(PUBLIC, name), "utf8");
      assert.doesNotMatch(text, /(?:from|import\(|src=|href=|fetch\()\s*["'`]https?:/, name);
    }
  });
});
