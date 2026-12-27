// Generate the Sir Commits pet sources with the official Higgsfield SDK
// (@higgsfield/client v2): a sitting key pose (Muse Image 2.0), a matching
// side-view walking key pose (Muse edit), then six Seedance 2.5 image-to-video
// clips — idle, wave, jump, sleep and carry from the sitting pose, walk from
// the walk pose. Afterwards run scripts/build-pet-sprites.mjs to encode sheets.
//
// Credentials: HF_CREDENTIALS=KEY_ID:KEY_SECRET in .env.local (gitignored)
// or in the environment. Never commit or log the value.
//   node --env-file=.env.local scripts/gen-pet.mjs
//
// Resumable by design: every submitted job (request IDs + public asset URLs,
// no secrets) is recorded in assets/pet-source/sir-commits/action-jobs.json.
// Re-running polls recorded jobs and downloads missing clips instead of
// submitting (and paying for) duplicates. Source files already on disk are
// skipped entirely.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { config, higgsfield } from "@higgsfield/client/v2";

const credentials =
  process.env.HF_CREDENTIALS ||
  (process.env.HF_API_KEY_ID && process.env.HF_API_KEY_SECRET
    ? `${process.env.HF_API_KEY_ID}:${process.env.HF_API_KEY_SECRET}`
    : process.env.HF_API_KEY_ID || process.env.HF_API_KEY_SECRET);
if (!credentials) {
  console.error("Missing credentials. Set HF_CREDENTIALS=KEY_ID:KEY_SECRET in .env.local.");
  process.exit(1);
}
config({ credentials, maxPollTime: 30 * 60 * 1000 });

const AUTH = `Key ${credentials.trim()}`;
const API_BASE = "https://api.higgsfield.ai";
const SRC = "assets/pet-source/sir-commits"; // source images, clips + job manifest (not shipped)
const MANIFEST = `${SRC}/action-jobs.json`;
const POLL_DEADLINE_MS = 120 * 60 * 1000;
const POLL_INTERVAL_MS = 10000;

// The chosen key pose: tiny ginger-and-white meme kitten on a flat blue screen
// (the blue keys out cleanly; see scripts/pet-keying.mjs).
const SITTING_PROMPT =
  "Ultra-realistic candid smartphone photograph of an impossibly cute tiny baby kitten about 8 weeks old, with " +
  "soft baby proportions: big round fluffy head, small compact body, short legs, small rounded ears, huge round " +
  "glossy dark eyes with big dilated pupils and soft catchlights, tiny pink nose, chubby round cheeks. Wearing a " +
  "simple thin sage-green fabric collar with a tiny gold star charm. Sitting upright on its hind legs like a " +
  "little bear cub, full body centered in frame. Soft warm natural window light, cozy candid home-photo feel, " +
  "gentle soft focus, real photograph, not a cartoon, not an illustration, not a 3D render, not anime, no outlines, " +
  "no visible teeth, no fangs, gentle innocent expression. Completely flat, solid, uniform pure blue background " +
  "(#0000FF) filling the entire frame edge to edge, no gradient, no shadow on the background, no floor, no props, " +
  "no text. Fluffy ginger-and-white tabby baby kitten: ginger tabby head and back, white muzzle, white chest bib " +
  "and white front paws. Head tilted adorably to one side, tiny mouth open with a small soft pink tongue blep, " +
  "looking sweetly at the camera, front paws together.";
// The checked-in walk-keypose.png came from this edit with an extra
// "walking to the right" pose reference image; the sitting pose alone still
// gives the same kitten on all fours if it ever needs regenerating.
const WALK_PROMPT =
  "Same exact tiny baby kitten as in the reference image: identical ginger-and-white tabby face, white muzzle, " +
  "white chest, white paws, huge round dark eyes, tiny pink nose, tiny soft pink tongue blep, thin sage-green " +
  "collar with a tiny gold star charm, same soft fluffy baby fur. Now on all fours walking to the right, " +
  "three-quarter side profile, mid-stride, full body visible and centered in frame, fluffy tail raised in a soft " +
  "curl, small rounded ears perked, sweet innocent expression. Soft warm natural window light, candid home-photo " +
  "feel, gentle soft focus, real photograph, not a cartoon, not a 3D render, not anime, no outlines, no visible " +
  "teeth. Completely flat, solid, uniform pure blue background (#0000FF) filling the entire frame edge to edge, " +
  "no gradient, no shadow on the background, no floor, no props, no text.";

