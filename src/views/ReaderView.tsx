import { useEffect, useMemo, useRef, useState } from "react";
import { AVAILABLE_COURSES, PART_WEB_ICONS, PUZZLES_COMPLETE, SECTION_ART } from "../core/constants";
import {
  fetchCourseChapterQuestions,
  findNextChapterId,
  findNextCourseChapterId,
  getActiveBookMeta,
  hideScreenLoader,
  openBookChapter,
  openCourseUnit,
  setActiveMicro,
  showScreenLoader
} from "../core/loader";
import { markStudyActivity } from "../core/studyTimer";
import { renderMarkdown, stripDecorativeChapterBanner } from "../core/markdown";
import {
  SWIPE_POST_SCROLL_COOLDOWN_MS,
  SWIPE_SCROLL_CANCEL_PX,
  decideSwipeAxis,
  hasScrollableHorizontalAncestor,
  isInEdgeGestureZone,
  shouldCommitSwipe
} from "../core/swipe";
import { hooks, modalState, notify, state } from "../core/store";
import { lsGet, lsSet, saveAndSync } from "../core/storage";
import {
  cleanTitle,
  enDigitsToFa,
  hasPersian,
  normalizeForMatch,
  recordDailyActivity,
  scoreTextMatch,
  showToast,
  touchStreak
} from "../core/utils";
import { Icon } from "../components/Icon";
import { MarkdownHtml, type ChunkHighlightMeta } from "../components/MarkdownHtml";
import { ReaderTocSheet, extractLessonToc, type TocHeadingItem } from "../components/reader/ReaderTocSheet";

