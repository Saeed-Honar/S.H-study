/* Generates offline-manifest.json listing all data JSONs and lesson images with exact byte sizes */
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const ROOT = process.cwd();
const versionInfo = JSON.parse(fs.readFileSync(path.join(ROOT, "version.json"), "utf8"));

function walk(dir, filterFn, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, filterFn, acc);
    } else if (entry.isFile() && filterFn(full)) {
      const buf = fs.readFileSync(full);
      const hash = crypto.createHash("sha256").update(buf).digest("hex").slice(0, 10);
      const rel = path.relative(ROOT, full).split(path.sep).join("/");
      acc.push({ url: `./${rel}`, size: buf.length, hash });
    }
  }
  return acc;
}

const dataFiles = walk(path.join(ROOT, "data"), (p) => {
  if (!p.endsWith(".json")) return false;
  const rel = path.relative(ROOT, p).split(path.sep).join("/");
  // Exclude derived per-chapter/exam q/*.json slices (never cached in offline packs; cuts manifest & reported bytes in half)
  if (rel.startsWith("data/courses/") && rel.includes("/q/")) return false;
  return true;
})
  .sort((a, b) => a.url.localeCompare(b.url));
const imageFiles = walk(path.join(ROOT, "images"), (p) => /\.(webp|png|jpe?g|svg|gif)$/i.test(p))
  .sort((a, b) => a.url.localeCompare(b.url));

function collectReferencedImages(files) {
  const refs = new Set();
  for (const f of files) {
    const abs = path.join(ROOT, f.url.replace(/^\.\//, ""));
    try {
      const txt = fs.readFileSync(abs, "utf8");
      for (const m of txt.matchAll(/images\/[A-Za-z0-9_./-]+\.(?:webp|png|jpe?g|svg|gif)/gi)) {
        refs.add(`./${m[0]}`);
      }
    } catch (_) {}
  }
  return refs;
}

const quizDataFiles = dataFiles.filter((f) => f.url.endsWith("/questions.json"));
const lessonDataFiles = dataFiles.filter((f) => f.url.startsWith("./data/courses/") && f.url.includes("/chapters/"));
const quizImgRefs = collectReferencedImages(quizDataFiles);
const lessonImgRefs = collectReferencedImages(lessonDataFiles);
const imageUrlSet = new Set(imageFiles.map((f) => f.url));

const quizImages = [...quizImgRefs].filter((u) => imageUrlSet.has(u)).sort();
const lessonImages = [...lessonImgRefs].filter((u) => imageUrlSet.has(u)).sort();

const sumBytes = (list) => list.reduce((sum, item) => sum + item.size, 0);

const manifest = {
  version: versionInfo.version || "v53",
  generatedAt: new Date().toISOString(),
  dataBytes: sumBytes(dataFiles),
  imagesBytes: sumBytes(imageFiles),
  data: dataFiles,
  images: imageFiles,
  quizImages,
  lessonImages
};

const outPath = path.join(ROOT, "offline-manifest.json");
fs.writeFileSync(outPath, JSON.stringify(manifest), "utf8");
console.log(
  `Wrote offline-manifest.json: ${dataFiles.length} data files (${(manifest.dataBytes / 1048576).toFixed(2)} MB), ` +
  `${imageFiles.length} images (${(manifest.imagesBytes / 1048576).toFixed(2)} MB), ` +
  `${quizImages.length} quizImgs, ${lessonImages.length} lessonImgs`
);
