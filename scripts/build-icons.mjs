// Rebuilds every icon file from the SVG sources. Needs the Tauri CLI (cargo tauri).
//   assets/icon/app-icon.svg       macOS icon, with the margins its grid asks for
//   public/favicon.svg             the same without margins: website and Windows
//   assets/icon/tray-template.svg  macOS menu bar
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const out = join(root, "src-tauri/icons");
const temp = mkdtempSync(join(tmpdir(), "cw-icons-"));

function build(source, files, ...args) {
  const dir = join(temp, source.replaceAll("/", "_"));
  execFileSync("cargo", ["tauri", "icon", join(root, source), "-o", dir, ...args], { cwd: root, stdio: "inherit" });
  for (const [from, to] of files) copyFileSync(join(dir, from), to);
}

build("assets/icon/app-icon.svg", [
  ["icon.icns", join(out, "icon.icns")],
  ["icon.png", join(out, "icon.png")],
  ["128x128.png", join(root, "public/brand.png")],
]);
build("public/favicon.svg", [
  ["icon.ico", join(out, "icon.ico")],
  ["icon.ico", join(root, "icon.ico")],
  ["32x32.png", join(out, "32x32.png")],
  ["128x128.png", join(out, "128x128.png")],
  ["128x128@2x.png", join(out, "128x128@2x.png")],
]);
build("assets/icon/tray-template.svg", [["44x44.png", join(out, "tray-template.png")]], "--png", "44");
rmSync(temp, { recursive: true });
