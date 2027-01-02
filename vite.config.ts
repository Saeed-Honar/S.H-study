import fs from "node:fs";
import path from "node:path";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { buildSync } from "esbuild";
import { ensureChMaps, generateOtaManifest } from "./scripts/ota-utils.mjs";

const ROOT = process.cwd();

const STATIC_DIRS = ["data", "images", "fonts", "icons", "offline-bundles"];
const STATIC_FILES = [
  "offline-manifest.json",
  "version.json",
  "manifest.json",
  "boot-theme.js",
  "supabase-config.js",
  "404.html",
  "_headers",
  ".nojekyll"
];

const MIME_MAP: Record<string, string> = {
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
  ".ttf": "font/ttf",
  ".woff2": "font/woff2",
  ".gz": "application/gzip",
  ".scrubpack": "application/octet-stream"
};

function syncDirIncremental(
  src: string,
  dest: string,
  skip?: (relPath: string) => boolean,
  base = ""
) {
  if (!fs.existsSync(src)) return;
  fs.mkdirSync(dest, { recursive: true });
  const srcEntries = fs.readdirSync(src, { withFileTypes: true });
  const keptNames = new Set<string>();
  for (const entry of srcEntries) {
    const rel = base ? `${base}/${entry.name}` : entry.name;
    if (skip && skip(rel)) continue;
    const srcPath = path.join(src, entry.name);
    const destPath = path.join(dest, entry.name);
    keptNames.add(entry.name);
    if (entry.isDirectory()) {
      syncDirIncremental(srcPath, destPath, skip, rel);
    } else {
      const sStat = fs.statSync(srcPath);
      if (fs.existsSync(destPath)) {
        const dStat = fs.statSync(destPath);
        if (dStat.size === sStat.size && Math.abs(dStat.mtimeMs - sStat.mtimeMs) < 1000) {
          continue;
        }
      }
      fs.copyFileSync(srcPath, destPath);
      try {
        fs.utimesSync(destPath, sStat.atime, sStat.mtime);
      } catch {
        // ignore utimes errors on read-only FS
      }
    }
  }
  for (const entry of fs.readdirSync(dest, { withFileTypes: true })) {
    if (!keptNames.has(entry.name)) {
      fs.rmSync(path.join(dest, entry.name), { recursive: true, force: true });
    }
  }
}

function collectCourseIndexAssets(rootDir: string): string[] {
  const coursesDir = path.join(rootDir, "data", "courses");
  if (!fs.existsSync(coursesDir)) return [];
  return fs
    .readdirSync(coursesDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && fs.existsSync(path.join(coursesDir, d.name, "course_index.json")))
    .map((d) => `./data/courses/${d.name}/course_index.json`)
    .sort();
}

function collectBuiltAssets(distDir: string): string[] {
  const assetsDir = path.join(distDir, "assets");
  if (!fs.existsSync(assetsDir)) return [];
  return fs
    .readdirSync(assetsDir)
    .filter((f) => /\.(js|css)$/.test(f))
    .sort()
    .map((f) => `./assets/${f}`);
}

