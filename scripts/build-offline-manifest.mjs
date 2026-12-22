/* Generates offline-manifest.json listing all data JSONs and lesson images with exact byte sizes */
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const versionInfo = JSON.parse(fs.readFileSync(path.join(ROOT, "version.json"), "utf8"));

function walk(dir, filterFn, acc = []) {
  if (!fs.existsSync(dir)) return acc;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full, filterFn, acc);
    } else if (entry.isFile() && filterFn(full)) {
      const stat = fs.statSync(full);
      const rel = path.relative(ROOT, full).split(path.sep).join("/");
      acc.push({ url: `./${rel}`, size: stat.size });
    }
  }
  return acc;
}

const dataFiles = walk(path.join(ROOT, "data"), (p) => p.endsWith(".json"))
  .sort((a, b) => a.url.localeCompare(b.url));
const imageFiles = walk(path.join(ROOT, "images"), (p) => /\.(webp|png|jpe?g|svg|gif)$/i.test(p))
  .sort((a, b) => a.url.localeCompare(b.url));

const sumBytes = (list) => list.reduce((sum, item) => sum + item.size, 0);

const manifest = {
  version: versionInfo.version || "v39",
  generatedAt: new Date().toISOString(),
  dataBytes: sumBytes(dataFiles),
  imagesBytes: sumBytes(imageFiles),
  data: dataFiles,
  images: imageFiles
};

const outPath = path.join(ROOT, "offline-manifest.json");
fs.writeFileSync(outPath, JSON.stringify(manifest), "utf8");
console.log(
  `Wrote offline-manifest.json: ${dataFiles.length} data files (${(manifest.dataBytes / 1048576).toFixed(2)} MB), ` +
  `${imageFiles.length} images (${(manifest.imagesBytes / 1048576).toFixed(2)} MB)`
);
