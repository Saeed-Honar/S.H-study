# Scrub React + TypeScript Full Frontend Rebuild — Design Spec

Date: 2026-12-29
Branch: `feat/react-ts` (from `main` at `v69` / `dd8a038`)
Target Version: `v70` (`mcgee-study-v70`)

## 1. Intent & Goals
Rebuild the entire Scrub PWA frontend (`McGee-WebApp`) from zero-build vanilla JS/DOM-string templates into a strict **TypeScript + React 19 + Vite** codebase with `ui-ux-pro-max` UX/accessibility discipline, while preserving 100% functional parity, RTL Persian typography, offline `.scrubpack` support, Supabase cloud sync, and compatibility with all `data/`, `images/`, `fonts/`, `offline-bundles/`, and `EliteMD-Content-Factory`.

## 2. Non-Goals & Anti-Goals
- Do **not** modify any course content JSON, images, fonts, `offline-bundles/`, or `EliteMD-Content-Factory/`.
- Do **not** rename or break `elitemd_*` / `mcgee_profile_*` / `sh_active_user` / `sh_book_size` storage keys or the `mcgee_study_db` IndexedDB schema or `scrub-offline-pack-v1` Cache Storage name.
- Do **not** replace Scrub's warm clinical paper + Prussian blue OKLCH palette with generic purple/SaaS gradients.
- Do **not** duplicate ~185 MB of static assets into a `public/` folder in git.
- Do **not** commit or push to `main` (or push at all) without explicit user approval.

## 3. Approaches Considered
1. **Vite + React 19 + TypeScript full rebuild on `feat/react-ts` (Selected):** Clean `src/` architecture with typed core modules, `React.lazy` code-split views, semantic OKLCH design tokens refined via `ui-ux-pro-max`, `dist/` built cleanly by Vite (gitignored), `main` untouched at `v69`. Best foundation for upcoming `Pharmacy`, bilingual `M.D`, and `Cards` features.
2. **Incremental island migration:** Rejected because maintaining two rendering shells, duplicated CSS, and cross-shell state bridges adds unnecessary complexity without delivering a clean full rebuild.
3. **React UI shell over untyped `js/` modules:** Rejected because core modules (`loader`, `sync`, `offline`, `quiz`, `search`) are where strict TypeScript types prevent the most regressions.

## 4. Architecture Calls
- **Styling:** Preserve Scrub's warm-clinical OKLCH tokens (`#1f4d72` Prussian blue accent, warm graphite dark theme, `IRANSansX` + `Lato`, full RTL `dir="rtl"`), organized into `src/styles/tokens.css`, `src/styles/app.css` (migrated full layout/component stylesheet), and `src/styles/polish.css` (`ui-ux-pro-max` minimalism, WCAG 4.5:1 contrast, `44px+` touch targets, `8px+` touch spacing, visible focus rings, `prefers-reduced-motion`). No Tailwind reset collision over calibrated Persian clinical typography.
- **Static assets (`vite.config.ts`):** `publicDir: false`. Dev server serves `data/`, `images/`, `fonts/`, `icons/`, `offline-bundles/`, `offline-manifest.json`, `version.json`, `manifest.json`, `supabase-config.js` directly from repo root. Production build copies them into `dist/` via a custom Vite plugin and generates `dist/sw.js` with hashed JS/CSS assets injected into `APP_SHELL`.
- **State management:** Lightweight typed reactive store (`src/core/store.ts`) built on `useSyncExternalStore` — zero external state library bloat, full synchronous compatibility with async loaders, Supabase sync, and study ticker.
- **Routing:** Existing hash-URL contract preserved verbatim (`#login`, `#hub`, `#learning`, `#practice`, `#comprehensive[/:courseId]`, `#micro[/:courseId]`, `#quiz[/:courseId[/:mode[/:groupOrChapter[/:idx]]]]`, `#roadmap[/:bookId]`, `#reader/:chId/:mIdx/:sIdx`, `#book/:bookId/:chId/:mIdx/:sIdx`, `#course/:courseId/:mode/:unitId/:mIdx/:sIdx`, `#saved`, `#profile`, `#settings`).
- **4-Card Quiz Explanations:** Strictly preserved — Card 1 green `explanation_core`, up to 3 neutral cards for wrong options (الف–د), optional `summary_table`, `reference_mismatch` warning banner, `مرور Flash`/`مرور Deep` smart jump, end-of-chapter `فصل بعدی`/`فهرست`, exam period filter (`پیش‌کارورزی` top, `دستیاری` bottom, `بورد` inside دستیاری, pre-1393 in `سایر`).
- **Code splitting:** `LoginView`, `HubView`, `LearningHubView`, `PracticeHubView` load eagerly for fast cold start; `LibraryView`, `QuizView`, `ReaderView`, `RoadmapView`, `VaultView`, `ProfileView`, `SettingsView`, `SearchModal`, `QChartModal`, `OfflineModal` load lazily via `React.lazy` + `Suspense` with retry error boundaries and idle warm-up.
- **Service Worker:** `dist/sw.js` generated at build time keeping `CACHE_NAME = "mcgee-study-v70"`, `STATIC_CACHE_NAME = "mcgee-static-v1"`, `OFFLINE_CACHE_NAME = "scrub-offline-pack-v1"`, `version.json` `no-store`, `.scrubpack` bypass, and cache-first derived indexes.
- **Testing & CI:** Strict `tsc --noEmit`, `vitest` (all 35 existing logic/regression tests ported + React component smoke/integration tests), and `vite build`. `.github/workflows/ci.yml` updated to run all checks and build `dist/`; optional GitHub Pages deploy workflow added for `feat/react-ts` cutover.

## 5. Verification Gates
1. `npm run typecheck` — `0` TypeScript errors.
2. `npm test` — all ported logic tests + React UI tests pass (`0` failures).
3. `npm run build` — clean `dist/` output with `dist/sw.js` and copied static runtime assets.
4. `python -X utf8 ../EliteMD-Content-Factory/tools/audit_live_site.py --live` — untouched content still passes with `0 hard errors`.
5. Local preview server smoke test of built `dist/` (checking JS boot, zero console errors, RTL layout, views, and quiz 4-card render).
