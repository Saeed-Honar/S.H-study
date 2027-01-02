import { Suspense, lazy, useEffect, useRef, useState } from "react";
import { AVAILABLE_COURSES, PRACTICE_RESOURCES, SECTION_ART } from "../core/constants";
import {
  ensureAllBookIndexes,
  ensureAllCourseIndexes,
  getContinueTarget,
  openBookMicroById,
  openCourseUnit,
  openMicroById
} from "../core/loader";
import { isNativeApp } from "../core/native";
import { hooks, state, syncMeta } from "../core/store";
import { getSyncStatusSummary, retrySyncNow } from "../core/sync";
import { cleanTitle } from "../core/utils";
import { Icon } from "../components/Icon";

const SearchResultsPanel = lazy(() =>
  import("../components/modals/SearchModal").then((m) => ({ default: m.SearchResultsPanel }))
);

const TILES = [
  { key: "comprehensive", title: "Deep", art: SECTION_ART.comprehensive },
  { key: "micro", title: "Flash", art: SECTION_ART.micro },
  { key: "quiz", title: "Quiz", art: SECTION_ART.quiz },
  { key: "practice", title: "M.D", art: SECTION_ART.practice },
  { key: "saved", title: "Bank", art: SECTION_ART.highlights }
] as const;

export function HubView() {
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const searchShellRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!searchOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSearchOpen(false);
        setQuery("");
      }
    };
    const onPointerDown = (e: MouseEvent) => {
      if (searchShellRef.current && !searchShellRef.current.contains(e.target as Node)) {
        setSearchOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onPointerDown);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("mousedown", onPointerDown);
    };
  }, [searchOpen]);

  const hasHistory = Boolean(state.profile?.lastPosition);
  const syncLabel = getSyncStatusSummary();
  const topBannerVisible =
    syncMeta.needsReauth ||
    (!isNativeApp() && (syncMeta.isOffline || syncMeta.state === "error"));

  const resumeInfo = (() => {
    const lp = state.profile?.lastPosition;
    if (!lp) return null;
    if (lp.sourceType === "course" && lp.courseId) {
      const c = AVAILABLE_COURSES.find((x) => x.id === lp.courseId);
      const ch = state.courseIndexCache.get(lp.courseId)?.chapters?.find((x) => x.unit_id === lp.unitId);
      const modeTag = lp.lessonMode === "micro" ? "Flash" : "Deep";
      const courseName = c?.titleFa || "";
      const chapterName = ch ? cleanTitle(ch.title_fa || ch.title) : "";
      const fullTitle = [courseName, chapterName].filter(Boolean).join("، ") || modeTag;
      return {
        modeTag,
        courseName,
        chapterName,
        isCourse: true,
        isMicro: lp.lessonMode === "micro",
        fullTitle
      };
    }
    const b = PRACTICE_RESOURCES.find((x) => x.id === (lp.bookId || "mcgee"));
    const title = b?.titleFa || "McGee";
    return {
      modeTag: "M.D",
      courseName: title,
      chapterName: "",
      isCourse: false,
      isMicro: false,
      fullTitle: title
    };
  })();

  const openSection = (key: (typeof TILES)[number]["key"]) => {
    if (key === "comprehensive" || key === "micro") {
      state.selectedCourseId = null;
      state.expandedUnitId = null;
      state.view = key;
      hooks.render(true, true);
      void ensureAllCourseIndexes();
    } else if (key === "quiz") {
      state.selectedQuizCourseId = null;
      state.quizMode = null;
      state.quizExamGroup = null;
      state.quizChapterId = null;
      state.quizLessonId = null;
      state.quizPaletteOpen = false;
      state.quizShowMeta = false;
      state.view = "quiz";
      hooks.render(true, true);
      void ensureAllCourseIndexes();
    } else if (key === "practice") {
      state.view = "practice";
      hooks.render(true, true);
      void ensureAllBookIndexes();
    } else if (key === "saved") {
      state.savedCategory = null;
      state.view = "saved";
      hooks.render(true, true);
    }
  };

  const handleResume = () => {
    const tgt = getContinueTarget();
    if (tgt.isCourse && tgt.courseId && tgt.unitId) {
      void openCourseUnit(
        tgt.courseId,
        tgt.unitId,
        tgt.lessonMode || "comprehensive",
        tgt.microIndex || 0,
        tgt.slideIdx || 0,
        true
      );
    } else if (tgt.bookId && tgt.bookId !== "mcgee" && tgt.microId) {
      void openBookMicroById(tgt.bookId, tgt.microId, tgt.slideIdx || 0);
    } else if (tgt.microId) {
      void openMicroById(tgt.microId, tgt.slideIdx || 0);
    }
  };

  const toggleSearch = () => {
    const next = !searchOpen;
    setSearchOpen(next);
    if (next) window.setTimeout(() => inputRef.current?.focus(), 60);
    else setQuery("");
  };

  return (
    <>
      <div className={`landing-top-row ${searchOpen ? "is-searching" : ""} has-resume`} id="landingTopRow">
        <h1 className="landing-title" dir="ltr">
          Scrub
        </h1>
        <div className="landing-top-actions">
          {hasHistory && resumeInfo ? (
            <button
              type="button"
              className="btn-resume-compact"
              title={`بازگشت به: ${resumeInfo.fullTitle}`}
              onClick={handleResume}
            >
              <span className="resume-ico-chip" aria-hidden="true">
                <Icon name={resumeInfo.isMicro ? "micro" : resumeInfo.isCourse ? "comprehensive" : "practice"} className="ico-slot-xs" />
              </span>
              <span className="resume-text-col">
                <span className="resume-eyebrow">
                  <span>ادامه مطالعه قبلی</span>
                  <span className="resume-mode-tag" dir="ltr">
                    {resumeInfo.modeTag}
                  </span>
                </span>
                <span className="resume-target-line">
                  <span className="resume-course">{resumeInfo.courseName}</span>
                  {resumeInfo.chapterName && (
                    <>
                      <span className="resume-sep" aria-hidden="true" />
                      <span className="resume-chapter">{resumeInfo.chapterName}</span>
                    </>
                  )}
                </span>
              </span>
              <span className="resume-chevron" aria-hidden="true">
                <Icon name="chevronLeft" className="ico-slot-xs" />
              </span>
            </button>
          ) : (
            <button
              type="button"
              className="btn-resume-compact is-quick-start"
              title="شروع سریع از فصل اول"
              onClick={() => void openCourseUnit("psychiatry", "ch_001", "comprehensive", 0, 0, true)}
            >
              <span className="resume-ico-chip" aria-hidden="true">
                <Icon name="compass" className="ico-slot-xs" />
              </span>
              <span className="resume-text-col">
                <span className="resume-eyebrow">
                  <span>شروع سریع</span>
                </span>
                <span className="resume-target-line">
                  <span className="resume-course">روانپزشکی</span>
                  <span className="resume-sep" aria-hidden="true" />
                  <span className="resume-chapter">فصل اول</span>
                </span>
              </span>
              <span className="resume-chevron" aria-hidden="true">
                <Icon name="chevronLeft" className="ico-slot-xs" />
              </span>
            </button>
          )}
          <div ref={searchShellRef} className={`hub-search-shell ${searchOpen ? "is-expanded" : ""}`}>
            <div className="hub-search-bar">
              <button
                type="button"
                className="hub-search-char"
                aria-label="جستجو"
                aria-expanded={searchOpen}
                onClick={toggleSearch}
              >
                <img src={SECTION_ART.searchLens} alt="" width="30" height="30" />
              </button>
              <label className="sr-only" htmlFor="hubSearchInput">
                جستجو
              </label>
              <input
                ref={inputRef}
                type="search"
                id="hubSearchInput"
                className="hub-search-input"
                placeholder="جستجو"
                dir="auto"
                autoComplete="off"
                enterKeyHint="search"
                maxLength={80}
                tabIndex={searchOpen ? 0 : -1}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {query && (
                <button
                  type="button"
                  className="hub-search-clear-btn"
                  aria-label="پاک کردن جستجو"
                  title="پاک کردن"
                  onClick={() => {
                    setQuery("");
                    inputRef.current?.focus();
                  }}
                >
                  <Icon name="close" className="ico-slot-xs" />
                </button>
              )}
              <button
                type="button"
                className="hub-search-close"
                aria-label="بستن جستجو"
                tabIndex={searchOpen ? 0 : -1}
                onClick={toggleSearch}
              >
                <Icon name="close" className="ico-slot-xs" />
              </button>
            </div>
            {searchOpen && (
              <div className="hub-search-panel">
                <Suspense
                  fallback={
                    <div className="srch-empty-guide scrub-skeleton-search" role="status" aria-label="در حال آماده‌سازی جستجو">
                      <div className="scrub-skeleton sk-line w-70" />
                      <div className="scrub-skeleton sk-line w-90" />
                      <div className="scrub-skeleton sk-line w-60" />
                    </div>
                  }
                >
                  <SearchResultsPanel
                    query={query}
                    onSelectSuggestion={(t) => setQuery(t)}
                    onNavigate={() => setSearchOpen(false)}
                  />
                </Suspense>
              </div>
            )}
          </div>
        </div>
      </div>

      <section className="hub-square-grid" aria-label="بخش‌های اصلی">
        {TILES.map((t, idx) => {
          const prefetchTile = () => {
            if (t.key === "comprehensive" || t.key === "micro") void import("./LibraryView");
            else if (t.key === "quiz") void import("./QuizView");
            else if (t.key === "saved") void import("./VaultView");
            else if (t.key === "practice") void import("./RoadmapView");
          };
          return (
            <button
              key={t.key}
              type="button"
              className={`hub-sq-tile ${t.key === "saved" ? "is-bank-wide" : ""}`}
              onMouseEnter={prefetchTile}
              onFocus={prefetchTile}
              onTouchStart={prefetchTile}
              onClick={() => void openSection(t.key)}
            >
              <span className="hub-sq-art">
                <img
                  src={t.art}
                  alt=""
                  width="112"
                  height="112"
                  decoding="async"
                  fetchPriority={idx < 2 ? "high" : "auto"}
                />
              </span>
              <span className="hub-sq-title" dir="ltr">
                {t.title}
              </span>
            </button>
          );
        })}
      </section>

      {!topBannerVisible && (
        <div className="hub-foot-meta">
          <button
            type="button"
            className="hub-sync-link"
            title="همگام‌سازی دستی با سرور"
            onClick={() => void retrySyncNow(false)}
          >
            <span
              className={`sync-dot-inline ${syncMeta.isOffline ? "offline" : syncMeta.state}`}
              aria-hidden="true"
            />
            <span>{syncLabel}</span>
          </button>
        </div>
      )}
    </>
  );
}
