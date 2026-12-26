import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const ROOT = process.cwd();
let failures = 0;

function fail(msg) {
  failures += 1;
  console.error(`FAIL: ${msg}`);
}

function ok(msg) {
  console.log(`PASS: ${msg}`);
}

// 1. JS syntax check across root and js/
const jsFiles = [
  "app.js",
  "icons.js",
  "sw.js",
  "supabase-config.js",
  ...fs.readdirSync(path.join(ROOT, "js")).filter((f) => f.endsWith(".js")).map((f) => `js/${f}`)
];

for (const rel of jsFiles) {
  const full = path.join(ROOT, rel);
  const src = fs.readFileSync(full, "utf8");
  const isEsm = rel === "app.js" || rel.startsWith("js/");
  const args = isEsm ? ["--input-type=module", "--check"] : ["--check", full];
  const res = isEsm
    ? spawnSync(process.execPath, args, { input: src, encoding: "utf8" })
    : spawnSync(process.execPath, args, { encoding: "utf8" });
  if (res.status !== 0) fail(`Syntax error in ${rel}: ${(res.stderr || res.stdout).trim()}`);
}
if (failures === 0) ok(`Syntax check passed for ${jsFiles.length} JS files`);

// 2. ES module import/export integrity
const exportMap = new Map();
const esmFiles = jsFiles.filter((f) => f === "app.js" || f.startsWith("js/"));
for (const rel of esmFiles) {
  const src = fs.readFileSync(path.join(ROOT, rel), "utf8");
  const names = new Set();
  for (const m of src.matchAll(/export\s+(?:async\s+)?(?:function|const|let|var|class)\s+([A-Za-z0-9_$]+)/g)) {
    names.add(m[1]);
  }
  for (const m of src.matchAll(/export\s*\{([^}]+)\}/g)) {
    for (const part of m[1].split(",")) {
      const cleaned = part.trim().split(/\s+as\s+/i).pop()?.trim();
      if (cleaned) names.add(cleaned);
    }
  }
  exportMap.set(path.resolve(ROOT, rel), names);
}

let importErrors = 0;
for (const rel of esmFiles) {
  const full = path.resolve(ROOT, rel);
  const src = fs.readFileSync(full, "utf8");
  for (const m of src.matchAll(/import\s*\{([^}]+)\}\s*from\s*["'](\.[^"']+)["']/g)) {
    const target = path.resolve(path.dirname(full), m[2]);
    if (!fs.existsSync(target)) {
      fail(`${rel}: missing import target ${m[2]}`);
      importErrors += 1;
      continue;
    }
    const exports = exportMap.get(target) || new Set();
    for (const item of m[1].split(",")) {
      const sym = item.trim().split(/\s+as\s+/i)[0]?.trim();
      if (sym && !exports.has(sym)) {
        fail(`${rel}: "${sym}" not exported by ${m[2]}`);
        importErrors += 1;
      }
    }
  }
  for (const dm of src.matchAll(/import\(\s*["'](\.[^"']+)["']\s*\)/g)) {
    const target = path.resolve(path.dirname(full), dm[1]);
    if (!fs.existsSync(target)) {
      fail(`${rel}: missing dynamic import target ${dm[1]}`);
      importErrors += 1;
    }
  }
}
if (importErrors === 0) ok("All static & dynamic ESM imports and named exports match");

// 3. CSS brace balance & minified styles.min.css check
for (const cssName of ["styles.css", "styles.min.css"]) {
  const cssPath = path.join(ROOT, cssName);
  if (!fs.existsSync(cssPath)) {
    fail(`${cssName} missing (run node scripts/build-css.mjs)`);
    continue;
  }
  const css = fs.readFileSync(cssPath, "utf8");
  let depth = 0;
  for (let i = 0; i < css.length; i += 1) {
    if (css[i] === "{") depth += 1;
    else if (css[i] === "}") depth -= 1;
    if (depth < 0) {
      fail(`${cssName} has extra closing brace`);
      break;
    }
  }
  if (depth !== 0) fail(`${cssName} unbalanced braces (depth=${depth})`);
  else ok(`${cssName} braces balanced (${(css.length / 1024).toFixed(1)}KB)`);
}

