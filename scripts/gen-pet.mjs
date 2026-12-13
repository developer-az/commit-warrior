// Phase 3 batch 1: Sir Commits key pose + idle clip via the official
// Higgsfield SDK (@higgsfield/client v2).
//
// Credentials: HF_CREDENTIALS=KEY_ID:KEY_SECRET in .env.local (gitignored)
// or in the environment. Never commit or log the value.
//   node --env-file=.env.local scripts/gen-pet.mjs
// Outputs land in assets/pet-source/sir-commits/ (sources for sprite builds).
//
// Submission uses the SDK's subscribe() with withPolling:false so each
// request_id/status_url is printed BEFORE waiting. Polling then runs
// against that status_url with a 30-minute deadline: if this process is
// interrupted, the printed status_url can be re-polled to recover the
// already-billed job instead of submitting (and paying for) a duplicate.
import { mkdir, writeFile } from "node:fs/promises";
import { config, higgsfield } from "@higgsfield/client/v2";

const credentials =
  process.env.HF_CREDENTIALS ||
  (process.env.HF_API_KEY_ID && process.env.HF_API_KEY_SECRET
    ? `${process.env.HF_API_KEY_ID}:${process.env.HF_API_KEY_SECRET}`
    : process.env.HF_API_KEY_ID || process.env.HF_API_KEY_SECRET);
if (!credentials) {
  console.error(
    "Missing credentials. Set HF_CREDENTIALS=KEY_ID:KEY_SECRET in .env.local."
  );
  process.exit(1);
}
config({ credentials, maxPollTime: 30 * 60 * 1000 });

const AUTH = `Key ${credentials.trim()}`;
const API_BASE = "https://api.higgsfield.ai";
const POLL_DEADLINE_MS = 30 * 60 * 1000;
const POLL_INTERVAL_MS = 5000;

const OUT = "assets/pet-source/sir-commits";
const KEY_POSE_PROMPT =
  "Adorable chibi cartoon cat knight sticker character, full body centered: " +
  "round cream-colored cat head with pink inner ears poking out of a silver knight helmet " +
  "with a small mint-to-blue gradient plume, tiny body wearing a flowing cape that gradients " +
  "from mint green to sky blue, holding a round shield with a white star, gold star badge on " +
  "chest, rosy cheeks, happy closed eyes, one paw raised waving, flat vector cartoon style, " +
  "thick soft outlines, kawaii, solid bright magenta background color #FF00FF filling the " +
  "whole frame, no text, no ground shadow";
const IDLE_PROMPT =
  "Gentle idle animation loop: the chibi cat knight breathes softly, blinks slowly twice, " +
  "tiny tail sway, cape settles with a small bounce, stays perfectly centered in frame, " +
  "same character identical design throughout, flat cartoon style, solid magenta background, " +
  "static camera, no zoom, no camera movement";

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

// Submit only (no SDK polling). Prints request_id + status_url immediately
// so the job stays recoverable even if this process dies while waiting.
async function submitOnly(endpoint, input, label) {
  const submitted = await higgsfield.subscribe(endpoint, { input, withPolling: false });
  console.log(
    `${label} submitted: request_id=${submitted.request_id} status=${submitted.status} status_url=${submitted.status_url}`
  );
  return submitted;
}

// Poll a submitted job's status_url until it completes, fails, is blocked,
// or the deadline passes. Errors always carry the request_id/status_url.
async function waitForCompletion(submitted, label) {
  if (submitted.status === "completed") return submitted;
  const statusUrl = submitted.status_url?.startsWith("http")
    ? submitted.status_url
    : `${API_BASE}${submitted.status_url}`;
  const deadline = Date.now() + POLL_DEADLINE_MS;
  let lastStatus = submitted.status;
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
        `${label} status poll failed HTTP ${res.status}: ${body} (request_id=${submitted.request_id}, status_url=${statusUrl})`
      );
    }
    const current = await res.json();
    if (current.status !== lastStatus) {
      console.log(`${label} status=${current.status} request_id=${submitted.request_id}`);
      lastStatus = current.status;
    }
    if (current.status === "completed") return current;
    if (current.status === "failed" || current.status === "nsfw" || current.status === "canceled") {
      throw new Error(
        `${label} did not complete: status=${current.status} error=${current.error ?? "none"} (request_id=${submitted.request_id})`
      );
    }
  }
  throw new Error(
    `${label} still not completed after ${POLL_DEADLINE_MS / 60000} minutes; ` +
      `re-poll this URL to recover the job: ${statusUrl} (request_id=${submitted.request_id})`
  );
}

await mkdir(OUT, { recursive: true });

// 1) Key pose (Recraft: strong flat illustration). If submitting with the
// background_color object is rejected, retry the submit prompt-only.
// Note: retry happens only on submit failure, never after a job exists.
let imageSubmitted;
try {
  imageSubmitted = await submitOnly(
    "recraft/v4.1/text-to-image",
    {
      prompt: KEY_POSE_PROMPT,
      aspect_ratio: "1:1",
      resolution: "1k",
      output_format: "png",
      background_color: { r: 255, g: 0, b: 255 },
    },
    "keypose"
  );
} catch (err) {
  console.log("keypose submit with background_color failed, retrying prompt-only:", String(err).slice(0, 200));
  imageSubmitted = await submitOnly(
    "recraft/v4.1/text-to-image",
    {
      prompt: KEY_POSE_PROMPT,
      aspect_ratio: "1:1",
      resolution: "1k",
      output_format: "png",
    },
    "keypose-retry"
  );
}
const imageResult = await waitForCompletion(imageSubmitted, "keypose");
const imageUrl = imageResult.images?.[0]?.url || firstUrl(imageResult, [".png", ".jpg", ".jpeg", ".webp"]);
if (!imageUrl) throw new Error("keypose completed but returned no image URL");
await download(imageUrl, `${OUT}/keypose.png`);

// 2) Idle clip from the key pose (draft = 480p preview tier).
const videoSubmitted = await submitOnly(
  "bytedance/seedance-2.5/image-to-video",
  {
    prompt: IDLE_PROMPT,
    image_url: imageUrl,
    duration: 4,
    resolution: "480p",
    generate_audio: false,
    draft: true,
  },
  "idle-clip"
);
const videoResult = await waitForCompletion(videoSubmitted, "idle-clip");
const videoUrl = videoResult.video?.url || firstUrl(videoResult, [".mp4", ".mov"]);
if (!videoUrl) throw new Error("idle clip completed but returned no video URL");
await download(videoUrl, `${OUT}/idle.mp4`);

console.log(JSON.stringify({ keyposeUrl: imageUrl, idleVideoUrl: videoUrl, out: OUT }));
