#!/usr/bin/env node
/**
 * Incremental S3-compatible uploader for Iranian national-intranet mirrors
 * (ArvanCloud Object Storage / Liara Object Storage / any HTTPS S3 bucket).
 *
 * Zero external npm dependencies (uses Node.js built-in crypto + fetch + AWS SigV4).
 * Never stores secrets in the repo — read credentials from environment variables only.
 *
 * Usage (PowerShell):
 *   $env:S3_ENDPOINT   = "https://s3.ir-thr-at1.arvanstorage.ir"
 *   $env:S3_BUCKET     = "scrub-study"
 *   $env:S3_ACCESS_KEY = "<your-access-key>"
 *   $env:S3_SECRET_KEY = "<your-secret-key>"
 *   # Optional: $env:S3_PREFIX = "scrub/"  (leave empty to serve web app from bucket root)
 *   # Optional: $env:S3_REGION = "ir-thr-at1" (default: "default")
 *
 *   node scripts/sync-iran-mirror.mjs --dry-run
 *   node scripts/sync-iran-mirror.mjs --cors --website
 *   node scripts/sync-iran-mirror.mjs --release-dir "E:\دانشگاه\Scrub-Studio\release-mirror"
 */

import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const DIST_DIR = path.join(ROOT, "dist");
const CACHE_FILE = path.join(ROOT, ".git", "scrub-iran-mirror-cache.json");
const CONCURRENCY = 6;
const MAX_RETRIES = 3;

const args = process.argv.slice(2);
const DRY_RUN = args.includes("--dry-run");
const APPLY_CORS = args.includes("--cors");
const APPLY_WEBSITE = args.includes("--website");
const FORCE_ALL = args.includes("--force");
const relIdx = args.indexOf("--release-dir");
const RELEASE_DIR = relIdx >= 0 && args[relIdx + 1] ? path.resolve(args[relIdx + 1]) : "";

const MIME_MAP = {
  ".html": "text/html; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".ttf": "font/ttf",
  ".woff2": "font/woff2",
  ".gz": "application/gzip",
  ".apk": "application/vnd.android.package-archive",
  ".spatch": "application/octet-stream",
  ".scrubpack": "application/octet-stream",
  ".txt": "text/plain; charset=utf-8",
  ".xml": "application/xml; charset=utf-8"
};

const SKIP_FILES = new Set(["_headers", ".nojekyll"]);

function getContentType(relPosix) {
  const ext = path.extname(relPosix).toLowerCase();
  return MIME_MAP[ext] || "application/octet-stream";
}

function getCacheControl(relPosix) {
  const base = path.posix.basename(relPosix);
  if (base === "version.json" || base === "ota-manifest.json" || base === "apk-update.json") {
    return "no-store, must-revalidate";
  }
  if (base === "sw.js" || base === "index.html" || base === "404.html" || base === "offline-manifest.json") {
    return "no-cache, must-revalidate";
  }
  if (relPosix.startsWith("assets/") || relPosix.startsWith("fonts/")) {
    return "public, max-age=31536000, immutable";
  }
  if (relPosix.startsWith("offline-bundles/")) {
    return "public, max-age=604800";
  }
  return "public, max-age=86400";
}

function isCommitLastFile(relPosix) {
  const base = path.posix.basename(relPosix);
  return base === "version.json" || base === "ota-manifest.json" || base === "apk-update.json" || base === "sw.js";
}

function sha256Hex(buf) {
  return crypto.createHash("sha256").update(buf).digest("hex");
}

function hmacSha256(key, data) {
  return crypto.createHmac("sha256", key).update(data, "utf8").digest();
}

