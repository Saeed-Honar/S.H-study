import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const ROOT = process.cwd();
const errors = [];

function fail(msg) {
  errors.push(msg);
}

// 1) Version consistency: version.json == src/core/constants.ts APP_VERSION == package.json major == android/apk-version.json
const versionJson = JSON.parse(fs.readFileSync(path.join(ROOT, "version.json"), "utf8"));
const apkVersionPath = path.join(ROOT, "android", "apk-version.json");
const apkVersionJson = fs.existsSync(apkVersionPath)
  ? JSON.parse(fs.readFileSync(apkVersionPath, "utf8"))
  : null;
const pkgJson = JSON.parse(fs.readFileSync(path.join(ROOT, "package.json"), "utf8"));
const constantsSrc = fs.readFileSync(path.join(ROOT, "src", "core", "constants.ts"), "utf8");
const appVerMatch = constantsSrc.match(/APP_VERSION\s*=\s*"([^"]+)"/);
const appApkMatch = constantsSrc.match(/APP_APK_VERSION\s*=\s*"([^"]+)"/);
const appVer = appVerMatch ? appVerMatch[1] : "";
const appApkVer = appApkMatch ? appApkMatch[1] : "";
const vJson = String(versionJson.version || "");
const expectedPkgPrefix = vJson.replace(/^v/, "") + ".";

if (!vJson) fail("version.json is missing version field");
if (appVer !== vJson) fail(`Version mismatch: constants.ts APP_VERSION (${appVer}) != version.json (${vJson})`);
if (!String(pkgJson.version || "").startsWith(expectedPkgPrefix)) {
  fail(`Version mismatch: package.json (${pkgJson.version}) does not match version.json (${vJson})`);
}
if (apkVersionJson) {
  if (appApkVer !== String(apkVersionJson.version || "")) {
    fail(`APK version mismatch: constants.ts APP_APK_VERSION (${appApkVer}) != android/apk-version.json (${apkVersionJson.version})`);
  }
  if (String(versionJson.apkVersion || "") !== String(apkVersionJson.version || "")) {
    fail(`APK version mismatch: version.json apkVersion (${versionJson.apkVersion}) != android/apk-version.json (${apkVersionJson.version})`);
  }
}

// 2) Single canonical brand icon & cache-busting consistency across web, header, PWA, and SW
const expectedVerNum = vJson.replace(/^v/, "");
const forbiddenLegacyIcons = [
  "icons/logo-96.png",
  "icons/logo-05.webp",
  "icons/logo-05.svg",
  "icons/logo-05-transparent.webp"
];
for (const rel of forbiddenLegacyIcons) {
  if (fs.existsSync(path.join(ROOT, rel))) {
    fail(`Duplicate legacy brand icon found: ${rel} (use canonical icons/icon-192.png instead)`);
  }
}
const utilsSrc = fs.readFileSync(path.join(ROOT, "src", "core", "utils.ts"), "utf8");
const activeLogoExpected = `icons/icon-192.png?v=${expectedVerNum}`;
if (!utilsSrc.includes(`"${activeLogoExpected}"`)) {
  fail(`getActiveLogoSrc() in src/core/utils.ts must return "${activeLogoExpected}"`);
}
const swSrc = fs.readFileSync(path.join(ROOT, "src", "sw.workbox.js"), "utf8");
if (/logo-96|logo-05/.test(swSrc)) {
  fail("src/sw.workbox.js still references deprecated logo-96 or logo-05");
}
if (!swSrc.includes(`./icons/icon-192.png?v=${expectedVerNum}`) || !swSrc.includes(`./manifest.json?v=${expectedVerNum}`)) {
  fail(`src/sw.workbox.js brand icon / manifest cache-busting query must use ?v=${expectedVerNum}`);
}
const indexHtml = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
for (const ref of [`manifest.json?v=${expectedVerNum}`, `icons/favicon-32.png?v=${expectedVerNum}`, `icons/apple-touch-icon.png?v=${expectedVerNum}`]) {
  if (!indexHtml.includes(ref)) fail(`index.html is missing synced brand reference: ${ref}`);
}
const manifestRaw = fs.readFileSync(path.join(ROOT, "manifest.json"), "utf8");
const manifestStale = manifestRaw.match(/\?v=(\d+)/g)?.filter((q) => q !== `?v=${expectedVerNum}`) || [];
if (manifestStale.length > 0) {
  fail(`manifest.json has stale icon query strings: ${[...new Set(manifestStale)].join(", ")} (expected ?v=${expectedVerNum})`);
}

