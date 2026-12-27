// The one 3D renderer for every pet: loads a model that follows rig.mjs, gives it
// fur, eyes and a contact shadow, and plays the shared actions from motion.mjs.
import {
  Color, GLSL3, GLTFLoader, Group, InstancedBufferGeometry, Mesh, PerspectiveCamera, PlaneGeometry,
  Quaternion, Scene, ShaderMaterial, SkinnedMesh, Vector2, Vector3, Vector4, WebGLRenderer,
} from "../vendor/three-pet.min.mjs";
import { ACTIONS, Mover, actionFor, createRig, rotate, solvePose } from "./motion.mjs";
import { BONES, LEGS } from "./rig.mjs";
import { eyeFragment, furFragment, furVertex, shadowFragment, shadowVertex, solidFragment, solidVertex } from "./shaders.mjs";

const PX_PER_UNIT = 78; // window pixels per model unit at the pet's depth
const GROUND_PX = 6; // paws stand this far above the window's bottom edge
const FOV = 20;
const TILT = 0.13; // camera looks down a little, enough to see the back
const SHELLS = 26;
const FULL_FPS = 60;

const material = (vertexShader, fragmentShader, uniforms, extra = {}) =>
  new ShaderMaterial({ glslVersion: GLSL3, vertexShader, fragmentShader, uniforms, ...extra });

function buildPet(gltf, entry) {
  const root = new Group();
  root.add(gltf.scene);
  gltf.scene.updateMatrixWorld(true);
  const bones = {};
  const rest = {};
  for (const [name] of BONES) {
    const node = gltf.scene.getObjectByName(name);
    if (!node) continue;
    bones[name] = node;
    rest[name] = node.getWorldPosition(new Vector3()).toArray();
  }
  const rig = createRig(rest);
  const extras = gltf.asset.extras || {};
  const color = (value, fallback) => new Vector3(...(value || fallback));
  const shared = { uBreath: { value: 0 }, uWind: { value: new Vector3() }, uLid: { value: 0 }, uSmile: { value: 0 }, uGaze: { value: new Vector2() } };
  const meshes = [];
  gltf.scene.traverse((node) => node.isMesh && meshes.push(node));
  const eyes = [];
  let coat = null;
  for (const mesh of meshes) {
    mesh.frustumCulled = false; // posed far from its rest bounds
    const old = mesh.material;
    if (mesh instanceof SkinnedMesh) {
      if (!mesh.geometry.attributes._flow || mesh.geometry.attributes.color?.itemSize !== 4) {
        throw new Error("pet coat needs COLOR_0 (rgb + fur length) and _FLOW attributes");
      }
      const shells = new InstancedBufferGeometry();
      shells.setIndex(mesh.geometry.index);
      for (const [name, attribute] of Object.entries(mesh.geometry.attributes)) shells.setAttribute(name, attribute);
      shells.instanceCount = SHELLS;
      mesh.geometry = shells;
      mesh.material = material(furVertex, furFragment, {
        uShells: { value: SHELLS }, uFurMax: { value: extras.furMax ?? 0.14 }, uDensity: { value: entry.furDensity ?? 118 },
        uBreath: shared.uBreath, uWind: shared.uWind,
      }, { transparent: true });
      mesh.renderOrder = 2;
      coat = mesh;
    } else if (old.name === "eye") {
      eyes.push({ mesh, z: mesh.position.z });
      mesh.geometry.computeBoundingSphere();
      mesh.material = material(solidVertex, eyeFragment, {
        uColor: { value: color(old.color.toArray()) }, uLidColor: { value: color(extras.lid, [0.7, 0.4, 0.2]) }, uLash: { value: color(extras.lash, [0.05, 0.02, 0.01]) },
        uRadius: { value: mesh.geometry.boundingSphere.radius }, uLid: shared.uLid, uSmile: shared.uSmile, uGaze: shared.uGaze,
      });
    } else {
      mesh.material = material(solidVertex, solidFragment, {
        uColor: { value: color(old.color.toArray()) }, uRough: { value: old.roughness }, uMetal: { value: old.metalness },
      });
    }
    old.dispose();
  }
  if (!coat) throw new Error("pet model has no skinned coat mesh");
  root.scale.setScalar(entry.scale ?? 1);
  const dispose = () => meshes.forEach((mesh) => {
    mesh.geometry.dispose();
    mesh.material.dispose();
    mesh.skeleton?.dispose();
  });
  const charm = gltf.scene.getObjectByName("charm");
  return { root, bones, rig, shared, charm, charmRest: charm?.position.clone(), eyes, dispose, scale: entry.scale ?? 1 };
}

// Load and check a model before anything on screen changes.
async function loadPet(entry) {
  const gltf = await new GLTFLoader().loadAsync(entry.model);
  return buildPet(gltf, entry);
}

