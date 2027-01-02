import fs from "node:fs";
import path from "node:path";
import { ensureChMaps } from "./ota-utils.mjs";

const ROOT = process.cwd();
const SRC_DIR = path.join(ROOT, "dist");
const OUT_DIR = path.join(ROOT, "dist-apk");

if (!fs.existsSync(SRC_DIR) || !fs.existsSync(path.join(SRC_DIR, "index.html"))) {
  console.error("[prepare-apk-assets] dist/ is missing or incomplete. Run `npm run build` first.");
  process.exit(1);
}

const SKIP_ROOT_ENTRIES = new Set([
  "offline-bundles",
  "sw.js",
  "_headers",
  ".nojekyll",
  "404.html",
  "ota-manifest.json"
]);

let fileCount = 0;
let totalBytes = 0;
let skippedBytes = 0;
let skippedExamBytes = 0;

function shouldSkip(relPosix) {
  const top = relPosix.split("/")[0];
  if (SKIP_ROOT_ENTRIES.has(top)) return true;
  // q/ch_*.json slices cover every question 1:1; full questions.json and duplicated res_*/pre_* exam slices are omitted
  if (/^data\/courses\/[^/]+\/questions\.json$/.test(relPosix)) return true;
  if (/^data\/courses\/[^/]+\/q\/(res|pre)_\d+\.json$/.test(relPosix)) return true;
  return false;
}

function copyTree(srcDir, destDir, base = "") {
  fs.mkdirSync(destDir, { recursive: true });
  for (const entry of fs.readdirSync(srcDir, { withFileTypes: true })) {
    const rel = base ? `${base}/${entry.name}` : entry.name;
    const srcPath = path.join(srcDir, entry.name);
    if (shouldSkip(rel)) {
      if (entry.isFile()) {
        const sz = fs.statSync(srcPath).size;
        skippedBytes += sz;
        if (/\/q\/(res|pre)_\d+\.json$/.test(rel)) skippedExamBytes += sz;
      }
      continue;
    }
    const destPath = path.join(destDir, entry.name);
    if (entry.isDirectory()) {
      copyTree(srcPath, destPath, rel);
    } else if (entry.isFile()) {
      fs.copyFileSync(srcPath, destPath);
      fileCount += 1;
      totalBytes += fs.statSync(srcPath).size;
    }
  }
}

// Sanity-check every course before copying
const coursesDir = path.join(SRC_DIR, "data", "courses");
if (fs.existsSync(coursesDir)) {
  for (const d of fs.readdirSync(coursesDir, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    const cDir = path.join(coursesDir, d.name);
    const chDir = path.join(cDir, "chapters");
    const qDir = path.join(cDir, "q");
    if (!fs.existsSync(path.join(cDir, "course_index.json"))) {
      console.error(`[prepare-apk-assets] Missing course_index.json for ${d.name}`);
      process.exit(1);
    }
    if (fs.existsSync(chDir)) {
      for (const cf of fs.readdirSync(chDir).filter((f) => f.endsWith(".json"))) {
        if (!fs.existsSync(path.join(qDir, cf))) {
          console.error(`[prepare-apk-assets] Missing quiz slice q/${cf} for ${d.name}`);
          process.exit(1);
        }
      }
    }
    if (!fs.existsSync(path.join(cDir, "exam_index.json"))) {
      console.error(`[prepare-apk-assets] Missing exam_index.json for ${d.name}`);
      process.exit(1);
    }
  }
}

fs.rmSync(OUT_DIR, { recursive: true, force: true });
copyTree(SRC_DIR, OUT_DIR);

// Ensure q/_ch_map.json exists in dist-apk (also already built into dist by vite.config.ts)
const { bytes: mapBytes } = ensureChMaps(OUT_DIR);

// Copy dist/ota-manifest.json -> dist-apk/ota-base.json so native APK knows its exact built-in SHA-256 baseline
const otaManifestSrc = path.join(SRC_DIR, "ota-manifest.json");
if (!fs.existsSync(otaManifestSrc)) {
  console.error("[prepare-apk-assets] dist/ota-manifest.json missing. Run `npm run build` first.");
  process.exit(1);
}
const otaBaseDest = path.join(OUT_DIR, "ota-base.json");
fs.copyFileSync(otaManifestSrc, otaBaseDest);
fileCount += 1;
totalBytes += fs.statSync(otaBaseDest).size;

// Verify required files made it into dist-apk
for (const reqFile of ["index.html", "boot-theme.js", "supabase-config.js", "version.json", "manifest.json", "ota-base.json"]) {
  if (!fs.existsSync(path.join(OUT_DIR, reqFile))) {
    console.error(`[prepare-apk-assets] Required file missing in dist-apk: ${reqFile}`);
    process.exit(1);
  }
}

const rawMb = (totalBytes / (1024 * 1024)).toFixed(1);
const skippedMb = (skippedBytes / (1024 * 1024)).toFixed(1);
const examMb = (skippedExamBytes / (1024 * 1024)).toFixed(1);
const mapKb = (mapBytes / 1024).toFixed(0);
console.log(
  `[prepare-apk-assets] Ready: ${fileCount} files | raw=${rawMb} MB (skipped ${skippedMb} MB incl. ${examMb} MB dup exam slices, _ch_map.json=${mapKb} KB, ota-base.json included)`
);
