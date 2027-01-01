import { useEffect, useMemo, useRef, useState } from "react";
import { AVAILABLE_COURSES, PRACTICE_RESOURCES } from "../../core/constants";
import { runHybridQuickSearch, type HybridSearchHit } from "../../core/hybridSearch";
import {
  fetchCourseChapterQuestions,
  openBookChapter,
  openBookMicroById,
  openCourseLessonById,
  openCourseUnit
} from "../../core/loader";
import {
  SEARCH_TABS,
  loadBookGroupChapters,
  loadLessonGroupChapters,
  loadQuizGroupChapters,
  runShardedSearch,
  type SearchBookChapterGroup,
  type SearchHitGroup,
  type SearchLessonChapterGroup,
  type SearchQuizChapterGroup,
  type SearchTabKey,
  type ShardedSearchResult
} from "../../core/searchEngine";
import { hooks, modalState, notify, state } from "../../core/store";
import { cleanTitle } from "../../core/utils";
import { useModalA11y } from "../../hooks/useModalA11y";
import { Icon } from "../Icon";

const courseById = new Map(AVAILABLE_COURSES.map((c) => [c.id, c]));
const bookById = new Map(PRACTICE_RESOURCES.map((b) => [b.id, b]));

export interface SearchPanelProps {
  query: string;
  onSelectSuggestion: (term: string) => void;
  onNavigate?: () => void;
}

