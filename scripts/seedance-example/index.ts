// Higgsfield Seedance 2.5 text-to-video smoke example (official SDK v2).
//
// Setup: put your credential in .env.local as HF_CREDENTIALS=KEY_ID:KEY_SECRET
// (gitignored — never commit it), then run:
//   node --env-file=.env.local scripts/seedance-example/index.ts
// This makes one billable generation and prints the resulting video URL.
import { config, higgsfield } from "@higgsfield/client/v2";

const credentials = process.env.HF_CREDENTIALS;
if (!credentials) {
  console.error(
    "HF_CREDENTIALS is not set. Add HF_CREDENTIALS=KEY_ID:KEY_SECRET to .env.local."
  );
  process.exit(1);
}

// Seedance generations can sit in queue well past the SDK's 5-minute
// default polling cap, so allow up to 30 minutes for completion.
config({ credentials, maxPollTime: 30 * 60 * 1000 });

const result = await higgsfield.subscribe("bytedance/seedance-2.5/text-to-video", {
  input: {
    prompt: "A cinematic scene at sunset",
    duration: 5,
    resolution: "720p",
    aspect_ratio: "16:9",
    output_format: "mp4",
    generate_audio: false,
  },
  withPolling: true,
});

if (result.status === "completed") {
  const url = result.video?.url;
  if (!url) {
    console.error("Generation completed but returned no video URL.");
    process.exit(1);
  }
  console.log(url);
} else {
  const detail =
    result.status === "failed"
      ? `error=${"error" in result ? result.error : "unknown"}`
      : "request was canceled or blocked by moderation";
  console.error(`Generation did not complete: status=${result.status} (${detail})`);
  process.exit(1);
}
