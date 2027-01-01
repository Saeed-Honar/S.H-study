import fs from "node:fs";
import path from "node:path";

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
  "404.html"
]);

let fileCount = 0;
let totalBytes = 0;
let skippedBytes = 0;
let skippedExamBytes = 0;
let mapBytes = 0;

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

// Sanity-check every course and prepare tiny q/_ch_map.json lookup so exam_desc assembles pages from ch_*.json accurately
const coursesDir = path.join(SRC_DIR, "data", "courses");
const chMaps = new Map();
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
    const qToCh = {};
    for (const qf of fs.readdirSync(qDir).filter((f) => /^ch_.*\.json$/.test(f)).sort()) {
      const chId = qf.slice(0, -5);
      const pack = JSON.parse(fs.readFileSync(path.join(qDir, qf), "utf8"));
      for (const q of pack.questions || []) {
        if (q && q.q_id) qToCh[q.q_id] = chId;
      }
    }
    chMaps.set(d.name, qToCh);
  }
}

fs.rmSync(OUT_DIR, { recursive: true, force: true });
copyTree(SRC_DIR, OUT_DIR);

// Write compact q/_ch_map.json per course (replaces ~28 MB of duplicated res_*/pre_* slices)
for (const [courseId, qToCh] of chMaps.entries()) {
  const mapPath = path.join(OUT_DIR, "data", "courses", courseId, "q", "_ch_map.json");
  const json = JSON.stringify(qToCh);
  fs.writeFileSync(mapPath, json, "utf8");
  const sz = Buffer.byteLength(json, "utf8");
  fileCount += 1;
  totalBytes += sz;
  mapBytes += sz;
}

// Verify required files made it into dist-apk
for (const reqFile of ["index.html", "supabase-config.js", "version.json", "manifest.json"]) {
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
  `[prepare-apk-assets] Ready: ${fileCount} files | raw=${rawMb} MB (skipped ${skippedMb} MB incl. ${examMb} MB dup exam slices, added ${mapKb} KB _ch_map.json)`
);