export function SearchResultsPanel({ query, onSelectSuggestion, onNavigate }: SearchPanelProps) {
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<ShardedSearchResult | null>(null);
  const [activeTab, setActiveTab] = useState<SearchTabKey>("comp");
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());
  const [openChapters, setOpenChapters] = useState<Set<string>>(new Set());
  const [chapterLimits, setChapterLimits] = useState<Record<string, number>>({});
  const [lessonCache, setLessonCache] = useState<Record<string, SearchLessonChapterGroup[]>>({});
  const [quizCache, setQuizCache] = useState<Record<string, { chapters: SearchQuizChapterGroup[]; shown: number; total: number }>>({});
  const [bookCache, setBookCache] = useState<Record<string, SearchBookChapterGroup[]>>({});
  const seqRef = useRef(0);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResult(null);
      setLoading(false);
      return;
    }
    const seq = ++seqRef.current;
    setLoading(true);
    const timer = window.setTimeout(() => {
      void runShardedSearch(trimmed).then((res) => {
        if (seq !== seqRef.current) return;
        setResult(res);
        setLoading(false);
        setOpenGroups(new Set());
        setOpenChapters(new Set());
        setChapterLimits({});
        setLessonCache({});
        setQuizCache({});
        setBookCache({});
        if (res) {
          const firstWithHits = SEARCH_TABS.find((t) => res.counts[t.key] > 0);
          if (firstWithHits) setActiveTab(firstWithHits.key);
        }
      });
    }, 180);
    return () => window.clearTimeout(timer);
  }, [query]);

  const quickHits = useMemo(() => runHybridQuickSearch(query, 6), [query]);

  const openQuickHit = (hit: HybridSearchHit) => {
    onNavigate?.();
    if (hit.kind === "course" && hit.courseId) {
      state.selectedCourseId = hit.courseId;
      state.expandedUnitId = null;
      state.view = "comprehensive";
      hooks.render(true, true);
    } else if (hit.kind === "chapter" && hit.courseId && hit.unitId) {
      void openCourseUnit(hit.courseId, hit.unitId, "comprehensive", 0, 0, true);
    } else if (hit.kind === "book" && hit.bookId) {
      state.activeBookId = hit.bookId;
      state.openParts.clear();
      state.openPartsInitialized = false;
      state.view = "roadmap";
      hooks.render(true, true);
    } else if (hit.kind === "book_chapter" && hit.bookId && hit.chapterId) {
      void openBookChapter(hit.bookId, hit.chapterId, 0, 0, true);
    }
  };

  if (query.trim().length < 2) {
    return (
      <div className="srch-empty-guide">
        <div className="srch-empty-title">حداقل ۲ حرف بنویسید</div>
      </div>
    );
  }

  if (loading && !result && quickHits.length === 0) {
    return (
      <div className="srch-empty-guide">
        <div className="srch-empty-title">در حال جستجو...</div>
      </div>
    );
  }

  if ((!result || result.total === 0) && quickHits.length === 0) {
    return (
      <div className="srch-empty-guide">
        <div className="srch-empty-title">نتیجه‌ای پیدا نشد</div>
        {result && result.suggestions.length > 0 && (
          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", justifyContent: "center", marginTop: 10 }}>
            {result.suggestions.map((s) => (
              <button
                key={s}
                type="button"
                className="btn btn-sm"
                onClick={() => onSelectSuggestion(s)}
              >
                {s}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  }

  const toggleGroup = async (tab: SearchTabKey, group: SearchHitGroup) => {
    if (!result) return;
    const gk = `${tab}:${group.id}`;
    setOpenGroups((prev) => {
      const next = new Set(prev);
      if (next.has(gk)) next.delete(gk);
      else next.add(gk);
      return next;
    });
    if ((tab === "comp" || tab === "micro") && !lessonCache[gk]) {
      const data = await loadLessonGroupChapters(tab, group, result.titleHitSet);
      setLessonCache((prev) => ({ ...prev, [gk]: data }));
    } else if (tab === "quiz" && !quizCache[gk]) {
      const data = await loadQuizGroupChapters(group);
      setQuizCache((prev) => ({ ...prev, [gk]: data }));
    } else if (tab === "practice" && !bookCache[gk]) {
      const data = await loadBookGroupChapters(group);
      setBookCache((prev) => ({ ...prev, [gk]: data }));
    }
  };

  const toggleChapter = (ck: string) => {
    setOpenChapters((prev) => {
      const next = new Set(prev);
      if (next.has(ck)) next.delete(ck);
      else next.add(ck);
      return next;
    });
  };

  const openLesson = (courseId: string, unitId: string, lessonId: string, tab: "comp" | "micro") => {
    state.pendingSearchJump = { query: query.trim(), mode: "search", ts: Date.now() };
    onNavigate?.();
    void openCourseLessonById(
      courseId,
      unitId,
      lessonId,
      tab === "micro" ? "micro" : "comprehensive",
      0,
      { query: query.trim(), mode: "search" }
    );
  };

  const openQuizLeaf = async (courseId: string, unitId: string, qId: string) => {
    onNavigate?.();
    const pack = await fetchCourseChapterQuestions(courseId, unitId);
    const qs = pack?.questions || [];
    const idx = Math.max(0, qs.findIndex((q) => q.q_id === qId));
    state.selectedQuizCourseId = courseId;
    state.quizMode = "chapter";
    state.quizChapterId = unitId;
    state.quizLessonId = null;
    state.quizExamGroup = null;
    state.quizIndex = idx;
    state.quizCurrentPick = null;
    state.quizPaletteOpen = false;
    state.quizShowMeta = false;
    state.view = "quiz";
    hooks.render(true, true);
  };

  const openBookLeaf = (bookId: string, chId: string, mid?: string) => {
    state.pendingSearchJump = { query: query.trim(), mode: "search", ts: Date.now() };
    onNavigate?.();
    if (mid) void openBookMicroById(bookId, mid, 0);
    else void openBookChapter(bookId, chId, 0, 0, true);
  };

  const groups = result?.groups[activeTab] || [];

  return (
    <div className="srch-results-shell">
      {quickHits.length > 0 && (
        <div className="srch-quick-hits" style={{ marginBottom: 8 }}>
          <div style={{ fontSize: 11.5, color: "var(--text-muted)", paddingInline: 6, marginBottom: 4 }}>
            پرش سریع (جستجوی فازی و فوری)
          </div>
          {quickHits.map((hit) => (
            <button
              key={hit.id}
              type="button"
              className="srch-leaf-btn"
              onClick={() => openQuickHit(hit)}
            >
              <span className="srch-leaf-num">
                <bdi dir="ltr">{hit.num ? hit.num : "•"}</bdi>
              </span>
              <span className="srch-leaf-copy">
                <span className="srch-leaf-title">{hit.title}</span>
                <span className="srch-leaf-meta">{hit.subtitle}</span>
              </span>
            </button>
          ))}
        </div>
      )}

      {result && result.total > 0 && (
        <div className="srch-filter-row" role="tablist">
          {SEARCH_TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={activeTab === t.key}
              className={`srch-ftab ${activeTab === t.key ? "active" : ""}`}
              onClick={() => setActiveTab(t.key)}
            >
              <span dir="ltr">{t.label}</span>
              <span className="srch-ftab-cnt">
                <bdi dir="ltr">{result.counts[t.key]}</bdi>
              </span>
            </button>
          ))}
        </div>
      )}

      <div className="srch-tree-wrap">
        {!result || result.total === 0 ? null : groups.length === 0 ? (
          <div className="srch-empty-guide">
            <div className="srch-empty-title">در این تب موردی نیست</div>
          </div>
        ) : (
          groups.map((group) => {
            const gk = `${activeTab}:${group.id}`;
            const isOpen = openGroups.has(gk);
            const title =
              activeTab === "practice"
                ? bookById.get(group.id)?.titleFa || group.id
                : courseById.get(group.id)?.titleFa || group.id;
            const art =
              activeTab === "practice"
                ? bookById.get(group.id)?.art
                : courseById.get(group.id)?.art;

            return (
              <div key={gk} className={`srch-acc-course ${isOpen ? "is-open" : ""}`}>
                <button
                  type="button"
                  className="srch-acc-course-head"
                  aria-expanded={isOpen}
                  onClick={() => void toggleGroup(activeTab, group)}
                >
                  <span className="srch-acc-course-start">
                    {art && <img src={art} alt="" width="24" height="24" style={{ borderRadius: 6, objectFit: "cover" }} />}
                    <span className="srch-acc-course-title">{title}</span>
                  </span>
                  <span className="srch-acc-end">
                    <span className="srch-acc-count">
                      <bdi dir="ltr">{group.ids.length}</bdi>
                    </span>
                    <Icon name={isOpen ? "chevronUp" : "chevronDown"} className="ico-slot-xs" />
                  </span>
                </button>

                {isOpen && (
                  <div className="srch-acc-body" style={{ display: "block" }}>
                    <div className="srch-acc-inner">
                      {(activeTab === "comp" || activeTab === "micro") &&
                        (lessonCache[gk] || []).map((ch) => {
                          const ck = `${gk}:${ch.unitId}`;
                          const chOpen = openChapters.has(ck);
                          return (
                            <div key={ck} className={`srch-acc-ch ${chOpen ? "is-open" : ""}`}>
                              <button
                                type="button"
                                className="srch-acc-ch-head"
                                aria-expanded={chOpen}
                                onClick={() => toggleChapter(ck)}
                              >
                                <span className="srch-acc-ch-title">
                                  فصل <bdi dir="ltr">{ch.num}</bdi>: {ch.title}
                                </span>
                                <span className="srch-acc-end">
                                  <span className="srch-acc-count">
                                    <bdi dir="ltr">{ch.items.length}</bdi>
                                  </span>
                                  <Icon name={chOpen ? "chevronUp" : "chevronDown"} className="ico-slot-xs" />
                                </span>
                              </button>
                              {chOpen && (
                                <div className="srch-acc-inner">
                                  {ch.items.slice(0, chapterLimits[ck] || 40).map((it) => (
                                    <button
                                      key={it.lessonId}
                                      type="button"
                                      className="srch-leaf-btn"
                                      onClick={() => openLesson(group.id, ch.unitId, it.lessonId, activeTab)}
                                    >
                                      <span className="srch-leaf-num">
                                        <bdi dir="ltr">{it.lessonIdx}</bdi>
                                      </span>
                                      <span className="srch-leaf-copy">
                                        <span className="srch-leaf-title">{cleanTitle(it.title)}</span>
                                      </span>
                                    </button>
                                  ))}
                                  {ch.items.length > (chapterLimits[ck] || 40) && (
                                    <button
                                      type="button"
                                      className="btn btn-sm"
                                      style={{ width: "100%", marginTop: 6 }}
                                      onClick={() => setChapterLimits((prev) => ({ ...prev, [ck]: (prev[ck] || 40) + 40 }))}
                                    >
                                      نمایش بیشتر ({ch.items.length - (chapterLimits[ck] || 40)} مورد دیگر)
                                    </button>
                                  )}
                                </div>
                              )}
                            </div>
                          );
                        })}

                      {activeTab === "quiz" &&
                        (quizCache[gk]?.chapters || []).map((ch) => {
                          const ck = `${gk}:${ch.unitId}`;
                          const chOpen = openChapters.has(ck);
                          return (
                            <div key={ck} className={`srch-acc-ch ${chOpen ? "is-open" : ""}`}>
                              <button
                                type="button"
                                className="srch-acc-ch-head"
                                aria-expanded={chOpen}
                                onClick={() => toggleChapter(ck)}
                              >
                                <span className="srch-acc-ch-title">
                                  فصل <bdi dir="ltr">{ch.num}</bdi>: {ch.title}
                                </span>
                                <span className="srch-acc-end">
                                  <span className="srch-acc-count">
                                    <bdi dir="ltr">{ch.count}</bdi>
                                  </span>
                                  <Icon name={chOpen ? "chevronUp" : "chevronDown"} className="ico-slot-xs" />
                                </span>
                              </button>
                              {chOpen && (() => {
                                const flatItems = ch.subtopics.flatMap((sub) => sub.items);
                                const lim = chapterLimits[ck] || 40;
                                return (
                                  <div className="srch-acc-inner">
                                    {flatItems.slice(0, lim).map((item) => (
                                      <button
                                        key={item.qId}
                                        type="button"
                                        className="srch-leaf-btn"
                                        onClick={() => void openQuizLeaf(group.id, ch.unitId, item.qId)}
                                      >
                                        <span className="srch-leaf-copy">
                                          <span className="srch-leaf-title">{item.stem}</span>
                                          {item.examLabel && (
                                            <span className="srch-leaf-meta">{item.examLabel}</span>
                                          )}
                                        </span>
                                      </button>
                                    ))}
                                    {flatItems.length > lim && (
                                      <button
                                        type="button"
                                        className="btn btn-sm"
                                        style={{ width: "100%", marginTop: 6 }}
                                        onClick={() => setChapterLimits((prev) => ({ ...prev, [ck]: lim + 40 }))}
                                      >
                                        نمایش بیشتر ({flatItems.length - lim} سؤال دیگر)
                                      </button>
                                    )}
                                  </div>
                                );
                              })()}
                            </div>
                          );
                        })}

                      {activeTab === "practice" &&
                        (bookCache[gk] || []).map((ch) => (
                          <div key={ch.id} className="srch-acc-ch is-open">
                            <button
                              type="button"
                              className="srch-leaf-btn"
                              onClick={() => openBookLeaf(group.id, ch.id)}
                            >
                              <span className="srch-leaf-num">
                                <bdi dir="ltr">{ch.num}</bdi>
                              </span>
                              <span className="srch-leaf-copy">
                                <span className="srch-leaf-title">
                                  فصل <bdi dir="ltr">{ch.num}</bdi>: {cleanTitle(ch.title)}
                                </span>
                              </span>
                            </button>
                            {ch.items.slice(0, 20).map((m) => (
                              <button
                                key={m.mid}
                                type="button"
                                className="srch-leaf-btn"
                                style={{ paddingInlineStart: 28 }}
                                onClick={() => openBookLeaf(group.id, ch.id, m.mid)}
                              >
                                <span className="srch-leaf-num">
                                  <bdi dir="ltr">{m.microIndex || "•"}</bdi>
                                </span>
                                <span className="srch-leaf-copy">
                                  <span className="srch-leaf-title">{cleanTitle(m.title)}</span>
                                </span>
                              </button>
                            ))}
                          </div>
                        ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

export function SearchModal() {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const close = () => {
    modalState.searchOpen = false;
    notify();
  };
  const modalRef = useModalA11y(modalState.searchOpen, close);

  useEffect(() => {
    if (modalState.searchOpen) {
      window.setTimeout(() => inputRef.current?.focus(), 40);
    }
  }, [modalState.searchOpen]);

  if (!modalState.searchOpen) return null;

  return (
    <div
      ref={modalRef}
      className="modal-backdrop open"
      id="searchModal"
      role="dialog"
      aria-modal="true"
      aria-labelledby="searchModalTitle"
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="modal" style={{ maxWidth: 560 }}>
        <div className="modal-head">
          <h3 id="searchModalTitle" className="modal-title-row">
            <Icon name="search" />
            <span>جستجو</span>
          </h3>
          <button type="button" className="icon-btn" aria-label="بستن" onClick={close}>
            <Icon name="close" />
          </button>
        </div>
        <div className="modal-search-bar">
          <label className="sr-only" htmlFor="globalSearchInput">
            جستجو
          </label>
          <input
            ref={inputRef}
            className="search-input"
            id="globalSearchInput"
            placeholder="جستجو"
            dir="auto"
            autoComplete="off"
            enterKeyHint="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                const first = document.querySelector<HTMLButtonElement>("#searchModal .srch-leaf-btn");
                if (first) {
                  e.preventDefault();
                  first.focus();
                }
              }
            }}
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
        </div>
        <div
          className="search-results-list"
          onKeyDown={(e) => {
            if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
            const btns = Array.from(e.currentTarget.querySelectorAll<HTMLButtonElement>(".srch-leaf-btn"));
            const idx = btns.indexOf(document.activeElement as HTMLButtonElement);
            if (idx === -1) return;
            e.preventDefault();
            const next = e.key === "ArrowDown" ? Math.min(btns.length - 1, idx + 1) : Math.max(0, idx - 1);
            btns[next]?.focus();
          }}
        >
          <SearchResultsPanel
            query={query}
            onSelectSuggestion={(term) => setQuery(term)}
            onNavigate={close}
          />
        </div>
      </div>
    </div>
  );
}