export async function createPetRenderer({ canvas, entry, reducedMotion = false, ratio: fixedRatio = 0, below = 0, onLost, onRestored }) {
  const gl = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "low-power" });
  gl.setClearColor(new Color(0), 0);
  const scene = new Scene();
  const camera = new PerspectiveCamera(FOV, 1, 1, 30);
  const shadow = new Mesh(
    new PlaneGeometry(5, 5).rotateX(-Math.PI / 2),
    material(shadowVertex, shadowFragment, {
      uPaws: { value: LEGS.map(() => new Vector3()) }, uBody: { value: new Vector4() }, uBodyStrength: { value: 0 },
    }, { transparent: true, depthWrite: false })
  );
  shadow.renderOrder = 0;
  scene.add(shadow);

  let pet = null;
  const mover = new Mover("idle", 1);
  let state = "idle";
  let frame = 0;
  let timer = 0;
  let last = 0;
  let paused = false;
  let lost = false;
  let blinkAt = 1.4;
  let blinkPhase = -1;
  const stats = { frames: 0, cpuMs: 0 };
  const quat = new Quaternion();

  let ratio = 0; // display scale the canvas was sized for
  function resize() {
    ratio = window.devicePixelRatio;
    const w = canvas.clientWidth || 160;
    const h = below ? 228 : canvas.clientHeight || 228;
    // Supersampling keeps hair fine on 1x monitors; Retina is fine enough as it is
    // and would only cost 2.25 times the pixels.
    gl.setPixelRatio(fixedRatio ? fixedRatio : ratio >= 2 ? Math.min(3, ratio) : 1.5 * Math.max(1.34, ratio || 1));
    gl.setSize(w, h + below, false);
    camera.aspect = w / h;
    const visible = h / PX_PER_UNIT;
    const distance = visible / 2 / Math.tan((FOV * Math.PI) / 360);
    const middle = visible / 2 - GROUND_PX / PX_PER_UNIT;
    camera.position.set(0, middle + distance * Math.sin(TILT), distance * Math.cos(TILT));
    camera.lookAt(0, middle, 0);
    // Same view with a margin added under the window's bottom edge.
    if (below) camera.setViewOffset(w, h, 0, 0, w, h + below);
    camera.updateProjectionMatrix();
  }

  function apply(pose, lid) {
    const { rig, bones, shared, root, scale } = pet;
    const solved = solvePose(rig, pose);
    for (const [name] of BONES) {
      bones[name].quaternion.copy(quat.fromArray(solved.rotation[name]));
      bones[name].position.fromArray(solved.position[name]);
    }
    root.rotation.set(0, pose.yaw, pose.swing);
    // Swing hangs from above, so counter-shift the pivot.
    root.position.set(Math.sin(pose.swing) * 1.3 * scale, (1 - Math.cos(pose.swing)) * 1.3 * scale, 0);
    if (pet.charm) {
      // Hang straight down from the collar; on an upright body the chest pushes
      // the charm forward, so it rests on the fur instead of sinking in.
      const [x, y, z, w] = solved.turn.neck;
      const upright = Math.max(0, rotate(solved.turn.chest, [0, 0, 1])[1]);
      pet.charm.quaternion.set(-x, -y, -z, w);
      pet.charm.position.set(0, 0.01 * upright, 0.1 * upright).applyQuaternion(pet.charm.quaternion).add(pet.charmRest);
      // Lying down, it disappears under the chin.
      pet.charm.scale.setScalar(Math.min(1, Math.max(0.001, (solved.world.neck[1] - 0.3) / 0.12)));
    }
    shared.uBreath.value = pose.breath;
    shared.uLid.value = Math.max(pose.lid, lid);
    // A closed lid lies flush with the face.
    for (const eye of pet.eyes) eye.mesh.position.z = eye.z - 0.013 * shared.uLid.value;
    shared.uSmile.value = Math.min(1, Math.max(0, pose.smile));
    shared.uGaze.value.set(mover.look.x, -mover.look.y);
    // Shadow follows the real paw and body heights.
    const turn = [0, Math.sin(pose.yaw / 2), 0, Math.cos(pose.yaw / 2)];
    const ground = (p) => rotate(turn, p).map((v) => v * scale);
    const u = shadow.material.uniforms;
    LEGS.forEach((leg, i) => {
      const p = ground(solved.world[`${leg.slice(0, -1)}Paw${leg.slice(-1)}`]);
      u.uPaws.value[i].set(p[0], p[2], 0.34 * Math.max(0, 1 - (p[1] - 0.075 * scale) / (0.28 * scale)));
    });
    const a = ground(solved.world.hips);
    const b = ground(solved.world.chest);
    u.uBody.value.set(a[0], a[2], b[0], b[2]);
    u.uBodyStrength.value = 0.36 * Math.max(0.15, 1 - Math.max(0, Math.min(a[1], b[1]) / scale - 0.2) * 0.75);
  }

  function blink(dt) {
    if (mover.action === "sleep") return 0;
    blinkAt -= dt;
    if (blinkAt <= 0) {
      blinkPhase = 0;
      // Mostly calm single blinks, sometimes a quick second one.
      blinkAt = Math.random() < 0.18 ? 0.42 : 2.6 + Math.random() * 3.4;
    }
    if (blinkPhase < 0) return 0;
    blinkPhase += dt / 0.24;
    if (blinkPhase >= 1) {
      blinkPhase = -1;
      return 0;
    }
    return Math.sin(blinkPhase * Math.PI) ** 0.7;
  }

  const draw = () => gl.render(scene, camera);
  const wantedFps = () => (mover.busy || blinkPhase >= 0 ? FULL_FPS : ACTIONS[mover.action].fps);

  // Sleep through the display frames a calm action does not draw, instead of
  // waking the whole page for each of them.
  function next() {
    const wait = 1000 / wantedFps() - 1000 / FULL_FPS;
    if (wait < 4) frame = requestAnimationFrame(tick);
    else timer = setTimeout(() => (frame = requestAnimationFrame(tick)), wait - 4);
  }
  function stop() {
    clearTimeout(timer);
    cancelAnimationFrame(frame);
  }
  function tick(now) {
    next();
    // Skip display frames down to the rate the current action needs.
    if (now - last < 1000 / wantedFps() - 3) return;
    const t0 = performance.now();
    const dt = Math.min(0.1, Math.max(0, (now - last) / 1000));
    last = now;
    if (window.devicePixelRatio !== ratio) resize(); // not every engine announces this
    const pose = mover.step(dt);
    apply(pose, blink(dt));
    draw();
    stats.frames++;
    stats.cpuMs += performance.now() - t0;
  }
  const running = () => !paused && !lost && !reducedMotion && pet;
  function start() {
    stop();
    if (!running()) return;
    last = performance.now();
    frame = requestAnimationFrame(tick);
  }
  function still() {
    if (!pet || lost) return;
    apply(mover.settle(state), 0);
    draw();
  }
  function refresh() {
    if (reducedMotion) still();
    else start();
  }

  // `wanted` lets a caller drop a slow load that a newer choice has replaced.
  async function setPet(next, wanted = () => true) {
    const loaded = await loadPet(next);
    if (!wanted()) {
      loaded.dispose();
      return;
    }
    if (pet) {
      scene.remove(pet.root);
      pet.dispose();
    }
    pet = loaded;
    scene.add(pet.root);
    apply(reducedMotion ? mover.settle(state) : mover.step(0), 0);
    gl.compile(scene, camera);
    draw();
    // Shader errors do not throw by themselves; a blank pet must fall back.
    const bad = gl.info.programs?.find((p) => p.diagnostics && !p.diagnostics.runnable);
    if (bad) throw new Error("pet shaders failed to compile");
    refresh();
  }

  function dispose() {
    paused = true;
    stop();
    canvas.removeEventListener("webglcontextlost", handleLost);
    canvas.removeEventListener("webglcontextrestored", handleRestored);
    pet?.dispose();
    shadow.geometry.dispose();
    shadow.material.dispose();
    gl.dispose();
  }
  function handleLost(event) {
    event.preventDefault();
    lost = true;
    stop();
    onLost?.();
  }
  function handleRestored() {
    lost = false;
    refresh();
    onRestored?.();
  }
  canvas.addEventListener("webglcontextlost", handleLost);
  canvas.addEventListener("webglcontextrestored", handleRestored);

  resize();
  try {
    await setPet(entry);
  } catch (error) {
    dispose();
    throw error;
  }

  return {
    stats,
    setPet,
    dispose,
    resize() {
      resize(); // clears the canvas, so redraw even while paused
      if (reducedMotion) still();
      else if (pet && !lost) draw();
    },
    setState(next) {
      state = next;
      if (reducedMotion) still();
      else mover.play(next);
    },
    face(dir) {
      mover.face(dir);
      if (reducedMotion) still();
    },
    lookAt(x, y) {
      if (!reducedMotion) mover.lookAt(x, y);
    },
    // How long a one-shot action needs to play out, in ms (0 for loops).
    lengthOf: (next) => (ACTIONS[actionFor(next)].length || 0) * 1000,
    // Window movement in CSS pixels; keeps the paws planted.
    travel(px) {
      if (pet) mover.travel(px / PX_PER_UNIT / pet.scale / pet.rig.leg);
    },
    setPaused(value) {
      paused = value;
      stop();
      if (!paused) refresh();
    },
    leg: () => pet.rig.leg,
    // One picture of a pose, bottom row first, for the baker.
    shoot(pose) {
      apply(pose, 0);
      draw();
      const context = gl.getContext();
      const [w, h] = [context.drawingBufferWidth, context.drawingBufferHeight];
      const bytes = new Uint8Array(w * h * 4);
      context.readPixels(0, 0, w, h, context.RGBA, context.UNSIGNED_BYTE, bytes);
      return new Uint32Array(bytes.buffer);
    },
    // Deterministic stepping for screenshots and tests.
    advance(dt, lid = 0) {
      stop();
      apply(mover.step(dt), lid);
      draw();
    },
  };
}