// 4. sw.js APP_SHELL & STATIC_ASSETS entries exist on disk
const swSrc = fs.readFileSync(path.join(ROOT, "sw.js"), "utf8");
for (const arrName of ["APP_SHELL", "STATIC_ASSETS"]) {
  const m = swSrc.match(new RegExp(`const ${arrName} = \\[([\\s\\S]*?)\\];`));
  if (!m) {
    fail(`sw.js ${arrName} array not found`);
  } else {
    const entries = [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
    let missing = 0;
    for (const entry of entries) {
      if (entry === "./") continue;
      const cleanRel = entry.replace(/^\.\//, "").split("?")[0];
      if (!fs.existsSync(path.join(ROOT, cleanRel))) {
        fail(`sw.js ${arrName} missing file: ${entry}`);
        missing += 1;
      }
    }
    if (missing === 0) ok(`sw.js ${arrName} verified (${entries.length} entries)`);
  }
}

// 5. Highlight core markers intact
const readerSrc = fs.readFileSync(path.join(ROOT, "js/reader.js"), "utf8");
const mdSrc = fs.readFileSync(path.join(ROOT, "js/markdown.js"), "utf8");
if (!mdSrc.includes("renderChunkedInline") || !mdSrc.includes("info-chunk") || !readerSrc.includes("toggleChunkHighlight")) {
  fail("Highlight core markers missing in js/markdown.js or js/reader.js");
} else {
  ok("Highlight core markers intact");
}

// 6. PWA version & manifest sync
const versionJson = JSON.parse(fs.readFileSync(path.join(ROOT, "version.json"), "utf8"));
const constantsSrc = fs.readFileSync(path.join(ROOT, "js/constants.js"), "utf8");
const appVerMatch = constantsSrc.match(/export const APP_VERSION = "([^"]+)"/);
const cacheNameMatch = swSrc.match(/const CACHE_NAME = "([^"]+)"/);
if (!versionJson.version || !versionJson.cache) {
  fail("version.json missing version or cache fields");
} else if (!appVerMatch || appVerMatch[1] !== versionJson.version) {
  fail(`APP_VERSION (${appVerMatch?.[1]}) does not match version.json (${versionJson.version})`);
} else if (!cacheNameMatch || cacheNameMatch[1] !== versionJson.cache) {
  fail(`sw.js CACHE_NAME (${cacheNameMatch?.[1]}) does not match version.json (${versionJson.cache})`);
} else {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8"));
  if (!manifest.display || !Array.isArray(manifest.icons) || manifest.icons.length === 0) {
    fail("manifest.json missing display or icons");
  } else {
    ok(`PWA version synced (${versionJson.version} / ${versionJson.cache}) and manifest valid`);
  }
}

// 7. Offline manifest entries exist on disk
const offlineManifestPath = path.join(ROOT, "offline-manifest.json");
if (!fs.existsSync(offlineManifestPath)) {
  fail("offline-manifest.json missing");
} else {
  const om = JSON.parse(fs.readFileSync(offlineManifestPath, "utf8"));
  const allEntries = [...(om.data || []), ...(om.images || [])];
  let missing = 0;
  for (const item of allEntries) {
    const cleanRel = String(item.url || "").replace(/^\.\//, "");
    if (!cleanRel || !fs.existsSync(path.join(ROOT, cleanRel))) {
      fail(`offline-manifest.json missing file: ${item.url}`);
      missing += 1;
    }
  }
  // Check offline bundles if present
  if (Array.isArray(om.bundles)) {
    let bMissing = 0;
    for (const b of om.bundles) {
      const cleanRel = String(b.url || "").replace(/^\.\//, "");
      if (!cleanRel || !fs.existsSync(path.join(ROOT, cleanRel))) {
        fail(`offline-manifest.json missing bundle: ${b.url}`);
        bMissing += 1;
      }
    }
    if (bMissing === 0 && om.bundles.length > 0) ok(`offline-bundles verified (${om.bundles.length} bundles)`);
  }
  if (missing === 0) ok(`offline-manifest.json verified (${om.data.length} data, ${om.images.length} images)`);
}

// 8. Prebuilt O(1) performance indexes exist (sharded search + chart + per-chapter quiz slices)
const metaIndexPath = path.join(ROOT, "data/search/meta.json");
if (!fs.existsSync(metaIndexPath)) {
  fail("data/search/meta.json missing (run node scripts/build-perf-indexes.mjs)");
} else {
  const meta = JSON.parse(fs.readFileSync(metaIndexPath, "utf8"));
  const coursesRoot = path.join(ROOT, "data/courses");
  let perfMissing = 0;
  for (let s = 0; s < (meta.numShards || 64); s += 1) {
    if (!fs.existsSync(path.join(ROOT, `data/search/s/${s}.json`))) {
      fail(`Missing search shard: data/search/s/${s}.json`);
      perfMissing += 1;
    }
  }
  for (const name of fs.readdirSync(coursesRoot)) {
    const cDir = path.join(coursesRoot, name);
    if (!fs.statSync(cDir).isDirectory()) continue;
    for (const rel of [
      `data/courses/${name}/chart_index.json`,
      `data/courses/${name}/exam_index.json`,
      `data/search/d/l_${name}.json`
    ]) {
      if (!fs.existsSync(path.join(ROOT, rel))) {
        fail(`Missing prebuilt perf index: ${rel}`);
        perfMissing += 1;
      }
    }
    if (!fs.existsSync(path.join(ROOT, `data/courses/${name}/q`))) {
      fail(`Missing per-chapter quiz slices dir: data/courses/${name}/q`);
      perfMissing += 1;
    }
  }
  if (perfMissing === 0) ok(`Prebuilt O(1) search (${meta.numShards} shards) & chart/quiz indexes verified`);
}

if (failures > 0) {
  console.error(`\nStatic check failed with ${failures} error(s).`);
  process.exit(1);
}
console.log("\nAll static checks passed.");
