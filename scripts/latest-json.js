#!/usr/bin/env node
/**
 * Build the Tauri updater manifest from a signed NSIS bundle.
 * Run after `cargo tauri build` with TAURI_SIGNING_PRIVATE_KEY set.
 */
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const version = require(path.join(root, "package.json")).version;
const bundleDir = path.join(root, "src-tauri", "target", "release", "bundle", "nsis");
const installer = `Commit Warrior_${version}_x64-setup.exe`;
const signatureFile = `${installer}.sig`;
const assetName = `Commit.Warrior_${version}_x64-setup.exe`;
const signaturePath = path.join(bundleDir, signatureFile);

if (!fs.existsSync(signaturePath)) {
  console.error(
    `Missing ${signatureFile}. Rebuild with TAURI_SIGNING_PRIVATE_KEY set and createUpdaterArtifacts enabled.`
  );
  process.exit(1);
}

const signature = fs.readFileSync(signaturePath, "utf8").trim();
const url = `https://github.com/developer-az/commit-warrior/releases/download/v${version}/${assetName}`;

const manifest = {
  version,
  notes: process.env.RELEASE_NOTES || `Commit Warrior ${version}`,
  pub_date: new Date().toISOString(),
  platforms: {
    "windows-x86_64": { signature, url },
  },
};

const out = path.join(root, "src-tauri", "target", "release", "bundle", "latest.json");
fs.writeFileSync(out, JSON.stringify(manifest, null, 2));

// GitHub replaces spaces in asset names; keep the manifest URL identical.
fs.copyFileSync(path.join(bundleDir, installer), path.join(bundleDir, assetName));

console.log(out);
console.log(assetName);
