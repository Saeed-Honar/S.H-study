import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const SKIP_ROOT = new Set([
  "offline-bundles",
  "sw.js",
  "_headers",
  ".nojekyll",
  "404.html",
  "version.json",
  "ota-manifest.json",
  "ota-base.json",
  "offline-manifest.json"
]);

export function shouldSkipForApk(relPosix) {
  const top = relPosix.split("/")[0];
  if (SKIP_ROOT.has(top)) return true;
  if (/^data\/courses\/[^/]+\/questions\.json$/.test(relPosix)) return true;
  if (/^data\/courses\/[^/]+\/q\/(res|pre)_\d+\.json$/.test(relPosix)) return true;
  return false;
}

export function classifyOtaKind(relPosix) {
  if (relPosix.startsWith("data/") || relPosix.startsWith("images/")) return "d";
  return "c";
}

export function ensureChMaps(targetRoot) {
  const coursesDir = path.join(targetRoot, "data", "courses");
  if (!fs.existsSync(coursesDir)) return { count: 0, bytes: 0 };
  let count = 0;
  let bytes = 0;
  for (const d of fs.readdirSync(coursesDir, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    const qDir = path.join(coursesDir, d.name, "q");
    if (!fs.existsSync(qDir)) continue;
    const qToCh = {};
    const chFiles = fs.readdirSync(qDir).filter((f) => /^ch_.*\.json$/.test(f)).sort();
    for (const qf of chFiles) {
      const chId = qf.slice(0, -5);
      const pack = JSON.parse(fs.readFileSync(path.join(qDir, qf), "utf8"));
      for (const q of pack.questions || []) {
        if (q && q.q_id) qToCh[q.q_id] = chId;
      }
    }
    const json = JSON.stringify(qToCh);
    fs.writeFileSync(path.join(qDir, "_ch_map.json"), json, "utf8");
    count += 1;
    bytes += Buffer.byteLength(json, "utf8");
  }
  return { count, bytes };
}

function walkFiles(dir, base = "", out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = base ? `${base}/${entry.name}` : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, rel, out);
    } else if (entry.isFile()) {
      if (shouldSkipForApk(rel)) continue;
      out.push({ rel, full });
    }
  }
  return out;
}

function sha256Hex(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

export function generateOtaManifest(distDir, rootDir) {
  const versionPath = path.join(rootDir, "version.json");
  const apkVersionPath = path.join(rootDir, "android", "apk-version.json");
  const versionJson = fs.existsSync(versionPath)
    ? JSON.parse(fs.readFileSync(versionPath, "utf8"))
    : { version: "v85" };
  const apkJson = fs.existsSync(apkVersionPath)
    ? JSON.parse(fs.readFileSync(apkVersionPath, "utf8"))
    : { version: "1.0.0", minApkVersion: "1.0.0" };

  const webVersion = String(versionJson.version || "v85");
  const apkVersion = String(apkJson.version || "1.0.0");
  const minApkVersion = String(apkJson.minApkVersion || "1.0.0");

  const entries = walkFiles(distDir).sort((a, b) => a.rel.localeCompare(b.rel));
  const files = {};
  const allDigestParts = [];
  const codeDigestParts = [];

  for (const { rel, full } of entries) {
    const buf = fs.readFileSync(full);
    const hash = sha256Hex(buf);
    const kind = classifyOtaKind(rel);
    files[rel] = [hash, buf.length, kind];
    const line = `${rel}:${hash}:${kind}`;
    allDigestParts.push(line);
    if (kind === "c") codeDigestParts.push(line);
  }

  const otaHash = sha256Hex(Buffer.from(allDigestParts.join("\n"), "utf8")).slice(0, 12);
  const otaCodeHash = sha256Hex(Buffer.from(codeDigestParts.join("\n"), "utf8")).slice(0, 12);

  const manifest = {
    schema: 1,
    webVersion,
    apkVersion,
    minApkVersion,
    otaHash,
    otaCodeHash,
    files
  };

  fs.writeFileSync(path.join(distDir, "ota-manifest.json"), JSON.stringify(manifest), "utf8");

  const distVersion = {
    ...versionJson,
    version: webVersion,
    apkVersion,
    minApkVersion,
    otaHash,
    otaCodeHash
  };
  fs.writeFileSync(path.join(distDir, "version.json"), JSON.stringify(distVersion, null, 2), "utf8");

  return {
    fileCount: entries.length,
    otaHash,
    otaCodeHash,
    apkVersion,
    minApkVersion
  };
}