const BG =
  "flat solid uniform pure blue background filling the frame, unchanged, static camera, no zoom, no camera movement, no reframing, no text";
const CAT =
  "the same tiny ginger-and-white baby kitten with white muzzle, white chest and white paws, huge round dark eyes, " +
  "tiny pink tongue blep, thin sage-green collar with a tiny gold star charm, same baby proportions and soft fluffy fur";
const ACTIONS = [
  {
    name: "idle",
    still: "sitting",
    prompt: `Gentle calm idle loop: ${CAT} stays seated in the same spot, breathes softly, blinks slowly twice, gives one tiny ear twitch and a small head tilt, fluffy tail tip sways gently, then returns to the exact starting pose. Soft warm natural lighting unchanged, ${BG}.`,
  },
  {
    name: "wave",
    still: "sitting",
    prompt: `Sweet baby-paw wave: ${CAT} lifts one white front paw and gives two slow gentle little waves, then lowers it back into the exact starting sitting pose, sweet calm expression, big round eyes. Stays centered in frame, ${BG}.`,
  },
  {
    name: "jump",
    still: "sitting",
    prompt: `Cute little happy hop: ${CAT} crouches a little, hops straight up a small height with its fluffy tail and fur bouncing softly, lands gently back in the exact same spot and starting pose, fully in frame the whole time. ${BG}.`,
  },
  {
    name: "sleep",
    still: "sitting",
    prompt: `Sleepy calm: ${CAT} blinks slowly, its big eyes gently close, head lowers to rest on its white front paws, body relaxes into a cozy little sleeping loaf, slow peaceful breathing, stays asleep. Smooth drowsy transition in the first part, then peaceful sleep. ${BG}.`,
  },
  {
    name: "carry",
    still: "sitting",
    prompt: `Being gently carried: ${CAT} is lifted into the air and dangles relaxed as if gently held under its front legs, white front paws loosely forward, hind legs hanging, body swaying softly, fluffy tail curling gently, calm sweet expression with a slow blink, stays centered and fully in frame. ${BG}.`,
  },
  {
    name: "walk",
    still: "walk",
    prompt: `Natural cat walk to the right: ${CAT} walks steadily to the right on all fours in a smooth realistic four-beat cat walk, walking in place in the same centered spot, white paws and legs moving naturally, fluffy tail swaying gently, head steady with big round eyes looking ahead, tiny blep, seamless continuous walk cycle. ${BG}.`,
  },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function firstUrl(obj, exts) {
  if (typeof obj === "string" && /^https?:\/\//.test(obj) && exts.some((e) => obj.split("?")[0].endsWith(e))) return obj;
  if (Array.isArray(obj)) {
    for (const item of obj) { const u = firstUrl(item, exts); if (u) return u; }
  } else if (obj && typeof obj === "object") {
    for (const v of Object.values(obj)) { const u = firstUrl(v, exts); if (u) return u; }
  }
  return null;
}

async function download(url, dest) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download ${url} -> HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  await writeFile(dest, buf);
  console.log(`saved ${dest} (${buf.length} bytes)`);
}

// Submit only (no SDK polling). Prints request_id + status_url immediately so
// the job stays recoverable even if this process dies while waiting.
async function submitOnly(endpoint, input, label) {
  const submitted = await higgsfield.subscribe(endpoint, { input, withPolling: false });
  console.log(
    `${label} submitted: request_id=${submitted.request_id} status=${submitted.status} status_url=${submitted.status_url}`
  );
  return submitted;
}

// Poll a recorded job's status_url until it completes, fails, is blocked or
// the deadline passes. Errors always carry the request_id/status_url.
async function waitForCompletion(rec, label) {
  if (rec.status === "completed") return rec;
  const statusUrl = rec.status_url?.startsWith("http") ? rec.status_url : `${API_BASE}${rec.status_url}`;
  const deadline = Date.now() + POLL_DEADLINE_MS;
  let lastStatus = rec.status;
  while (Date.now() < deadline) {
    await sleep(POLL_INTERVAL_MS);
    let res;
    try {
      res = await fetch(statusUrl, { headers: { Authorization: AUTH } });
    } catch (err) {
      console.log(`${label} poll network error (retrying): ${err.message}`);
      continue;
    }
    if (!res.ok) {
      const body = (await res.text()).slice(0, 200);
      if (res.status >= 500) {
        console.log(`${label} poll HTTP ${res.status} (retrying)`);
        continue;
      }
      throw new Error(
        `${label} status poll failed HTTP ${res.status}: ${body} (request_id=${rec.request_id}, status_url=${statusUrl})`
      );
    }
    const current = await res.json();
    if (current.status !== lastStatus) {
      console.log(`${label} status=${current.status} request_id=${rec.request_id}`);
      lastStatus = current.status;
    }
    if (current.status === "completed") return { ...rec, ...current };
    if (current.status === "failed" || current.status === "nsfw" || current.status === "canceled") {
      throw new Error(
        `${label} did not complete: status=${current.status} error=${current.error ?? "none"} (request_id=${rec.request_id})`
      );
    }
  }
  throw new Error(
    `${label} still not completed after ${POLL_DEADLINE_MS / 60000} minutes; ` +
      `re-poll this URL to recover the job: ${statusUrl} (request_id=${rec.request_id})`
  );
}

await mkdir(SRC, { recursive: true });
let manifest = { keyposes: {}, clips: [] };
try {
  manifest = JSON.parse(await readFile(MANIFEST, "utf8"));
  manifest.keyposes = manifest.keyposes || {};
  manifest.clips = manifest.clips || [];
} catch {
  /* first run */
}
const saveManifest = () => writeFile(MANIFEST, JSON.stringify(manifest, null, 2));

async function ensureKeypose(kind, filename, submitInput) {
  const dest = `${SRC}/${filename}`;
  let rec = manifest.keyposes[kind];
  if (!existsSync(dest)) {
    if (!rec || ["failed", "nsfw", "canceled"].includes(rec.status)) {
      const submitted = await submitOnly("meta/muse-image-2.0/text-to-image", submitInput, `${kind}-keypose`);
      rec = { kind, ...submitted };
      manifest.keyposes[kind] = rec;
      await saveManifest();
    }
    const current = await waitForCompletion(rec, `${kind}-keypose`);
    const imgUrl =
      current.images?.[0]?.url || firstUrl(current, [".png", ".jpg", ".jpeg", ".webp"]);
    if (!imgUrl) throw new Error(`${kind} key pose completed but returned no image URL`);
    rec.status = "completed";
    rec.image_url = imgUrl;
    await saveManifest();
    await download(imgUrl, dest);
  }
  if (!rec?.image_url) {
    throw new Error(`${dest} exists but ${MANIFEST} has no public image URL for the ${kind} key pose`);
  }
  return rec;
}

// 1) Sitting key pose, then the matching side-view walking key pose.
const sitting = await ensureKeypose("sitting", "keypose.png", {
  prompt: SITTING_PROMPT,
  resolution: "1k",
  aspect_ratio: "1:1",
});
let walk = manifest.keyposes.walk;
if (!existsSync(`${SRC}/walk-keypose.png`)) {
  if (!walk || ["failed", "nsfw", "canceled"].includes(walk.status)) {
    const submitted = await submitOnly(
      "meta/muse-image-2.0/edit",
      { prompt: WALK_PROMPT, image_urls: [sitting.image_url], resolution: "1k", aspect_ratio: "1:1" },
      "walk-keypose"
    );
    walk = { kind: "walk", ...submitted };
    manifest.keyposes.walk = walk;
    await saveManifest();
  }
  const current = await waitForCompletion(walk, "walk-keypose");
  const imgUrl = current.images?.[0]?.url || firstUrl(current, [".png", ".jpg", ".jpeg", ".webp"]);
  if (!imgUrl) throw new Error("walk key pose completed but returned no image URL");
  walk.status = "completed";
  walk.image_url = imgUrl;
  await saveManifest();
  await download(imgUrl, `${SRC}/walk-keypose.png`);
} else if (!walk?.image_url) {
  throw new Error(`${SRC}/walk-keypose.png exists but ${MANIFEST} has no public image URL for it`);
}
const stillUrl = { sitting: manifest.keyposes.sitting.image_url, walk: manifest.keyposes.walk.image_url };

// 2) Submit any action clip that has no recorded job yet (or whose last job
//    failed); clips already on disk are skipped.
for (const action of ACTIONS) {
  const output = `${SRC}/${action.name}.mp4`;
  if (existsSync(output)) continue;
  const existing = manifest.clips.find((j) => j.action === action.name);
  if (existing && !["failed", "nsfw", "canceled"].includes(existing.status)) continue;
  const submitted = await submitOnly(
    "bytedance/seedance-2.5/image-to-video",
    {
      image_url: stillUrl[action.still],
      prompt: action.prompt,
      duration: 4,
      resolution: "480p",
      generate_audio: false,
      bitrate_mode: "high",
    },
    action.name
  );
  manifest.clips = manifest.clips.filter((j) => j.action !== action.name);
  manifest.clips.push({
    action: action.name,
    still: action.still,
    output,
    ...submitted,
  });
  await saveManifest();
}

// 3) Poll all outstanding clips until terminal or deadline.
const deadline = Date.now() + POLL_DEADLINE_MS;
const pending = () =>
  manifest.clips.filter(
    (j) => !existsSync(j.output || `${SRC}/${j.action}.mp4`) && !["failed", "nsfw", "canceled"].includes(j.status)
  );

while (pending().length > 0) {
  if (Date.now() > deadline) {
    console.error(
      `deadline after ${POLL_DEADLINE_MS / 60000} minutes; outstanding: ` +
        pending().map((j) => `${j.action}=${j.request_id}`).join(", ") +
        `. Re-running this script resumes polling from ${MANIFEST}.`
    );
    process.exit(2);
  }
  for (const job of [...pending()]) {
    let current;
    try {
      const url = job.status_url.startsWith("http") ? job.status_url : `${API_BASE}${job.status_url}`;
      const res = await fetch(url, { headers: { Authorization: AUTH } });
      if (!res.ok) throw new Error(`status poll HTTP ${res.status}`);
      current = await res.json();
    } catch (err) {
      console.log(`${job.action} poll error (retrying): ${err.message}`);
      continue;
    }
    if (current.status !== job.status) {
      console.log(`${job.action} status=${current.status} request_id=${job.request_id}`);
      job.status = current.status;
      await saveManifest();
    }
    if (current.status === "completed") {
      const url = current.video?.url || firstUrl(current, [".mp4", ".mov"]);
      if (!url) {
        job.status = "failed";
        job.error = "completed but no video url";
        await saveManifest();
        console.error(`${job.action} completed but returned no video URL`);
        continue;
      }
      await download(url, job.output || `${SRC}/${job.action}.mp4`);
      job.video_url = url;
      job.status = "completed";
      await saveManifest();
    } else if (["failed", "nsfw", "canceled"].includes(current.status)) {
      job.error = current.error ?? current.status;
      await saveManifest();
      console.error(`${job.action} ended ${current.status}: ${job.error}`);
    }
  }
  if (pending().length > 0) await sleep(POLL_INTERVAL_MS);
}

const failed = manifest.clips.filter((j) => ["failed", "nsfw", "canceled"].includes(j.status));
if (failed.length > 0) {
  console.error(`finished with failures: ${failed.map((j) => `${j.action}=${j.status}`).join(", ")}`);
  process.exit(1);
}
console.log(
  JSON.stringify({
    done: ACTIONS.map((a) => `${SRC}/${a.name}.mp4`).filter((f) => existsSync(f)),
    manifest: MANIFEST,
  })
);
