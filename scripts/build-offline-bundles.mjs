/* Builds compact hybrid offline archive bundles (.scrubpack / .scrubpack.gz) from offline-manifest.json */
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import crypto from "node:crypto";

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, "offline-bundles");
const MAX_RAW_CHUNK_BYTES = 16 * 1024 * 1024; // 16 MB per binary image chunk (well under GitHub limits)
const MAGIC = Buffer.from("SPK1", "ascii");

const MIME_BY_EXT = {
  ".json": "application/json; charset=utf-8",
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".gif": "image/gif"
};

function getMime(relUrl) {
  const ext = path.extname(relUrl).toLowerCase();
  return MIME_BY_EXT[ext] || "application/octet-stream";
}

function isMdDataUrl(url) {
  return (
    url === "./data/index.json" ||
    url.startsWith("./data/chapters/") ||
    url.startsWith("./data/books/") ||
    url === "./data/search/meta.json" ||
    url === "./data/search/d/b_mcgee.json" ||
    url === "./data/search/d/b_bates.json"
  );
}

function isCourseCoreDataUrl(url) {
  return (
    (url.startsWith("./data/courses/") && (
      url.endsWith("/course_index.json") ||
      url.endsWith("/chart_index.json") ||
      url.endsWith("/exam_index.json")
    )) ||
    url === "./data/search/meta.json" ||
    url.startsWith("./data/search/s/")
  );
}

function isQuizDataUrl(url) {
  return (
    (url.startsWith("./data/courses/") && url.endsWith("/questions.json")) ||
    url.startsWith("./data/search/d/q_")
  );
}

function isLessonDataUrl(url) {
  return (
    (url.startsWith("./data/courses/") && url.includes("/chapters/")) ||
    url.startsWith("./data/search/d/l_")
  );
}

function writeScrubpack(name, items, useGzip) {
  if (!items.length) return null;
  const headerEntries = [];
  const payloads = [];
  let offset = 0;

  for (const item of items) {
    const cleanRel = item.url.replace(/^\.\//, "");
    const buf = fs.readFileSync(path.join(ROOT, cleanRel));
    headerEntries.push([item.url, getMime(cleanRel), offset, buf.length, item.hash]);
    payloads.push(buf);
    offset += buf.length;
  }

  const headerBuf = Buffer.from(JSON.stringify(headerEntries), "utf8");
  const lenBuf = Buffer.allocUnsafe(4);
  lenBuf.writeUInt32LE(headerBuf.length, 0);

  let rawBundle = Buffer.concat([MAGIC, lenBuf, headerBuf, ...payloads]);
  let finalBuf = rawBundle;
  let ext = ".scrubpack";
  if (useGzip) {
    finalBuf = zlib.gzipSync(rawBundle, { level: 9 });
    ext = ".scrubpack.gz";
  }

  const fileName = `${name}${ext}`;
  const fullOut = path.join(OUT_DIR, fileName);
  fs.writeFileSync(fullOut, finalBuf);
  const hash = crypto.createHash("sha256").update(finalBuf).digest("hex").slice(0, 10);

  return {
    id: name,
    url: `./offline-bundles/${fileName}`,
    gzip: useGzip,
    rawBytes: rawBundle.length,
    size: finalBuf.length,
    hash,
    fileCount: items.length
  };
}

function splitIntoChunks(items, maxBytes) {
  const chunks = [];
  let cur = [];
  let curSize = 0;
  for (const it of items) {
    const s = Number(it.size) || 0;
    if (cur.length > 0 && curSize + s > maxBytes) {
      chunks.push(cur);
      cur = [];
      curSize = 0;
    }
    cur.push(it);
    curSize += s;
  }
  if (cur.length) chunks.push(cur);
  return chunks;
}

const manifestPath = path.join(ROOT, "offline-manifest.json");
const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));

fs.rmSync(OUT_DIR, { recursive: true, force: true });
fs.mkdirSync(OUT_DIR, { recursive: true });

const dataByUrl = new Map(manifest.data.map((f) => [f.url, f]));
const imgByUrl = new Map(manifest.images.map((f) => [f.url, f]));

const quizImgSet = new Set(manifest.quizImages || []);
const lessonImgSet = new Set(manifest.lessonImages || []);