export default function ReaderView() {
  const [, forceTick] = useState(0);
  const [highlightRev, setHighlightRev] = useState(0);
  const [isDesktop, setIsDesktop] = useState(() =>
    typeof window !== "undefined" ? window.innerWidth > 1024 : true
  );
  const [scrollPct, setScrollPct] = useState(0);
  const [innerScrollPct, setInnerScrollPct] = useState(0);
  const [showBackTop, setShowBackTop] = useState(false);
  const [tocOpen, setTocOpen] = useState(false);
  const [zenMode, setZenMode] = useState(false);
  const [showTapHint, setShowTapHint] = useState(false);
  const scrollWrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    document.body.classList.toggle("reader-zen-mode", zenMode);
    return () => {
      document.body.classList.remove("reader-zen-mode");
    };
  }, [zenMode]);
  const tipCode = state.userCode || state.profile?.code || "";
  const tipDismissedInProfile = Boolean(state.profile?.uiFlags?.doubleTapTipDismissed);
  useEffect(() => {
    if (!tipCode) {
      setShowTapHint(false);
      return;
    }
    const dismissed = tipDismissedInProfile || Boolean(lsGet(`elitemd_tip_doubletap_v1:${tipCode}`));
    setShowTapHint(!dismissed);
  }, [tipCode, tipDismissedInProfile]);
  const bodyRef = useRef<HTMLDivElement | null>(null);
  const swipeStateRef = useRef<{
    active: boolean;
    x: number;
    y: number;
    dx: number;
    startAt: number;
    startScrollTop: number;
    lastScrollAt: number;
    axis: "" | "x" | "y";
    timer: number | null;
    rafId: number;
    pendingTx: number;
  }>({
    active: false,
    x: 0,
    y: 0,
    dx: 0,
    startAt: 0,
    startScrollTop: 0,
    lastScrollAt: 0,
    axis: "",
    timer: null,
    rafId: 0,
    pendingTx: 0
  });

  useEffect(() => {
    const resetBodySwipe = () => {
      const sw = swipeStateRef.current;
      if (sw.rafId) {
        window.cancelAnimationFrame(sw.rafId);
        sw.rafId = 0;
      }
      if (sw.timer) {
        window.clearTimeout(sw.timer);
        sw.timer = null;
      }
      sw.active = false;
      sw.axis = "";
      sw.dx = 0;
      if (bodyRef.current) {
        bodyRef.current.style.transition = "";
        bodyRef.current.style.transform = "";
      }
    };
    window.addEventListener("blur", resetBodySwipe);
    window.addEventListener("orientationchange", resetBodySwipe);
    document.addEventListener("visibilitychange", resetBodySwipe);
    return () => {
      window.removeEventListener("blur", resetBodySwipe);
      window.removeEventListener("orientationchange", resetBodySwipe);
      document.removeEventListener("visibilitychange", resetBodySwipe);
      resetBodySwipe();
    };
  }, []);

  useEffect(() => {
    const onResize = () => setIsDesktop(window.innerWidth > 1024);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  useEffect(() => {
    if (!state.showFullMicro) {
      setScrollPct(0);
      setShowBackTop(false);
      return;
    }
    let rafId = 0;
    const update = () => {
      rafId = 0;
      const y = window.scrollY || 0;
      const docH = document.documentElement.scrollHeight - window.innerHeight;
      const nextPct = docH > 0 ? Math.min(100, Math.round((y / docH) * 100)) : 100;
      const nextTop = y > 420;
      setScrollPct((prev) => (prev === nextPct ? prev : nextPct));
      setShowBackTop((prev) => (prev === nextTop ? prev : nextTop));
    };
    const onScroll = () => {
      if (!rafId) rafId = window.requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      window.removeEventListener("scroll", onScroll);
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [state.showFullMicro, state.activeMicroIndex, state.activeChapter?.id]);

  // Image load error fallback + retry inside rendered markdown body
  useEffect(() => {
    const container = bodyRef.current;
    if (!container) return;
    const onErr = (e: Event) => {
      const img = e.target as HTMLImageElement | null;
      if (!img || img.tagName !== "IMG" || img.dataset.retryAdded === "1") return;
      img.dataset.retryAdded = "1";
      const origSrc = img.currentSrc || img.getAttribute("src") || "";
      const wrap = document.createElement("button");
      wrap.type = "button";
      wrap.className = "btn btn-sm img-retry-btn";
      wrap.textContent = "تصویر بارگذاری نشد · تلاش مجدد";
      wrap.onclick = () => {
        img.dataset.retryAdded = "";
        wrap.replaceWith(img);
        img.src = `${origSrc}${origSrc.includes("?") ? "&" : "?"}r=${Date.now()}`;
      };
      img.replaceWith(wrap);
    };
    container.addEventListener("error", onErr, true);
    return () => container.removeEventListener("error", onErr, true);
  }, [state.activeChapter?.id, state.activeMicroIndex, state.activeSlideIndex, state.showFullMicro]);

  const ch = state.activeChapter;
  const micro = ch?.micro_lessons?.[state.activeMicroIndex] || ch?.micro_lessons?.[0];
  const slides = micro ? (state.activeSlides.length ? state.activeSlides : [micro.markdown || ""]) : [""];
  const sIdx = Math.max(0, Math.min(state.activeSlideIndex, slides.length - 1));

  // Keyboard shortcuts: ArrowLeft next (RTL), ArrowRight prev, F toggle full scroll, N note
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (
        e.ctrlKey ||
        e.metaKey ||
        e.altKey ||
        modalState.searchOpen ||
        modalState.noteTarget ||
        modalState.refsOpen ||
        modalState.lightboxSrc
      ) {
        return;
      }
      const el = e.target as HTMLElement | null;
      if (el && (el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.isContentEditable)) return;

      if (e.key === "ArrowLeft") {
        const nextBtn = document.querySelector<HTMLButtonElement>(".paged-nav-row .btn-next-green");
        if (nextBtn && !nextBtn.disabled) {
          e.preventDefault();
          nextBtn.click();
        }
      } else if (e.key === "ArrowRight") {
        const prevBtn = document.querySelector<HTMLButtonElement>(".paged-nav-row .btn-prev-red");
        if (prevBtn && !prevBtn.disabled) {
          e.preventDefault();
          prevBtn.click();
        }
      } else if (e.key === "Escape" && zenMode) {
        e.preventDefault();
        setZenMode(false);
      } else if (e.key.toLowerCase() === "z") {
        e.preventDefault();
        setZenMode((prev) => !prev);
      } else if (e.key.toLowerCase() === "o") {
        e.preventDefault();
        setTocOpen((prev) => !prev);
      } else if (e.key.toLowerCase() === "f") {
        e.preventDefault();
        state.lastSlideDir = "";
        state.showFullMicro = !state.showFullMicro;
        hooks.render(false, false);
      } else if (e.key.toLowerCase() === "n") {
        const noteBtn = document.querySelector<HTMLButtonElement>('.reader-thumb-tools button[aria-label="یادداشت شخصی"]');
        if (noteBtn) {
          e.preventDefault();
          noteBtn.click();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [zenMode]);

  // Scroll & pulse-highlight exact searched phrase or quiz concept inside rendered body
  useEffect(() => {
    const pendingJump = state.pendingSearchJump;
    const container = bodyRef.current;
    if (!pendingJump || !container || (!pendingJump.query && pendingJump.mode !== "quiz")) return;
    state.pendingSearchJump = null;
    if (Date.now() - (pendingJump.ts || 0) > 15000) return;

    const candidates = Array.from(
      container.querySelectorAll<HTMLElement>("h2, h3, h4, .info-chunk, td, th, li, p, blockquote")
    );
    let target: HTMLElement | null = null;

    if (pendingJump.mode === "quiz") {
      let bestScore = 0;
      for (const el of candidates) {
        const isHeading = el.tagName === "H2" || el.tagName === "H3" || el.tagName === "H4";
        const text = el.textContent || "";
        if (!text.trim()) continue;
        let sc = scoreTextMatch(text, pendingJump, { isHeading });
        if (sc > 0 && el.classList.contains("info-chunk") && text.length <= 280) sc += 8;
        if (sc > bestScore) {
          bestScore = sc;
          target = el;
        }
      }
      if (bestScore < 12) target = null;
    } else {
      const qNorm = normalizeForMatch(pendingJump.query);
      const tokens = qNorm.split(" ").filter(Boolean);
      if (qNorm && tokens.length) {
        target = candidates.find((el) => normalizeForMatch(el.textContent).includes(qNorm)) || null;
        if (!target && tokens.length > 1) {
          target =
            candidates.find((el) => {
              const t = normalizeForMatch(el.textContent);
              return tokens.every((tk) => t.includes(tk));
            }) || null;
        }
        if (!target) {
          let bestCount = 0;
          for (const el of candidates) {
            const t = normalizeForMatch(el.textContent);
            const cnt = tokens.reduce((s, tk) => s + (t.includes(tk) ? 1 : 0), 0);
            if (cnt > bestCount) {
              bestCount = cnt;
              target = el;
            }
          }
        }
      }
    }

    if (target) {
      const el = target;
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          el.scrollIntoView({ behavior: "smooth", block: "center" });
          el.classList.add("is-search-hit");
          window.setTimeout(() => el.classList.remove("is-search-hit"), 2800);
        });
      });
    }
  }, [ch?.id, state.activeMicroIndex, sIdx, state.showFullMicro]);

  // Scroll to (and pulse) the exact highlight opened from the Bank
  useEffect(() => {
    const job = state.pendingChunkJump;
    const container = bodyRef.current;
    if (!job || !container) return;
    if (Date.now() - job.ts > 15000) {
      state.pendingChunkJump = null;
      return;
    }
    if (job.fullMode && !state.showFullMicro) {
      state.lastSlideDir = "";
      state.showFullMicro = true;
      hooks.render(false, false);
      return;
    }
    const all = Array.from(container.querySelectorAll<HTMLElement>(".info-chunk[data-chunk-id]"));
    let targets = all.filter((n) => job.ids.includes(n.dataset.chunkId || ""));
    if (!targets.length) {
      const needle = normalizeForMatch(job.text).slice(0, 60);
      const hit = needle
        ? all.find((n) => normalizeForMatch(n.dataset.chunkText || n.textContent || "").includes(needle))
        : undefined;
      if (hit) targets = [hit];
    }
    if (!targets.length && !state.showFullMicro && !job.triedSlides && slides.length > 1) {
      // Content may live on another slide of this lesson (ids differ): look the text up
      job.triedSlides = true;
      const needle = normalizeForMatch(job.text).slice(0, 40);
      const slideIdx = needle ? slides.findIndex((s) => normalizeForMatch(s).includes(needle)) : -1;
      if (slideIdx >= 0 && slideIdx !== sIdx) {
        setActiveMicro(state.activeMicroIndex, slideIdx);
        hooks.render(false, false);
        return;
      }
    }
    state.pendingChunkJump = null;
    if (!targets.length) return;
    const first = targets[0];
    requestAnimationFrame(() => {
      requestAnimationFrame(() => {
        first.scrollIntoView({ behavior: "smooth", block: "center" });
        targets.forEach((el) => {
          el.classList.add("is-search-hit");
          window.setTimeout(() => el.classList.remove("is-search-hit"), 3200);
        });
      });
    });
  }, [ch?.id, state.activeMicroIndex, sIdx, state.showFullMicro]);

  useEffect(() => {
    markStudyActivity();
    setInnerScrollPct(0);
    if (scrollWrapRef.current) scrollWrapRef.current.scrollTop = 0;
  }, [ch?.id, state.activeMicroIndex, sIdx]);

  const isCourse = state.activeSourceType === "course";
  const fullMarkdownForToc = !ch || !micro
    ? ""
    : isCourse
      ? micro.markdown || ""
      : stripDecorativeChapterBanner(micro.markdown || "", state.activeMicroIndex === 0);
  const contentToRender = !ch || !micro
    ? ""
    : state.showFullMicro
      ? fullMarkdownForToc
      : slides[sIdx];
  const chunkPrefix = micro ? (state.showFullMicro ? `${micro.id}_full` : `${micro.id}_s${sIdx + 1}`) : "";
  const html = useMemo(
    () => (contentToRender ? renderMarkdown(contentToRender, chunkPrefix, true) : ""),
    [contentToRender, chunkPrefix, state.profile?.savedChunks, highlightRev]
  );
  const tocItems = useMemo(
    () => extractLessonToc(slides, fullMarkdownForToc, state.showFullMicro),
    [slides, fullMarkdownForToc, state.showFullMicro]
  );

  if (!ch || !micro) {
    return (
      <div className="card empty-state" style={{ padding: 32 }}>
        <div style={{ marginBottom: 12 }}>مطلبی برای نمایش انتخاب نشده است.</div>
        <button
          type="button"
          className="btn btn-primary btn-sm"
          onClick={() => {
            state.view = "hub";
            hooks.render(true, true);
          }}
        >
          بازگشت به خانه
        </button>
      </div>
    );
  }

  const p = state.profile;
  const chDone = ch.micro_lessons.filter((m) => Boolean(p?.completed?.[m.id])).length;
  const isDone = Boolean(p?.completed?.[micro.id]);
  const hasNote = Boolean((p?.notes?.[micro.id] || "").trim());
  const activeBookMeta = !isCourse ? getActiveBookMeta(ch.bookId || state.activeBookId || "mcgee") : null;
  const activeCourseMeta = isCourse ? AVAILABLE_COURSES.find((c) => c.id === ch.courseId) || null : null;

  const isLastSlide = sIdx >= slides.length - 1;
  const isPersianContent = ch.lang === "fa" || hasPersian(contentToRender) || hasPersian(micro.title);
  const canPrev = (!state.showFullMicro && sIdx > 0) || state.activeMicroIndex > 0;
  const isLastMicro = state.activeMicroIndex === ch.micro_lessons.length - 1;
  const isChapterEndAny = isLastMicro && (state.showFullMicro || isLastSlide);
  const isChapterEnd = isCourse && isChapterEndAny;
  const nextCourseChapter =
    isCourse && ch.courseId && ch.unit_id ? findNextCourseChapterId(ch.courseId, ch.unit_id) : null;
  const nextBookChapterId =
    !isCourse ? findNextChapterId(ch.id, ch.bookId || state.activeBookId || "mcgee") : null;
  const hasNextChapter = isCourse ? Boolean(nextCourseChapter) : Boolean(nextBookChapterId);
  const cachedQBundle = isCourse && ch.courseId ? state.courseQuestionsCache.get(ch.courseId) : null;
  const chapterQCount = isCourse
    ? cachedQBundle
      ? (cachedQBundle.questions || []).filter((q) => q.chapter_id === ch.unit_id).length
      : ch.question_count || 0
    : 0;
  const showChapterQuizCta = isChapterEnd && chapterQCount > 0;
  const hasRefs = Boolean(ch.references_md || (Array.isArray(ch.references) && ch.references.length > 0));
  const slideProgressPct = state.showFullMicro
    ? scrollPct
    : Math.min(
        100,
        Math.round(((sIdx + Math.max(0.18, innerScrollPct / 100)) / Math.max(1, slides.length)) * 100)
      );

  const jumpToTocHeading = (item: TocHeadingItem) => {
    if (!state.showFullMicro && item.slideIdx !== sIdx) {
      state.pendingSearchJump = { query: item.text, mode: "search", ts: Date.now() };
      setActiveMicro(state.activeMicroIndex, item.slideIdx);
      void saveAndSync(state.profile);
      hooks.render(false, false);
      return;
    }
    const container = bodyRef.current;
    if (!container) return;
    const targetNorm = normalizeForMatch(item.text);
    const headings = Array.from(container.querySelectorAll<HTMLElement>("h2, h3, h4"));
    const match =
      headings.find((h) => normalizeForMatch(cleanTitle(h.textContent || "")) === targetNorm) ||
      headings.find((h) => normalizeForMatch(h.textContent || "").includes(targetNorm));
    if (match) {
      match.scrollIntoView({ behavior: "smooth", block: "center" });
      match.classList.add("is-search-hit");
      window.setTimeout(() => match.classList.remove("is-search-hit"), 2400);
    }
  };

  const toggleChunkHighlight = (
    cid: string,
    cText: string,
    el: HTMLElement,
    meta?: ChunkHighlightMeta
  ) => {
    if (!state.profile) return;
    window.getSelection()?.removeAllRanges();
    if (state.profile.savedChunks[cid]) {
      delete state.profile.savedChunks[cid];
      state.profile.deletedChunks[cid] = Date.now();
      el.classList.remove("saved");
      showToast("از Bank حذف شد");
    } else {
      delete state.profile.deletedChunks[cid];
      const siblings = Array.from(
        bodyRef.current?.querySelectorAll<HTMLElement>(".info-chunk[data-chunk-id]") || []
      );
      const seqPos = siblings.indexOf(el);
      let nearestHeading = "";
      const headEls = Array.from(bodyRef.current?.querySelectorAll<HTMLElement>("h1, h2, h3, h4") || []);
      for (const h of headEls) {
        if (h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) nearestHeading = cleanTitle(h.textContent || "");
      }
      state.profile.savedChunks[cid] = {
        id: cid,
        text: cText,
        ...(nearestHeading ? { heading: nearestHeading } : {}),
        ...(seqPos >= 0 ? { seq: seqPos, group: chunkPrefix } : {}),
        fullMode: state.showFullMicro,
        ...(meta?.tableHeaders && meta?.tableCells
          ? { tableHeaders: meta.tableHeaders, tableCells: meta.tableCells }
          : {}),
        sourceType: state.activeSourceType,
        bookId: state.activeSourceType === "course" ? undefined : ch.bookId || state.activeBookId || "mcgee",
        courseId: ch.courseId || undefined,
        unitId: ch.unit_id || undefined,
        lessonMode: ch.lessonMode || undefined,
        chapterId: ch.id,
        chapterTitle: ch.title_fa || ch.title,
        microId: micro.id,
        microTitle: micro.title,
        microIndex: state.activeMicroIndex,
        slideIdx: sIdx,
        savedAt: Date.now()
      };
      el.classList.add("saved");
      showToast("در Bank ذخیره شد");
    }
    setHighlightRev((v) => v + 1);
    void saveAndSync(state.profile);
  };

  const markMicroCompleteIfNeeded = () => {
    if (!state.profile) return;
    touchStreak();
    if (!state.profile.completed[micro.id]) {
      state.profile.completed[micro.id] = Date.now();
      state.profile.puzzles = (state.profile.puzzles || 0) + PUZZLES_COMPLETE;
      recordDailyActivity(state.profile, { lessons: 1, puzzles: PUZZLES_COMPLETE });
      showToast(`+${PUZZLES_COMPLETE} امتیاز`);
    }
    if (ch.micro_lessons.every((m) => Boolean(state.profile?.completed?.[m.id]))) {
      showToast("فصل تکمیل شد");
    }
  };

  const goChapterList = async () => {
    markMicroCompleteIfNeeded();
    await saveAndSync(state.profile);
    if (isCourse) {
      state.selectedCourseId = state.activeCourseId;
      state.view = state.activeLessonMode === "micro" ? "micro" : "comprehensive";
    } else {
      state.view = "roadmap";
    }
    hooks.render(true, true);
  };

  const goNextChapter = async () => {
    markMicroCompleteIfNeeded();
    await saveAndSync(state.profile);
    if (isCourse && ch.courseId && nextCourseChapter) {
      await openCourseUnit(ch.courseId, nextCourseChapter.unitId, state.activeLessonMode || "comprehensive", 0, 0, true);
    } else if (!isCourse && nextBookChapterId) {
      await openBookChapter(ch.bookId || state.activeBookId || "mcgee", nextBookChapterId, 0, 0, true);
    } else {
      await goChapterList();
    }
  };

  const advanceToNextLesson = async () => {
    if (state.activeMicroIndex < ch.micro_lessons.length - 1) {
      setActiveMicro(state.activeMicroIndex + 1, 0);
      await saveAndSync(state.profile);
      hooks.render(true, true);
    } else {
      await goChapterList();
    }
  };

  const goPrev = () => {
    if (!state.showFullMicro && sIdx > 0) {
      state.lastSlideDir = "prev";
      setActiveMicro(state.activeMicroIndex, sIdx - 1);
      void saveAndSync(state.profile);
      hooks.render(false, false);
    } else if (state.activeMicroIndex > 0) {
      state.lastSlideDir = "prev";
      setActiveMicro(state.activeMicroIndex - 1, 0);
      void saveAndSync(state.profile);
      hooks.render(true, true);
    }
  };

  const goNextSlide = () => {
    if (sIdx < slides.length - 1) {
      state.lastSlideDir = "next";
      setActiveMicro(state.activeMicroIndex, sIdx + 1);
      void saveAndSync(state.profile);
      hooks.render(false, false);
    }
  };

  const openChapterQuiz = async () => {
    if (!ch.courseId || !ch.unit_id) return;
    markMicroCompleteIfNeeded();
    await saveAndSync(state.profile);
    const cacheKey = `${ch.courseId}:${ch.unit_id}`;
    const cached = state.courseChapterQuestionsCache.get(cacheKey) || state.courseQuestionsCache.get(ch.courseId);
    if (!cached) showScreenLoader("در حال آماده‌سازی تست‌های فصل...");
    const qBundle = cached || (await fetchCourseChapterQuestions(ch.courseId, ch.unit_id));
    hideScreenLoader();
    if (!qBundle) {
      showToast("خطا در بارگذاری تست‌ها");
      return;
    }
    state.selectedQuizCourseId = ch.courseId;
    state.quizMode = "chapter";
    state.quizChapterId = ch.unit_id;
    state.quizLessonId = null;
    state.quizIndex = 0;
    state.quizPaletteOpen = false;
    state.quizShowMeta = false;
    state.quizCurrentPick = null;
    state.view = "quiz";
    hooks.render(true, true);
  };

  const openRefs = () => {
    modalState.refsOpen = true;
    modalState.refsTitle = `منابع · ${cleanTitle(ch.title_fa || ch.title)}`;
    modalState.refsItems = ch.references_md ? [ch.references_md] : ch.references || [];
    notify();
  };

  return (
    <>
      <div className="reader-chapter-ribbon" aria-hidden="true">
        <div
          className="reader-chapter-ribbon-fill"
          style={{
            transform: `scaleX(${Math.max(0.02, Math.min(1, slideProgressPct / 100)).toFixed(4)})`
          }}
        />
      </div>

      {zenMode && (
        <div className="reader-zen-bar">
          {tocItems.length > 0 && (
            <button
              type="button"
              className="reader-zen-pill"
              onClick={() => setTocOpen(true)}
            >
              <Icon name="toc" className="ico-slot-xs" />
              <span>سرفصل‌ها</span>
            </button>
          )}
          <button
            type="button"
            className="reader-zen-pill is-exit"
            onClick={() => setZenMode(false)}
          >
            <Icon name="focusExit" className="ico-slot-xs" />
            <span>خروج از تمرکز</span>
          </button>
        </div>
      )}

      <div className="reader-top-strip">
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          {state.quizReturn && (
            <button
              type="button"
              className="btn btn-sm btn-primary reader-back-quiz"
              onClick={() => {
                state.view = "quiz";
                hooks.render(true, true);
              }}
            >
              <Icon name="arrowRight" className="ico-slot-xs" />
              <span>بازگشت به تست</span>
            </button>
          )}
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              state.view = "hub";
              hooks.render(true, true);
            }}
          >
            <Icon name="hub" className="ico-slot-xs" />
            <span>خانه</span>
          </button>
          {isCourse ? (
            <>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  state.selectedCourseId = state.activeCourseId;
                  state.view = state.activeLessonMode === "micro" ? "micro" : "comprehensive";
                  hooks.render(true, true);
                }}
              >
                <span>فهرست فصل</span>
              </button>
              <button
                type="button"
                className="btn btn-sm"
                onClick={() => {
                  if (!state.activeCourseId || !ch.unit_id) return;
                  const nextMode = state.activeLessonMode === "micro" ? "comprehensive" : "micro";
                  void openCourseUnit(state.activeCourseId, ch.unit_id, nextMode, state.activeMicroIndex, 0, true);
                }}
              >
                <span dir="ltr">{state.activeLessonMode === "micro" ? "Deep" : "Flash"}</span>
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => {
                state.view = "roadmap";
                hooks.render(true, true);
              }}
            >
              <span dir="ltr">{activeBookMeta?.titleFa || "McGee"}</span>
            </button>
          )}
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <button
            type="button"
            className={`btn btn-sm reader-zen-toggle ${zenMode ? "is-active" : ""}`}
            title="حالت مطالعه متمرکز (کلید Z)"
            aria-label="حالت مطالعه متمرکز"
            aria-pressed={zenMode}
            onClick={() => setZenMode((prev) => !prev)}
          >
            <Icon name={zenMode ? "focusExit" : "focus"} className="ico-slot-xs" />
            <span>تمرکز</span>
          </button>
          <div className="pill-sm tabular">
            {enDigitsToFa(`${chDone}/${ch.micro_lessons.length}`)}
          </div>
        </div>
      </div>

      <div className="reader-layout">
        <aside className="card stepper-panel">
          <button
            type="button"
            className="stepper-toggle-head"
            style={{ width: "100%", background: "transparent", border: "none", padding: 0, textAlign: "start" }}
            onClick={() => {
              if (!isDesktop) {
                state.mobileStepperOpen = !state.mobileStepperOpen;
                forceTick((n) => n + 1);
              }
            }}
          >
            <span style={{ fontWeight: 600, fontSize: 13, color: "var(--text-bright)" }}>
              مبحث <span className="tabular">{enDigitsToFa(`${micro.index || state.activeMicroIndex + 1} از ${ch.micro_lessons.length}`)}</span>
              {chDone < ch.micro_lessons.length && (
                <span className="stepper-rem-lbl">
                  {" "}· {enDigitsToFa(ch.micro_lessons.length - chDone)} باقی‌مانده
                </span>
              )}
            </span>
            {!isDesktop && (
              <Icon
                name={state.mobileStepperOpen ? "chevronUp" : "chevronDown"}
                className="ico-slot-xs"
              />
            )}
          </button>
          <div className="progress-bar-wrap" style={{ height: 4, marginTop: 7 }}>
            <div
              className="progress-bar-fill"
              style={{
                width: "100%",
                transformOrigin: "right center",
                transform: `scaleX(${Math.max(0, Math.min(1, chDone / ch.micro_lessons.length)).toFixed(4)})`
              }}
            />
          </div>
          {(isDesktop || state.mobileStepperOpen) && (
            <div className="stepper-list">
              {ch.micro_lessons.map((m, idx) => {
                const done = Boolean(p?.completed?.[m.id]);
                return (
                  <button
                    key={m.id}
                    type="button"
                    className={`step-item ${hasPersian(m.title) ? "rtl-step" : ""} ${idx === state.activeMicroIndex ? "active" : ""} ${done ? "done" : ""}`}
                    onClick={() => {
                      if (!isDesktop) state.mobileStepperOpen = false;
                      setActiveMicro(idx, 0);
                      void saveAndSync(state.profile);
                      hooks.render(true, true);
                    }}
                  >
                    <span className="step-status">
                      {done ? <Icon name="check" className="ico-slot-xs" /> : enDigitsToFa(idx + 1)}
                    </span>
                    <span className="step-title">{cleanTitle(m.title)}</span>
                  </button>
                );
              })}
            </div>
          )}
        </aside>

        <article className={`card lesson-card reading-desk-paper ${state.showFullMicro ? "full-scroll-mode reader-full-scroll" : ""} ${isDone ? "is-lesson-done" : ""}`}>
          <div className="reader-progress-track" aria-hidden="true">
            <div
              className="reader-progress-fill"
              style={{
                width: "100%",
                transformOrigin: "right center",
                transform: `scaleX(${Math.max(0, Math.min(1, slideProgressPct / 100)).toFixed(4)})`
              }}
            />
          </div>
          {showTapHint && (
            <div className="reader-hint-bar is-slim" role="note">
              <span>دو بار لمس روی پاراگراف یا ردیف جدول برای ذخیره در Bank</span>
              <button
                type="button"
                className="reader-hint-close"
                aria-label="بستن راهنما"
                onClick={() => {
                  setShowTapHint(false);
                  const code = state.userCode || state.profile?.code || "";
                  if (code) lsSet(`elitemd_tip_doubletap_v1:${code}`, "1");
                  if (state.profile) {
                    state.profile.uiFlags = {
                      ...(state.profile.uiFlags || {}),
                      doubleTapTipDismissed: true
                    };
                    void saveAndSync(state.profile);
                  }
                }}
              >
                <Icon name="close" className="ico-slot-xs" />
              </button>
            </div>
          )}
          <div className={`lesson-header-row ${isPersianContent ? "rtl-head" : ""}`}>
            <div style={{ minWidth: 0, width: "100%" }}>
              <div className="lesson-kicker">
                <img
                  className="inline-sys-ico"
                  src={
                    isCourse
                      ? activeCourseMeta?.art || SECTION_ART.psychiatry
                      : activeBookMeta?.id === "bates"
                        ? activeBookMeta.art
                        : PART_WEB_ICONS[ch.part_id || ""] || "icons/systems/intro.webp"
                  }
                  alt=""
                  width="22"
                  height="22"
                />
                <span>
                  {isCourse
                    ? `${ch.courseTitle || ""} · فصل ${enDigitsToFa(ch.number || 1)}`
                    : `${activeBookMeta?.titleFa || "McGee"} · فصل ${enDigitsToFa(ch.number || 1)}`}
                </span>
              </div>
              <h1 className="lesson-h1">{cleanTitle(micro.title)}</h1>
              {isDone && (
                <div className="lesson-chips">
                  <span style={{ color: "var(--ok-text)", fontWeight: 500 }}>تکمیل شد</span>
                </div>
              )}
            </div>
          </div>

          <div
            ref={scrollWrapRef}
            className="lesson-body-scroll reader-full-scroll"
            onScroll={(e) => {
              const sw = swipeStateRef.current;
              sw.lastScrollAt = Date.now();
              if (!state.showFullMicro) {
                const max = e.currentTarget.scrollHeight - e.currentTarget.clientHeight;
                const nextPct = max > 24 ? Math.min(100, Math.round((e.currentTarget.scrollTop / max) * 100)) : 100;
                setInnerScrollPct((prev) => (Math.abs(prev - nextPct) >= 3 || nextPct === 100 ? nextPct : prev));
              }
              if (
                sw.active &&
                Math.abs(e.currentTarget.scrollTop - sw.startScrollTop) > SWIPE_SCROLL_CANCEL_PX
              ) {
                if (sw.rafId) {
                  window.cancelAnimationFrame(sw.rafId);
                  sw.rafId = 0;
                }
                sw.active = false;
                sw.axis = "y";
                sw.dx = 0;
                if (bodyRef.current) {
                  bodyRef.current.style.transition = "";
                  bodyRef.current.style.transform = "";
                }
              }
            }}
            onTouchStart={(e) => {
              const sw = swipeStateRef.current;
              if (state.showFullMicro || e.touches.length !== 1) {
                sw.active = false;
                return;
              }
              const t = e.touches[0];
              const tgt = e.target as HTMLElement | null;
              if (
                isInEdgeGestureZone(t.clientX, window.innerWidth) ||
                Date.now() - sw.lastScrollAt < SWIPE_POST_SCROLL_COOLDOWN_MS ||
                tgt?.closest?.(".table-wrap, table, pre, code") ||
                hasScrollableHorizontalAncestor(tgt, e.currentTarget)
              ) {
                sw.active = false;
                sw.axis = "";
                sw.dx = 0;
                return;
              }
              if (sw.timer) {
                window.clearTimeout(sw.timer);
                sw.timer = null;
              }
              sw.active = true;
              sw.x = t.clientX;
              sw.y = t.clientY;
              sw.dx = 0;
              sw.startAt = Date.now();
              sw.startScrollTop = e.currentTarget.scrollTop;
              sw.axis = "";
            }}
            onTouchMove={(e) => {
              const sw = swipeStateRef.current;
              const el = bodyRef.current;
              if (state.showFullMicro || !sw.active || !el) return;
              if (e.touches.length !== 1) {
                if (sw.rafId) {
                  window.cancelAnimationFrame(sw.rafId);
                  sw.rafId = 0;
                }
                sw.active = false;
                sw.axis = "";
                sw.dx = 0;
                el.style.transition = "";
                el.style.transform = "";
                return;
              }
              if (Math.abs(e.currentTarget.scrollTop - sw.startScrollTop) > SWIPE_SCROLL_CANCEL_PX) {
                if (sw.rafId) {
                  window.cancelAnimationFrame(sw.rafId);
                  sw.rafId = 0;
                }
                sw.active = false;
                sw.axis = "y";
                sw.dx = 0;
                el.style.transition = "";
                el.style.transform = "";
                return;
              }
              const curDx = e.touches[0].clientX - sw.x;
              const curDy = e.touches[0].clientY - sw.y;
              if (!sw.axis) {
                const decided = decideSwipeAxis(curDx, curDy);
                if (!decided) return;
                sw.axis = decided;
                if (decided === "y") {
                  sw.active = false;
                  return;
                }
                el.style.transition = "none";
              }
              if (sw.axis !== "x") return;
              sw.dx = curDx;
              const canGoNext = sIdx < slides.length - 1;
              const canGoPrev = sIdx > 0 || state.activeMicroIndex > 0;
              const goNextGesture = curDx > 0;
              const resisted = (goNextGesture && !canGoNext) || (!goNextGesture && !canGoPrev) ? curDx * 0.22 : curDx * 0.6;
              sw.pendingTx = Math.round(Math.max(-96, Math.min(96, resisted)));
              if (!sw.rafId) {
                sw.rafId = window.requestAnimationFrame(() => {
                  sw.rafId = 0;
                  if (sw.active && sw.axis === "x" && bodyRef.current) {
                    bodyRef.current.style.transform = `translate3d(${sw.pendingTx}px, 0, 0)`;
                  }
                });
              }
            }}
            onTouchEnd={(e) => {
              const sw = swipeStateRef.current;
              const el = bodyRef.current;
              if (sw.rafId) {
                window.cancelAnimationFrame(sw.rafId);
                sw.rafId = 0;
              }
              const wasActive = sw.active;
              const wasX = wasActive && sw.axis === "x";
              const dx = sw.dx;
              const elapsed = Math.max(1, Date.now() - sw.startAt);
              const scrolled = Math.abs(e.currentTarget.scrollTop - sw.startScrollTop) > SWIPE_SCROLL_CANCEL_PX;
              sw.active = false;
              sw.x = 0;
              sw.y = 0;
              sw.dx = 0;
              sw.axis = "";
              const commit = !state.showFullMicro && wasX && !scrolled && shouldCommitSwipe(dx, elapsed, 64);
              if (el) {
                if (commit) {
                  // Clear inline transition immediately so slide keyframe animation plays cleanly
                  el.style.transition = "";
                  el.style.transform = "";
                } else if (wasX) {
                  el.style.transition = "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)";
                  el.style.transform = "";
                  sw.timer = window.setTimeout(() => {
                    if (bodyRef.current) bodyRef.current.style.transition = "";
                    sw.timer = null;
                  }, 240);
                } else {
                  el.style.transition = "";
                  el.style.transform = "";
                }
              }
              if (commit) {
                if (dx > 0) goNextSlide();
                else goPrev();
              }
            }}
            onTouchCancel={() => {
              const sw = swipeStateRef.current;
              const el = bodyRef.current;
              if (sw.rafId) {
                window.cancelAnimationFrame(sw.rafId);
                sw.rafId = 0;
              }
              sw.active = false;
              sw.x = 0;
              sw.y = 0;
              sw.dx = 0;
              sw.axis = "";
              if (el) {
                el.style.transition = "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)";
                el.style.transform = "";
              }
            }}
          >
            <div
              ref={bodyRef}
              id="lessonBody"
              className={`book-body ${isPersianContent ? "rtl-body" : ""} ${
                state.lastSlideDir === "next"
                  ? "slide-anim-next"
                  : state.lastSlideDir === "prev"
                    ? "slide-anim-prev"
                    : ""
              }`}
            >
              <MarkdownHtml html={html} onChunkDoubleClick={toggleChunkHighlight} />
            </div>

            {showChapterQuizCta && (
              <div className="chapter-end-quiz-bar">
                <button
                  type="button"
                  className="btn btn-chapter-quiz"
                  onClick={() => void openChapterQuiz()}
                >
                  <img src={SECTION_ART.quiz} alt="" width="24" height="24" />
                  <span>
                    سؤالات <bdi dir="ltr">Quiz</bdi> این فصل
                  </span>
                  <bdi dir="ltr" className="chapter-quiz-count">
                    {chapterQCount}
                  </bdi>
                </button>
              </div>
            )}
          </div>

          <div className="reader-thumb-tools">
            <button
              type="button"
              className={`thumb-tool-btn ${hasNote ? "has-data" : ""}`}
              title="یادداشت شخصی"
              aria-label="یادداشت شخصی"
              onClick={() => {
                modalState.noteTarget = {
                  key: micro.id,
                  subtitle: `فصل ${ch.number || 1} · ${cleanTitle(micro.title)}`,
                  initialText: state.profile?.notes?.[micro.id] || ""
                };
                notify();
              }}
            >
              <Icon name="note" />
              <span>یادداشت</span>
            </button>

            <div className="reader-thumb-mid">
              {tocItems.length > 0 && (
                <button
                  type="button"
                  className={`thumb-tool-btn ${tocOpen ? "is-active-mode" : ""}`}
                  title="فهرست سرفصل‌ها (کلید O)"
                  aria-label="فهرست سرفصل‌ها"
                  onClick={() => setTocOpen(true)}
                >
                  <Icon name="toc" className="ico-slot-xs" />
                  <span>سرفصل‌ها</span>
                  <span className="thumb-tool-badge tabular">{enDigitsToFa(tocItems.length)}</span>
                </button>
              )}
              {hasRefs && (
                <button
                  type="button"
                  className="thumb-tool-btn"
                  title="منابع فصل"
                  aria-label="منابع فصل"
                  onClick={openRefs}
                >
                  <Icon name="refs" />
                </button>
              )}
            </div>

            <button
              type="button"
              className={`thumb-tool-btn ${state.showFullMicro ? "is-active-mode" : ""}`}
              title={state.showFullMicro ? "بازگشت به صفحه‌به‌صفحه" : "نمایش یکجا"}
              aria-label={state.showFullMicro ? "بازگشت به صفحه‌به‌صفحه" : "نمایش یکجا"}
              onClick={() => {
                state.lastSlideDir = "";
                const nextFull = !state.showFullMicro;
                state.showFullMicro = nextFull;
                if (!nextFull && typeof window !== "undefined" && window.scrollY > 0) {
                  window.scrollTo({ top: 0, behavior: "auto" });
                }
                hooks.render(false, false);
              }}
            >
              <img className="thumb-tool-art" src="icons/sections/scroll_full.webp" alt="" width="20" height="20" />
              <span>{state.showFullMicro ? "اسلاید" : "یکجا"}</span>
            </button>
          </div>

          <div className={`paged-nav-row ${isChapterEndAny ? "is-chapter-end" : ""}`}>
            <button
              type="button"
              className="btn nav-action-btn btn-prev-red"
              disabled={!canPrev}
              onClick={goPrev}
            >
              قبلی
            </button>

            <div className="paged-center-bar">
              {!state.showFullMicro && slides.length > 1 ? (
                <>
                  <div className="slide-dots">
                    {slides.map((_, idx) => (
                      <button
                        key={idx}
                        type="button"
                        aria-label={`صفحه ${idx + 1} از ${slides.length}`}
                        aria-current={idx === sIdx ? "step" : undefined}
                        className={`slide-step-dot ${idx < sIdx ? "visited" : ""} ${idx === sIdx ? "active" : ""}`}
                        title={`صفحه ${idx + 1}`}
                        onClick={() => {
                          setActiveMicro(state.activeMicroIndex, idx);
                          void saveAndSync(state.profile);
                          hooks.render(true, false);
                        }}
                      />
                    ))}
                  </div>
                  <div className="slide-count-lbl tabular">
                    {enDigitsToFa(`${sIdx + 1} از ${slides.length}`)}
                  </div>
                </>
              ) : (
                <div className="slide-count-lbl tabular">
                  {state.showFullMicro ? "نمای کامل" : "۱ از ۱"}
                </div>
              )}
            </div>

            {!state.showFullMicro && !isLastSlide ? (
              <button
                type="button"
                className="btn nav-action-btn btn-next-green"
                onClick={goNextSlide}
              >
                بعدی
              </button>
            ) : isChapterEndAny ? (
              <div className="reader-end-actions">
                {hasNextChapter && (
                  <button
                    type="button"
                    className="btn nav-action-btn btn-next-green btn-nav-compact"
                    title={nextCourseChapter ? `فصل ${nextCourseChapter.number}: ${cleanTitle(nextCourseChapter.titleFa)}` : "فصل بعدی"}
                    onClick={() => void goNextChapter()}
                  >
                    فصل بعدی
                  </button>
                )}
                <button
                  type="button"
                  className="btn nav-action-btn btn-nav-list btn-nav-compact"
                  onClick={() => void goChapterList()}
                >
                  فهرست
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="btn nav-action-btn btn-next-green"
                onClick={() => {
                  if (!isDone) markMicroCompleteIfNeeded();
                  void advanceToNextLesson();
                }}
              >
                بعدی
              </button>
            )}
          </div>
        </article>
      </div>
      {state.showFullMicro && showBackTop && (
        <button
          type="button"
          className="btn btn-primary btn-sm reader-back-top"
          aria-label="بازگشت به بالا"
          onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
        >
          بالا ↑
        </button>
      )}
      <ReaderTocSheet
        open={tocOpen}
        items={tocItems}
        currentSlideIdx={sIdx}
        showFull={state.showFullMicro}
        lessonTitle={micro.title}
        onClose={() => setTocOpen(false)}
        onJump={jumpToTocHeading}
      />
    </>
  );
}