// 3) Mobile portrait slide-mode scroll-chain regression lock (iOS/Safari + Android)
const qrCss = fs.readFileSync(path.join(ROOT, "src", "styles", "quiz-reader.css"), "utf8");
const v90Css = fs.readFileSync(path.join(ROOT, "src", "styles", "ui-v90.css"), "utf8");
const requiredLockedSelectors = [
  "body.reader-mobile-locked #root",
  "body.reader-mobile-locked .container.reader-container",
  "body.reader-mobile-locked .container.reader-container > div",
  "body.reader-mobile-locked .reader-layout",
  "body.reader-mobile-locked .lesson-card",
  "body.reader-mobile-locked .lesson-body-scroll"
];
for (const sel of requiredLockedSelectors) {
  if (!qrCss.includes(sel)) {
    fail(`Missing mobile slide-mode scroll-chain rule in src/styles/quiz-reader.css: ${sel}`);
  }
}
if (!/body\.reader-mobile-locked\s+\.lesson-body-scroll\s*\{[^}]*overflow-y:\s*auto/s.test(qrCss)) {
  fail("body.reader-mobile-locked .lesson-body-scroll must keep overflow-y: auto");
}
if (!/body\.reader-mobile-locked\s+\.container\.reader-container\s*>\s*div\s*\{[^}]*min-height:\s*0/s.test(qrCss)) {
  fail("body.reader-mobile-locked .container.reader-container > div must keep min-height: 0 so flex height chain never breaks");
}
if (!/@media\s*\(max-width:\s*640px\)\s*\{\s*body\.reader-mobile-locked/s.test(v90Css)) {
  fail("ui-v90.css must scope body.reader-mobile-locked inside @media (max-width: 640px)");
}

// 4) Built dist/ bundle & asset hygiene budgets
const distDir = path.join(ROOT, "dist");
const assetsDir = path.join(distDir, "assets");
if (!fs.existsSync(assetsDir)) {
  fail("dist/assets missing — run npm run build first");
} else {
  const files = fs.readdirSync(assetsDir);
  if (files.some((f) => f.includes("vite-browser-external"))) {
    fail("Forbidden chunk __vite-browser-external found in dist/assets");
  }
  if (files.some((f) => f.includes("vendor-motion"))) {
    fail("Forbidden chunk vendor-motion found in dist/assets");
  }

  const gzipSize = (p) => zlib.gzipSync(fs.readFileSync(p)).length;
  let initialJsGzip = 0;
  let totalCssGzip = 0;
  for (const f of files) {
    const full = path.join(assetsDir, f);
    if (/^(index-|vendor-react-).*\.js$/.test(f)) initialJsGzip += gzipSize(full);
    if (f.endsWith(".css")) totalCssGzip += gzipSize(full);
  }
  const MAX_INITIAL_JS_GZIP = 220 * 1024; // current ~181 KB gzip
  const MAX_CSS_GZIP = 48 * 1024; // current ~33 KB gzip
  if (initialJsGzip > MAX_INITIAL_JS_GZIP) {
    fail(`Initial JS gzip budget exceeded: ${(initialJsGzip / 1024).toFixed(1)} KB > ${MAX_INITIAL_JS_GZIP / 1024} KB`);
  }
  if (totalCssGzip > MAX_CSS_GZIP) {
    fail(`Total CSS gzip budget exceeded: ${(totalCssGzip / 1024).toFixed(1)} KB > ${MAX_CSS_GZIP / 1024} KB`);
  }

  const fontsDir = path.join(distDir, "fonts");
  if (fs.existsSync(fontsDir)) {
    const ttfFiles = fs.readdirSync(fontsDir).filter((f) => f.toLowerCase().endsWith(".ttf"));
    if (ttfFiles.length > 0) fail(`Duplicate .ttf fonts copied to dist/fonts: ${ttfFiles.join(", ")}`);
  }

  if (!fs.existsSync(path.join(distDir, "404.html"))) fail("dist/404.html SPA fallback is missing");
  if (!fs.existsSync(path.join(distDir, "sw.js"))) fail("dist/sw.js is missing");
  if (!fs.existsSync(path.join(distDir, "ota-manifest.json"))) fail("dist/ota-manifest.json is missing");
  const distVerPath = path.join(distDir, "version.json");
  if (fs.existsSync(distVerPath)) {
    const dv = JSON.parse(fs.readFileSync(distVerPath, "utf8"));
    if (!dv.otaHash || !dv.apkVersion) fail("dist/version.json is missing otaHash or apkVersion");
  }
  console.log(
    `[check-quality] version=${vJson} pkg=${pkgJson.version} | initialJS=${(initialJsGzip / 1024).toFixed(1)}KB gz | css=${(totalCssGzip / 1024).toFixed(1)}KB gz`
  );
}

if (errors.length > 0) {
  console.error("[check-quality] FAILED:\n" + errors.map((e) => `  - ${e}`).join("\n"));
  process.exit(1);
}
console.log("[check-quality] OK");
