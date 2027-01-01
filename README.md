<div align="center">
  <img src="icons/icon-192.png" alt="Scrub logo" width="96" height="96" />
  <h1>Scrub</h1>
  <p><strong>Offline-first Persian (RTL) clinical medical study assistant for web and Android.</strong></p>

  <p>
    <a href="https://saeed-honar.github.io/S.H-study/"><img src="https://img.shields.io/badge/Web_App-Live-1f4e79?style=flat-square" alt="Live Web App" /></a>
    <a href="https://github.com/Saeed-Honar/S.H-study/releases/latest"><img src="https://img.shields.io/badge/Android_APK-v1.0.0-2e7d32?style=flat-square" alt="Android APK v1.0.0" /></a>
    <img src="https://img.shields.io/badge/Web_Core-v85-475569?style=flat-square" alt="Web Core v85" />
    <img src="https://img.shields.io/badge/React-19-61dafb?style=flat-square" alt="React 19" />
    <img src="https://img.shields.io/badge/TypeScript-5.8-3178c6?style=flat-square" alt="TypeScript 5.8" />
    <img src="https://img.shields.io/badge/Capacitor-8-119eff?style=flat-square" alt="Capacitor 8" />
    <img src="https://img.shields.io/badge/License-Private_Content-64748b?style=flat-square" alt="Usage Notice" />
  </p>

  <p>
    <a href="https://saeed-honar.github.io/S.H-study/">Open Web App</a>
    &middot;
    <a href="https://scrub-study.saeedantigravity1.workers.dev">Backup Mirror</a>
    &middot;
    <a href="https://github.com/Saeed-Honar/S.H-study/releases/latest">Download Android APK</a>
    &middot;
    <a href="#content-library">Content Library</a>
    &middot;
    <a href="#development">Development</a>
  </p>
</div>

---

## Overview

**Scrub** (`ir.scrub.study`) is a fast, distraction-free study platform built for medical students and residents studying in Persian (`fa`, RTL). It combines structured micro-lessons, evidence-based physical diagnosis references, a large MCQ bank with 4-card explanations, saved review banks, local-first study tracking, and optional cloud synchronization via Supabase.

Originally prototyped around McGee's *Evidence-Based Physical Diagnosis*, Scrub now covers **13 clinical specialties**, **2 foundational physical-examination textbooks**, **3,074 micro-lessons**, and **14,572 practice questions** in a single offline-capable Progressive Web App and native Android APK.

## Key Features

- **Study Modes (`Deep`, `Flash`, `Quiz`, `Bank`, `M.D`)**
  - **Deep & Flash**: Focused micro-lesson reader with structured clinical tables, double-tap table row highlighting, study notes, slide visuals, and progress tracking.
  - **Quiz Engine**: Specialty and chapter-based practice quizzes with timed exams, smart filtering, virtualized question lists, and detailed 4-card answer explanations.
  - **M.D Reference Library**: Integrated Persian editions of *McGee's Evidence-Based Physical Diagnosis* and *Bates' Guide to Physical Examination and History Taking*.
  - **Bank (Saved Vault)**: Centralized bookmarks, highlighted table rows (rendered with their original headers), and personal notes across all courses and books.
- **Offline-First Architecture**
  - Workbox-powered Service Worker caching and downloadable `.scrubpack` / `.scrubpack.gz` bundles (**11 packs, 77.2 MB** covering 541 data files and 1,650 clinical images).
  - Standalone universal Android APK (`arm64-v8a`, `armeabi-v7a`, `x86`, `x86_64`) that launches and works fully offline without an internet connection.
- **Local Mode & Cloud Sync**
  - Start immediately with **Local Mode** (data stored on-device) and optionally sign in later via Supabase Auth to merge local progress into a cloud account protected by Row-Level Security (RLS).
  - Export/import JSON backups (with native Android share sheet support).