function scrubStaticAssetsPlugin(): Plugin {
  return {
    name: "scrub-static-assets",
    buildStart() {
      const assetsDir = path.join(ROOT, "dist", "assets");
      if (fs.existsSync(assetsDir)) {
        fs.rmSync(assetsDir, { recursive: true, force: true });
      }
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const rawUrl = (req.url || "").split("?")[0];
        if (!rawUrl || rawUrl === "/" || rawUrl.startsWith("/@") || rawUrl.startsWith("/src/")) {
          next();
          return;
        }
        const rel = decodeURIComponent(rawUrl.replace(/^\/+/, ""));
        const isStaticDir = STATIC_DIRS.some((d) => rel.startsWith(`${d}/`));
        const isStaticFile = STATIC_FILES.includes(rel) || rel === "sw.js";
        if (!isStaticDir && !isStaticFile) {
          next();
          return;
        }
        const abs = path.resolve(ROOT, rel);
        if (!abs.startsWith(ROOT) || !fs.existsSync(abs) || fs.statSync(abs).isDirectory()) {
          next();
          return;
        }
        const ext = path.extname(abs).toLowerCase();
        res.setHeader("Content-Type", MIME_MAP[ext] || "application/octet-stream");
        if (rel === "version.json") res.setHeader("Cache-Control", "no-store");
        fs.createReadStream(abs).pipe(res);
      });
    },
    closeBundle() {
      const distDir = path.join(ROOT, "dist");
      if (!fs.existsSync(distDir)) return;

      for (const dir of STATIC_DIRS) {
        const skipFn = dir === "fonts" ? (rel: string) => rel.toLowerCase().endsWith(".ttf") : undefined;
        syncDirIncremental(path.join(ROOT, dir), path.join(distDir, dir), skipFn);
      }
      for (const file of STATIC_FILES) {
        const src = path.join(ROOT, file);
        if (fs.existsSync(src)) fs.copyFileSync(src, path.join(distDir, file));
      }

      // Keep manifest, icons & preloaded fonts pointing at the copied root folders (no 404s, no duplicate downloads)
      const distIndexPath = path.join(distDir, "index.html");
      if (fs.existsSync(distIndexPath)) {
        let html = fs.readFileSync(distIndexPath, "utf8");
        const replacements: Array<[RegExp, string]> = [
          [/\.\/assets\/manifest-[^"]+\.json/g, "./manifest.json"],
          [/\.\/assets\/favicon-32-[^"]+\.png/g, "./icons/favicon-32.png"],
          [/\.\/assets\/apple-touch-icon-[^"]+\.png/g, "./icons/apple-touch-icon.png"],
          [/\.\/assets\/icon-512-[^"]+\.png/g, "./icons/icon-512.png"],
          [/\.\/assets\/IRANSansX-Regular-[^"]+\.(woff2|ttf)/g, "./fonts/IRANSansX-Regular.$1"],
          [/\.\/assets\/IRANSansX-Medium-[^"]+\.(woff2|ttf)/g, "./fonts/IRANSansX-Medium.$1"],
          [/\.\/assets\/IRANSansX-Bold-[^"]+\.(woff2|ttf)/g, "./fonts/IRANSansX-Bold.$1"]
        ];
        for (const [re, target] of replacements) html = html.replace(re, target);
        fs.writeFileSync(distIndexPath, html, "utf8");

        const assetsDir = path.join(distDir, "assets");
        if (fs.existsSync(assetsDir)) {
          for (const f of fs.readdirSync(assetsDir)) {
            if (/^(manifest|favicon-32|apple-touch-icon|icon-512|IRANSansX-).*\.(json|png|ttf|woff2)$/.test(f)) {
              fs.unlinkSync(path.join(assetsDir, f));
            }
          }
        }
      }

      // Minify built JS/CSS chunks file-to-file via esbuild to avoid Windows temp-file lock errors on large chunks
      const assetsDir = path.join(distDir, "assets");
      if (fs.existsSync(assetsDir)) {
        const assetFiles = fs
          .readdirSync(assetsDir)
          .filter((f) => /\.(js|css)$/.test(f))
          .map((f) => path.join(assetsDir, f));
        if (assetFiles.length > 0) {
          buildSync({
            entryPoints: assetFiles,
            outdir: assetsDir,
            allowOverwrite: true,
            minify: true,
            bundle: false,
            target: "es2020",
            logLevel: "silent"
          });
        }
      }

      // Bundle Workbox Service Worker (src/sw.workbox.js) into dist/sw.js with exact built assets & auto-discovered courses
      const workboxEntry = path.join(ROOT, "src", "sw.workbox.js");
      let ver = "v77";
      try {
        const vj = JSON.parse(fs.readFileSync(path.join(ROOT, "version.json"), "utf8"));
        if (vj && typeof vj.version === "string") ver = vj.version;
      } catch {
        // keep default
      }
      const builtAssets = collectBuiltAssets(distDir);
      const coreEntryAssets = builtAssets.filter((a) => /index-|vendor-react-/.test(a) || a.endsWith(".css"));
      const lazyAssets = builtAssets.filter((a) => !coreEntryAssets.includes(a));
      const courseIndexAssets = collectCourseIndexAssets(ROOT);
      if (fs.existsSync(workboxEntry)) {
        const res = buildSync({
          entryPoints: [workboxEntry],
          bundle: true,
          minify: true,
          format: "iife",
          target: "es2020",
          write: false,
          define: {
            "process.env.NODE_ENV": '"production"',
            __SW_CACHE_NAME__: JSON.stringify(`mcgee-study-${ver}`),
            __BUILT_CORE_ASSETS__: JSON.stringify(coreEntryAssets),
            __BUILT_LAZY_ASSETS__: JSON.stringify(lazyAssets),
            __COURSE_INDEX_ASSETS__: JSON.stringify(courseIndexAssets)
          }
        });
        fs.writeFileSync(path.join(distDir, "sw.js"), res.outputFiles[0].text, "utf8");
      }

      // Generate compact q/_ch_map.json per course + dist/ota-manifest.json + hashed dist/version.json
      ensureChMaps(distDir);
      generateOtaManifest(distDir, ROOT);
    }
  };
}

export default defineConfig({
  base: "./",
  publicDir: false,
  resolve: {
    alias: {
      flexsearch: path.resolve(ROOT, "node_modules/flexsearch/dist/flexsearch.light.module.min.js")
    }
  },
  plugins: [react(), scrubStaticAssetsPlugin()],
  build: {
    outDir: "dist",
    emptyOutDir: false,
    target: "esnext",
    minify: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/react") || id.includes("node_modules/react-dom")) {
            return "vendor-react";
          }
          if (id.includes("node_modules/minisearch") || id.includes("node_modules/flexsearch")) {
            return "vendor-search";
          }
          return undefined;
        }
      }
    }
  },
  server: {
    port: 5173,
    strictPort: false
  }
});