const mdImgs = manifest.images.filter(
  (f) => f.url.startsWith("./images/ch_") || f.url.startsWith("./images/books/")
);
const sharedCourseImgs = manifest.images.filter((f) => quizImgSet.has(f.url) && lessonImgSet.has(f.url));
const quizOnlyImgs = manifest.images.filter((f) => quizImgSet.has(f.url) && !lessonImgSet.has(f.url));
const lessonOnlyImgs = manifest.images.filter((f) => lessonImgSet.has(f.url) && !quizImgSet.has(f.url));

const mdData = manifest.data.filter((f) => isMdDataUrl(f.url) && f.url !== "./data/search/meta.json");
const coreData = manifest.data.filter((f) => isCourseCoreDataUrl(f.url));
const quizData = manifest.data.filter((f) => isQuizDataUrl(f.url));
const lessonData = manifest.data.filter((f) => isLessonDataUrl(f.url));

const bundles = {};
const add = (rec, cats) => {
  if (!rec) return;
  bundles[rec.id] = { ...rec, cats };
};

// Compressed JSON data bundles (huge savings!)
add(writeScrubpack("md-data", mdData, true), ["md", "all"]);
add(writeScrubpack("core-data", coreData, true), ["quiz", "lessons", "all"]);
add(writeScrubpack("quiz-data", quizData, true), ["quiz", "all"]);
add(writeScrubpack("lessons-data", lessonData, true), ["lessons", "all"]);

// Raw WebP image bundles split <= 16 MB each (zero wasted gzip CPU on already-compressed WebP)
splitIntoChunks(mdImgs, MAX_RAW_CHUNK_BYTES).forEach((chunk, i) => {
  add(writeScrubpack(`md-img-${i}`, chunk, false), ["md", "all"]);
});
splitIntoChunks(sharedCourseImgs, MAX_RAW_CHUNK_BYTES).forEach((chunk, i) => {
  add(writeScrubpack(`shared-img-${i}`, chunk, false), ["quiz", "lessons", "all"]);
});
splitIntoChunks(quizOnlyImgs, MAX_RAW_CHUNK_BYTES).forEach((chunk, i) => {
  add(writeScrubpack(`quiz-img-${i}`, chunk, false), ["quiz", "all"]);
});
splitIntoChunks(lessonOnlyImgs, MAX_RAW_CHUNK_BYTES).forEach((chunk, i) => {
  add(writeScrubpack(`lessons-img-${i}`, chunk, false), ["lessons", "all"]);
});

// Store compact bundle index inside offline-manifest.json
manifest.bundles = Object.values(bundles);

// Verify every data/image url referenced by quiz/lessons/md is accounted for (safety guard)
const bundledUrls = new Set();
for (const arr of [mdData, coreData, quizData, lessonData, mdImgs, sharedCourseImgs, quizOnlyImgs, lessonOnlyImgs]) {
  for (const it of arr) bundledUrls.add(it.url);
}
const missingDataCount = [...dataByUrl.keys()].filter((u) => !u.includes("/q/") && !bundledUrls.has(u)).length;
const missingImgCount = [...imgByUrl.keys()].filter((u) => !bundledUrls.has(u)).length;

fs.writeFileSync(manifestPath, JSON.stringify(manifest), "utf8");

const totalWire = manifest.bundles.reduce((s, b) => s + b.size, 0);
const totalRaw = manifest.bundles.reduce((s, b) => s + b.rawBytes, 0);
console.log(`Built ${manifest.bundles.length} bundles: ${(totalRaw / 1048576).toFixed(2)} MB raw -> ${(totalWire / 1048576).toFixed(2)} MB wire`);
for (const b of manifest.bundles) {
  console.log(`  ${b.id}${b.gzip ? ".gz" : ""}: ${b.fileCount} files, ${(b.size / 1048576).toFixed(2)} MB (raw ${(b.rawBytes / 1048576).toFixed(2)} MB) [${b.cats.join(",")}]`);
}
if (missingDataCount || missingImgCount) {
  console.log(`  note: ${missingDataCount} data + ${missingImgCount} unreferenced images kept as individual delta files`);
}