function encodeS3Key(key) {
  return key
    .split("/")
    .map((seg) => encodeURIComponent(seg).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`))
    .join("/");
}

function walkFiles(dir, base = "", out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const rel = base ? `${base}/${entry.name}` : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, rel, out);
    } else if (entry.isFile()) {
      if (!base && SKIP_FILES.has(entry.name)) continue;
      out.push({ rel, full });
    }
  }
  return out;
}

function loadCache() {
  try {
    return JSON.parse(fs.readFileSync(CACHE_FILE, "utf8"));
  } catch {
    return {};
  }
}

function saveCache(obj) {
  try {
    fs.mkdirSync(path.dirname(CACHE_FILE), { recursive: true });
    fs.writeFileSync(CACHE_FILE, JSON.stringify(obj), "utf8");
  } catch {
    // Non-fatal if cache cannot be written
  }
}

function signS3Request({ method, endpointUrl, bucket, key, query = "", headers = {}, payloadHash, region, accessKey, secretKey }) {
  const ep = new URL(endpointUrl);
  const host = ep.host;
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, "");
  const dateStamp = amzDate.slice(0, 8);

  const rawPath = key ? `/${encodeURIComponent(bucket)}/${encodeS3Key(key)}` : `/${encodeURIComponent(bucket)}`;
  const canonicalQuery = query
    ? query
        .split("&")
        .filter(Boolean)
        .map((kv) => {
          const [k, v = ""] = kv.split("=");
          return `${encodeURIComponent(k)}=${encodeURIComponent(v)}`;
        })
        .sort()
        .join("&")
    : "";

  const allHeaders = {
    host,
    "x-amz-date": amzDate,
    "x-amz-content-sha256": payloadHash,
    ...Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), String(v).trim()]))
  };

  const sortedNames = Object.keys(allHeaders).sort();
  const canonicalHeaders = sortedNames.map((k) => `${k}:${allHeaders[k]}\n`).join("");
  const signedHeaders = sortedNames.join(";");

  const canonicalRequest = [method, rawPath, canonicalQuery, canonicalHeaders, signedHeaders, payloadHash].join("\n");
  const scope = `${dateStamp}/${region}/s3/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256Hex(Buffer.from(canonicalRequest, "utf8"))].join("\n");

  const kDate = hmacSha256(`AWS4${secretKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, "s3");
  const kSigning = hmacSha256(kService, "aws4_request");
  const signature = crypto.createHmac("sha256", kSigning).update(stringToSign, "utf8").digest("hex");

  const authorization = `AWS4-HMAC-SHA256 Credential=${accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  const url = `${ep.origin}${rawPath}${query ? `?${query}` : ""}`;

  const fetchHeaders = {};
  for (const [k, v] of Object.entries(allHeaders)) {
    if (k !== "host") fetchHeaders[k] = v;
  }
  fetchHeaders.authorization = authorization;
  return { url, headers: fetchHeaders };
}

async function putObjectWithRetry(cfg, key, body, contentType, cacheControl, acl = "public-read") {
  const payloadHash = sha256Hex(body);
  const extraHeaders = {
    "content-type": contentType,
    "content-length": String(body.length)
  };
  if (cacheControl) extraHeaders["cache-control"] = cacheControl;
  if (acl) extraHeaders["x-amz-acl"] = acl;

  let lastErr;
  for (let attempt = 1; attempt <= MAX_RETRIES; attempt += 1) {
    try {
      const signed = signS3Request({
        method: "PUT",
        endpointUrl: cfg.endpoint,
        bucket: cfg.bucket,
        key,
        headers: extraHeaders,
        payloadHash,
        region: cfg.region,
        accessKey: cfg.accessKey,
        secretKey: cfg.secretKey
      });
      const resp = await fetch(signed.url, {
        method: "PUT",
        headers: signed.headers,
        body
      });
      if (resp.ok) return;
      const errTxt = await resp.text().catch(() => "");
      lastErr = new Error(`HTTP ${resp.status} uploading ${key}: ${errTxt.slice(0, 180)}`);
    } catch (err) {
      lastErr = err;
    }
    await new Promise((r) => setTimeout(r, attempt * 800));
  }
  throw lastErr;
}

async function putBucketSubresource(cfg, query, xmlBody) {
  const body = Buffer.from(xmlBody, "utf8");
  const payloadHash = sha256Hex(body);
  const signed = signS3Request({
    method: "PUT",
    endpointUrl: cfg.endpoint,
    bucket: cfg.bucket,
    key: "",
    query,
    headers: {
      "content-type": "application/xml; charset=utf-8",
      "content-md5": crypto.createHash("md5").update(body).digest("base64"),
      "content-length": String(body.length)
    },
    payloadHash,
    region: cfg.region,
    accessKey: cfg.accessKey,
    secretKey: cfg.secretKey
  });
  const resp = await fetch(signed.url, { method: "PUT", headers: signed.headers, body });
  if (!resp.ok) {
    const errTxt = await resp.text().catch(() => "");
    throw new Error(`HTTP ${resp.status} setting ?${query}: ${errTxt.slice(0, 220)}`);
  }
}

async function main() {
  if (!fs.existsSync(DIST_DIR)) {
    console.error("[iran-mirror] dist/ missing — run `npm run build` first.");
    process.exit(1);
  }

  const prefixRaw = (process.env.S3_PREFIX || "").trim().replace(/^\/+|\/+$/g, "");
  const prefix = prefixRaw ? `${prefixRaw}/` : "";

  const distFiles = walkFiles(DIST_DIR).map((f) => ({
    rel: f.rel,
    full: f.full,
    key: `${prefix}${f.rel}`
  }));

  const releaseFiles = [];
  if (RELEASE_DIR && fs.existsSync(RELEASE_DIR)) {
    for (const name of fs.readdirSync(RELEASE_DIR)) {
      if (name === "apk-update.json" || /^Scrub-v.+\.apk$/i.test(name) || /^Scrub-patch-.+\.spatch$/i.test(name)) {
        const full = path.join(RELEASE_DIR, name);
        if (fs.statSync(full).isFile()) {
          releaseFiles.push({ rel: name, full, key: `${prefix}${name}` });
        }
      }
    }
  }

  const allFiles = [...distFiles, ...releaseFiles];
  const totalBytes = allFiles.reduce((s, f) => s + fs.statSync(f.full).size, 0);

  if (DRY_RUN) {
    console.log(
      `[iran-mirror] DRY RUN: ${allFiles.length} files (${(totalBytes / 1048576).toFixed(1)} MB)` +
        (releaseFiles.length ? ` including ${releaseFiles.length} release assets` : "")
    );
    const samples = ["index.html", "version.json", "sw.js", "ota-manifest.json"].filter((s) =>
      allFiles.some((f) => f.rel === s)
    );
    for (const s of samples) {
      console.log(`  - ${prefix}${s} | ${getContentType(s)} | Cache-Control: ${getCacheControl(s)}`);
    }
    if (APPLY_CORS) console.log("  - Would apply CORS XML (GET, HEAD, AllowedOrigin: *)");
    if (APPLY_WEBSITE) console.log("  - Would apply Static Website config (index.html / 404.html)");
    return;
  }

  const cfg = {
    endpoint: (process.env.S3_ENDPOINT || "https://s3.ir-thr-at1.arvanstorage.ir").trim().replace(/\/+$/, ""),
    region: (process.env.S3_REGION || "default").trim(),
    bucket: (process.env.S3_BUCKET || "").trim(),
    accessKey: (process.env.S3_ACCESS_KEY || "").trim(),
    secretKey: (process.env.S3_SECRET_KEY || "").trim()
  };

  if (!cfg.bucket || !cfg.accessKey || !cfg.secretKey) {
    console.error("[iran-mirror] Missing S3_BUCKET, S3_ACCESS_KEY, or S3_SECRET_KEY environment variables.");
    process.exit(1);
  }
  if (!cfg.endpoint.startsWith("https://")) {
    console.error("[iran-mirror] S3_ENDPOINT must use https://");
    process.exit(1);
  }

  if (APPLY_CORS) {
    const corsXml = [
      "<CORSConfiguration>",
      "  <CORSRule>",
      "    <AllowedOrigin>*</AllowedOrigin>",
      "    <AllowedMethod>GET</AllowedMethod>",
      "    <AllowedMethod>HEAD</AllowedMethod>",
      "    <AllowedHeader>*</AllowedHeader>",
      "    <MaxAgeSeconds>3600</MaxAgeSeconds>",
      "  </CORSRule>",
      "</CORSConfiguration>"
    ].join("\n");
    await putBucketSubresource(cfg, "cors", corsXml);
    console.log("[iran-mirror] CORS policy applied.");
  }

  if (APPLY_WEBSITE) {
    const webXml = [
      "<WebsiteConfiguration>",
      "  <IndexDocument><Suffix>index.html</Suffix></IndexDocument>",
      "  <ErrorDocument><Key>404.html</Key></ErrorDocument>",
      "</WebsiteConfiguration>"
    ].join("\n");
    await putBucketSubresource(cfg, "website", webXml);
    console.log("[iran-mirror] Static website config applied (index.html / 404.html).");
  }

  const cacheScope = `${cfg.endpoint}|${cfg.bucket}`;
  const fullCache = loadCache();
  const bucketCache = FORCE_ALL ? {} : fullCache[cacheScope] || {};

  const toUpload = [];
  for (const item of allFiles) {
    const buf = fs.readFileSync(item.full);
    const hash = sha256Hex(buf);
    if (bucketCache[item.key] === hash) continue;
    toUpload.push({ ...item, hash, size: buf.length });
  }

  const regular = toUpload.filter((f) => !isCommitLastFile(f.rel));
  const commitLast = toUpload.filter((f) => isCommitLastFile(f.rel));
  console.log(
    `[iran-mirror] Uploading ${toUpload.length} changed / ${allFiles.length} total files ` +
      `(${(toUpload.reduce((s, f) => s + f.size, 0) / 1048576).toFixed(1)} MB) to ${cfg.bucket}...`
  );

  let done = 0;
  async function runQueue(items) {
    let idx = 0;
    const workers = Array.from({ length: Math.min(CONCURRENCY, items.length) }, async () => {
      while (idx < items.length) {
        const current = items[idx++];
        const body = fs.readFileSync(current.full);
        await putObjectWithRetry(cfg, current.key, body, getContentType(current.rel), getCacheControl(current.rel));
        bucketCache[current.key] = current.hash;
        done += 1;
        if (done % 50 === 0 || done === toUpload.length) {
          console.log(`[iran-mirror] ${done}/${toUpload.length}`);
        }
      }
    });
    await Promise.all(workers);
  }

  await runQueue(regular);
  // Upload version/manifest/sw strictly last so clients never see a half-uploaded release
  await runQueue(commitLast);

  fullCache[cacheScope] = bucketCache;
  saveCache(fullCache);

  const host = new URL(cfg.endpoint).host;
  console.log(`[iran-mirror] DONE! Public HTTPS base URL: https://${cfg.bucket}.${host}/${prefix}`);
}

main().catch((err) => {
  console.error("[iran-mirror] FAILED:", err instanceof Error ? err.message : err);
  process.exit(1);
});