- **Self-Hosted Delta OTA Updates (Android)**
  - Custom native overlay engine (`ScrubOtaStore`, `ScrubOtaWebViewClient`, `ScrubOtaPlugin`) fetches only changed files verified via SHA-256 instead of re-downloading the full APK.
  - Automatic mirror failover (configurable custom mirror, GitHub Pages, Cloudflare Workers).
  - **Major-only popup policy**: small updates (≤ 2 MB) download silently in the background; larger minor/content updates wait for manual confirmation in Settings; update popups appear only on major APK version bumps (e.g. `1.x.y` to `2.0.0`).
  - Atomic code swap with a 2-attempt boot crash-guard rollback.
- **Hybrid Search & RTL Craft**
  - Instant offline search powered by FlexSearch and MiniSearch across lessons, references, and questions.
  - Self-hosted `IRANSansX` and `Lato` webfonts, light/dark themes, responsive phone/tablet/desktop layouts, study timer with active/pause state indicators, and full keyboard accessibility.

## Access & Downloads

| Channel | URL | Notes |
| --- | --- | --- |
| Primary Web App | [saeed-honar.github.io/S.H-study](https://saeed-honar.github.io/S.H-study/) | Auto-deployed from `main` via GitHub Pages |
| Backup Mirror | [scrub-study.saeedantigravity1.workers.dev](https://scrub-study.saeedantigravity1.workers.dev) | Cloudflare Workers backup deployment |
| Android APK | [Latest Release](https://github.com/Saeed-Honar/S.H-study/releases/latest) | Signed universal `Scrub-vX.Y.Z.apk` (SemVer) |

> **Versioning**: The web core uses sequential build tags (`v85`), while the Android APK uses Semantic Versioning (`v1.0.0`). Installing newer signed APKs upgrades in place without losing local data.

## Content Library

### Clinical Courses (13 Specialties)

| Specialty | Chapters | Micro-Lessons | MCQ Questions |
| --- | :---: | :---: | :---: |
| Cardiology | 34 | 211 | 1,685 |
| Clinical Psychiatry | 25 | 144 | 1,308 |
| Dermatology | 25 | 129 | 790 |
| Endocrinology | 15 | 97 | 944 |
| Gastroenterology | 16 | 116 | 922 |
| Hematology & Oncology | 18 | 86 | 909 |
| Nephrology | 12 | 79 | 889 |
| Obstetrics & Gynecology | 5 | 43 | 160 |
| Orthopedics | 9 | 87 | 351 |
| Pediatrics | 26 | 220 | 3,723 |
| Pharmacology | 31 | 190 | 1,199 |
| Pulmonology | 15 | 97 | 859 |
| Rheumatology | 14 | 115 | 833 |
| **Total** | **245** | **1,614** | **14,572** |

### Reference Books (`M.D` Module)

| Book | Parts | Chapters | Micro-Lessons |
| --- | :---: | :---: | :---: |
| *McGee's Evidence-Based Physical Diagnosis* (Persian) | 15 | 71 | 1,254 |
| *Bates' Guide to Physical Examination and History Taking* | 3 | 27 | 206 |
| **Total** | **18** | **98** | **1,460** |

## Tech Stack

- **Frontend**: React 19, TypeScript 5.8, Vite 6, Zustand 5, TanStack Virtual 3
- **Search**: FlexSearch, MiniSearch
- **Offline / PWA**: Workbox 7 (`src/sw.workbox.js`), custom `.scrubpack` bundle pipeline
- **Backend / Sync**: Supabase Auth + Postgres with RLS (`supabase_schema.sql`)
- **Mobile**: Capacitor 8 Android (`@capacitor/app`, `filesystem`, `share`, `status-bar`, `androidx.webkit`)
- **Testing & Quality**: Vitest + React Testing Library, TypeScript strict check, custom bundle/version gate (`scripts/check-quality.mjs`)
- **CI/CD**: GitHub Actions (Pages deploy, PR checks, signed universal APK build & GitHub Release publishing)

## Project Structure

```text
.
├── android/                  # Capacitor 8 Android project & native Java OTA engine
│   ├── apk-version.json      # Source of truth for APK SemVer & minApkVersion
│   └── app/src/main/java/ir/scrub/study/
│       ├── MainActivity.java
│       ├── ScrubOtaPlugin.java
│       ├── ScrubOtaStore.java
│       └── ScrubOtaWebViewClient.java
├── data/                     # Books, clinical courses, chapter JSONs & search indexes
├── icons/                    # App icons, PWA icons, and specialty artwork
├── offline-bundles/          # Pre-built .scrubpack / .scrubpack.gz offline archives
├── scripts/                  # Index builders, offline packager, APK prep, OTA manifest & quality gate
├── src/
│   ├── components/           # Shared UI, modals, icons, markdown renderer, charts
│   ├── core/                 # Store, sync, updater, router, quiz logic, search, native bridges
│   ├── hooks/                # Accessibility and UI hooks
│   ├── styles/               # Design tokens and modular CSS
│   ├── types/                # TypeScript definitions
│   ├── views/                # Hub, Learning, Library, Reader, Quiz, Vault, Profile, Settings, Login
│   └── sw.workbox.js         # Workbox service worker template
├── tests-ts/                 # Vitest unit and React component test suites
└── .github/workflows/        # ci.yml, deploy-pages.yml, build-apk.yml
```

## Development

### Prerequisites

- Node.js 22+
- npm
- Java 21 & Android SDK (only required for local Android builds)

### Commands

```bash
# Install dependencies
npm ci

# Start local dev server
npm run dev

# Full verification suite (typecheck, tests, build, quality gate)
npm run verify

# Rebuild search indexes, offline manifest, and .scrubpack bundles
npm run sync-assets

# Prepare lean offline assets and sync Capacitor Android project
npm run android:sync
```

### Individual Verification Checks

```bash
npm run typecheck      # tsc --noEmit
npm test               # vitest run
npm run build          # Vite production build + OTA manifest generation
npm run check:quality  # Version parity, OTA manifest & bundle budget checks
```

## Android APK Releases & Delta OTA

Releases are built automatically via `.github/workflows/build-apk.yml`:

1. **Manual dispatch**: Run *Build Android APK* in GitHub Actions with `apk_version` (e.g., `1.0.1`, `1.1.0`, `2.0.0`), `signing=release`, and `publish_release=true`.
2. **Tag push**: Push a SemVer tag matching `vX.Y.Z` (e.g., `git tag v1.0.1 && git push origin v1.0.1`).

Required repository secrets for permanent release signing:

- `ANDROID_KEYSTORE_BASE64`
- `ANDROID_KEYSTORE_PASSWORD`
- `ANDROID_KEY_ALIAS`
- `ANDROID_KEY_PASSWORD`

> Keep your `.jks` keystore and passwords backed up outside the repository. Never commit `*.jks`, `*.keystore`, `*.apk`, or `dist-apk/`.

### How Delta OTA Works

1. Every production build generates `dist/ota-manifest.json` containing SHA-256 hashes, byte sizes, and file categories (`c` for app code, `d` for content/data).
2. During APK packaging, `scripts/prepare-apk-assets.mjs` embeds that snapshot as `ota-base.json` inside the APK.
3. On startup, the app checks `version.json` across trusted mirrors. If only a subset of files changed, it downloads only the delta, verifies each file's SHA-256 hash, commits content safely, and atomically swaps code overlays with automatic rollback if a boot fails twice.

## Security & Data Notes

- `supabase-config.js` contains only the public Supabase project URL and publishable anonymous key; all user records are isolated by Postgres Row-Level Security (RLS).
- Native OTA downloads enforce HTTPS on trusted hosts, block redirects, enforce per-file (25 MB) and total (80 MB) size limits, verify canonical paths, and validate SHA-256 checksums before writing.
- The native WebView disables mixed content and remote WebView debugging in release builds.

## Repository Slug Note

The repository URL slug remains `Saeed-Honar/S.H-study` to preserve the existing GitHub Pages address (`https://saeed-honar.github.io/S.H-study/`), Supabase Auth redirect configuration, backup links, and embedded OTA update endpoints in published APKs.

## Disclaimer

Educational content and practice questions are provided for personal medical study and board preparation only. They do not constitute medical advice or replace clinical judgment and official textbooks.
