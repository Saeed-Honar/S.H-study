import { Suspense, lazy, useRef, useState } from "react";
import { SECTION_ART } from "../core/constants";
import {
  ensureAllBookIndexes,
  ensureAllCourseIndexes,
  getContinueTarget,
  openBookMicroById,
  openCourseUnit,
  openMicroById
} from "../core/loader";
import { hooks, state, syncMeta } from "../core/store";
import { getSyncStatusSummary, pullAndMerge } from "../core/sync";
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

  const hasHistory = Boolean(state.profile?.lastPosition);
  const syncLabel = getSyncStatusSummary();

  const openSection = async (key: (typeof TILES)[number]["key"]) => {
    if (key === "comprehensive" || key === "micro") {
      await ensureAllCourseIndexes();
      state.selectedCourseId = null;
      state.expandedUnitId = null;
      state.view = key;
      hooks.render(true, true);
    } else if (key === "quiz") {
      await ensureAllCourseIndexes();
      state.selectedQuizCourseId = null;
      state.quizMode = null;
      state.quizExamGroup = null;
      state.quizChapterId = null;
      state.quizLessonId = null;
      state.quizPaletteOpen = false;
      state.quizShowMeta = false;
      state.view = "quiz";
      hooks.render(true, true);
    } else if (key === "practice") {
      await ensureAllBookIndexes();
      state.view = "practice";
      hooks.render(true, true);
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
      <div className="landing-top-row" id="landingTopRow">
        <h1 className="landing-title" dir="ltr">
          Scrub
        </h1>
        <div className="landing-top-actions">
          {hasHistory && (
            <button type="button" className="btn-resume-compact" onClick={handleResume}>
              ادامه مطالعه قبلی
            </button>
          )}
          <div className={`hub-search-shell ${searchOpen ? "is-open" : ""}`}>
            <div className={`hub-search-bar ${searchOpen ? "is-open" : ""}`}>
              <button
                type="button"
                className="hub-search-char"
                aria-label="جستجو"
                aria-expanded={searchOpen}
                onClick={toggleSearch}
              >
                <img src="icons/sections/search_lens.svg?v=60" alt="" width="30" height="30" />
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
                  className="hub-search-clear-text"
                  onClick={() => setQuery("")}
                >
                  پاک کردن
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
                <Suspense fallback={<div className="srch-empty-guide"><div className="srch-empty-title">در حال آماده‌سازی...</div></div>}>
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
        {TILES.map((t) => (
          <button
            key={t.key}
            type="button"
            className="hub-sq-tile"
            onClick={() => void openSection(t.key)}
          >
            <span className="hub-sq-art">
              <img src={t.art} alt="" width="112" height="112" fetchPriority="high" />
            </span>
            <span className="hub-sq-title" dir="ltr">
              {t.title}
            </span>
          </button>
        ))}
      </section>

      <div className="hub-foot-meta">
        <button
          type="button"
          className="hub-sync-link"
          title="همگام‌سازی با سرور"
          onClick={() => void pullAndMerge(true, false)}
        >
          <span
            className={`sync-dot-inline ${syncMeta.isOffline ? "offline" : syncMeta.state}`}
            aria-hidden="true"
          />
          <span>{syncLabel}</span>
        </button>
      </div>
    </>
  );
}
