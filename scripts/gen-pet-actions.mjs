// Phase 3 batch 2: remaining Sir Commits action clips (wave, jump, sleep,
// carry) via the Higgsfield SDK, starting from the approved batch-1 key pose.
//
//   node --env-file=.env.local scripts/gen-pet-actions.mjs
//
// Resumable by design: every submitted job is recorded in
// assets/pet-source/sir-commits/action-jobs.json (request IDs only, no secrets).
// Re-running this script polls the recorded jobs and downloads any missing
// clips instead of submitting (and paying for) duplicates. Clip files that
// already exist on disk are skipped entirely.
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
const OUT = "assets/pet-source/sir-commits"; // source clips + job manifest (not shipped)
const MANIFEST = `${OUT}/action-jobs.json`;
// Batch-1 key pose job; its status endpoint still returns the public image URL.
const KEYPOSE_REQUEST_ID = "01a266ae-e40f-77a2-9e43-fc4a15cedac7";
const POLL_DEADLINE_MS = 120 * 60 * 1000;
const POLL_INTERVAL_MS = 10000;

const STYLE =
  "same character identical design throughout, flat cartoon style, solid bright magenta background filling the whole frame, static camera, no zoom, no camera movement, character stays centered in the same spot";
const ACTIONS = [
  {
    name: "wave",
    prompt:
      "Cheerful waving loop: the chibi cat knight waves its raised right paw three times with a happy bounce, then settles back into the exact opening pose, " +
      STYLE,
  },
  {
    name: "jump",
    prompt:
      "Happy jump loop: the chibi cat knight crouches slightly, hops straight up a small height with shield held steady and cape bouncing, lands softly in the exact same spot, " +
      STYLE +
      ", small hop stays fully in frame",
  },
  {
    name: "sleep",
    prompt:
      "Sleepy loop: the chibi cat knight settles down sitting, head tilts and nods slowly as if drifting off, slow gentle breathing, ears relax, " +
      STYLE,
  },
  {
    name: "carry",
    prompt:
      "Being-carried loop: the chibi cat knight dangles in the air as if gently held, legs kicking softly side to side, paws up, shield steady, body swaying slightly, " +
      STYLE,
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

async function fetchStatus(statusUrl) {
  const url = statusUrl.startsWith("http") ? statusUrl : `${API_BASE}${statusUrl}`;
  const res = await fetch(url, { headers: { Authorization: AUTH } });
  if (!res.ok) throw new Error(`status poll HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}

async function download(url, dest) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`download ${url} -> HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  await writeFile(dest, buf);
  console.log(`saved ${dest} (${buf.length} bytes)`);
}

await mkdir(OUT, { recursive: true });

// --- Load or create the job manifest ---------------------------------------
let jobs = [];
try {
  jobs = JSON.parse(await readFile(MANIFEST, "utf8"));
} catch {
  jobs = [];
}
const saveManifest = () => writeFile(MANIFEST, JSON.stringify(jobs, null, 2));

// --- Resolve the key pose public URL from its original job ------------------
const keyposeStatus = await fetchStatus(`${API_BASE}/requests/${KEYPOSE_REQUEST_ID}/status`);
const keyposeUrl =
  keyposeStatus.images?.[0]?.url || firstUrl(keyposeStatus, [".png", ".jpg", ".jpeg", ".webp"]);
if (!keyposeUrl) throw new Error("could not resolve key pose URL from its request status");
console.log(`keypose url resolved (request ${KEYPOSE_REQUEST_ID})`);

// --- Submit any actions that have no recorded job yet -----------------------
for (const action of ACTIONS) {
  if (existsSync(`${OUT}/${action.name}.mp4`)) {
    console.log(`${action.name}: clip exists, skipping`);
    continue;
  }
  if (jobs.some((j) => j.action === action.name)) {
    console.log(`${action.name}: job already recorded, will poll instead of submitting`);
    continue;
  }
  const submitted = await higgsfield.subscribe("bytedance/seedance-2.5/image-to-video", {
    input: {
      prompt: action.prompt,
      image_url: keyposeUrl,
      duration: 4,
      resolution: "480p",
      generate_audio: false,
      draft: true,
    },
    withPolling: false,
  });
  jobs.push({
    action: action.name,
    request_id: submitted.request_id,
    status_url: submitted.status_url,
    status: submitted.status,
    output: `${OUT}/${action.name}.mp4`,
  });
  await saveManifest();
  console.log(
    `${action.name} submitted: request_id=${submitted.request_id} status=${submitted.status} status_url=${submitted.status_url}`
  );
}

// --- Poll all outstanding jobs until terminal or deadline -------------------
const deadline = Date.now() + POLL_DEADLINE_MS;
const pending = () =>
  jobs.filter((j) => !existsSync(j.output) && !["failed", "nsfw", "canceled"].includes(j.status));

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
      current = await fetchStatus(job.status_url);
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
      await download(url, job.output);
      job.video_url = url;
      await saveManifest();
    } else if (["failed", "nsfw", "canceled"].includes(current.status)) {
      job.error = current.error ?? current.status;
      await saveManifest();
      console.error(`${job.action} ended ${current.status}: ${job.error}`);
    }
  }
  if (pending().length > 0) await sleep(POLL_INTERVAL_MS);
}

const failed = jobs.filter((j) => ["failed", "nsfw", "canceled"].includes(j.status));
if (failed.length > 0) {
  console.error(`finished with failures: ${failed.map((j) => `${j.action}=${j.status}`).join(", ")}`);
  process.exit(1);
}
console.log(JSON.stringify({ done: jobs.map((j) => j.output), manifest: MANIFEST }));
