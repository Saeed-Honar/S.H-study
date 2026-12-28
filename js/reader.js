/* Reader: full-viewport slide deck, mobile lock, double-tap highlight & controls */
import { AVAILABLE_COURSES, PART_WEB_ICONS, PUZZLES_COMPLETE, SECTION_ART } from "./constants.js";
import { hooks, state } from "./state.js";
import { saveAndSync } from "./storage.js";
import { renderMarkdown, stripDecorativeChapterBanner } from "./markdown.js";
import { findNextChapterId, fetchCourseQuestions, getActiveBookMeta, openBookChapter, openCourseUnit, setActiveMicro, showScreenLoader } from "./loader.js";
import { Ico, cleanTitle, escapeHtml, hasPersian, normalizeForMatch, recordDailyActivity, scoreTextMatch, showToast, touchStreak } from "./utils.js";

/* 7. Full-Viewport Reader (pinned bottom red/green buttons & true mobile zero-page-scroll!) */
export function renderReader() {
  const ch = state.activeChapter;
  const micro = ch.micro_lessons[state.activeMicroIndex];
  const p = state.profile;
  const chDone = ch.micro_lessons.filter((m) => p.completed?.[m.id]).length;
  const isDone = Boolean(p.completed?.[micro.id]);
  const hasNote = Boolean((p.notes?.[micro.id] || "").trim());
  const isCourse = state.activeSourceType === "course";
  const activeBookMeta = !isCourse ? getActiveBookMeta(ch.bookId || state.activeBookId || "mcgee") : null;
  const activeCourseMeta = isCourse ? AVAILABLE_COURSES.find((c) => c.id === ch.courseId) : null;

  const slides = state.activeSlides.length ? state.activeSlides : [micro.markdown];
  const sIdx = Math.max(0, Math.min(state.activeSlideIndex, slides.length - 1));
  const isLastSlide = sIdx >= slides.length - 1;
  const cleanFullMd = isCourse ? (micro.markdown || "") : stripDecorativeChapterBanner(micro.markdown, state.activeMicroIndex === 0);
  const contentToRender = state.showFullMicro ? cleanFullMd : slides[sIdx];
  const isPersianContent = ch.lang === "fa" || hasPersian(contentToRender) || hasPersian(micro.title);
  const chunkPrefix = state.showFullMicro ? `${micro.id}_full` : `${micro.id}_s${sIdx + 1}`;
  const chDisplayTitle = cleanTitle(ch.title_fa || ch.title);
  const canPrev = (!state.showFullMicro && sIdx > 0) || state.activeMicroIndex > 0;
  const isLastMicro = state.activeMicroIndex === ch.micro_lessons.length - 1;
  const isChapterEnd = isCourse && isLastMicro && (state.showFullMicro || isLastSlide);
  const cachedQBundle = isCourse ? state.courseQuestionsCache.get(ch.courseId) : null;
  const chapterQCount = isCourse
    ? (cachedQBundle
        ? (cachedQBundle.questions || []).filter((q) => q.chapter_id === ch.unit_id).length
        : (ch.question_count || 0))
    : 0;
  const showChapterQuizCta = isChapterEnd && chapterQCount > 0;

  return `
    <div class="reader-top-strip">
      <div style="display:flex;gap:8px;flex-wrap:wrap;">
        <button type="button" class="btn btn-sm" id="btnBackHub">
          <span class="ico-slot-xs" aria-hidden="true">${Ico("hub")}</span>
          <span>خانه</span>
        </button>
        ${isCourse ? `
          <button type="button" class="btn btn-sm" id="btnBackCourseList">
            <span>فهرست فصل</span>
          </button>
          <button type="button" class="btn btn-sm" id="btnSwitchReaderMode">
            <span dir="ltr">${state.activeLessonMode === "micro" ? "Deep" : "Flash"}</span>
          </button>
        ` : `
          <button type="button" class="btn btn-sm" id="btnBackRoadmap">
            <span dir="ltr">${escapeHtml(activeBookMeta?.titleFa || "McGee")}</span>
          </button>
        `}
      </div>
      <div class="pill-sm"><bdi dir="ltr">${chDone}/${ch.micro_lessons.length}</bdi></div>
    </div>

    <div class="reader-layout">
      <aside class="card stepper-panel">
        <button type="button" class="stepper-toggle-head" id="btnToggleStepper" style="width:100%;background:transparent;border:none;padding:0;text-align:start;">
          <span style="font-weight:600;font-size:13px;color:var(--text-bright);">
            مبحث <bdi dir="ltr">${micro.index}/${ch.micro_lessons.length}</bdi>
          </span>
          <span class="ico-slot-xs" style="color:var(--text-muted);" aria-hidden="true">${window.innerWidth > 1024 ? "" : Ico(state.mobileStepperOpen ? "chevronUp" : "chevronDown")}</span>
        </button>
        <div class="progress-bar-wrap" style="height:4px;margin-top:7px;">
          <div class="progress-bar-fill" style="width:${Math.round((chDone / ch.micro_lessons.length) * 100)}%"></div>
        </div>
        ${(window.innerWidth > 1024 || state.mobileStepperOpen) ? `
          <div class="stepper-list">
            ${ch.micro_lessons.map((m, idx) => {
              const done = Boolean(p.completed?.[m.id]);
              return `
                <button type="button" class="step-item ${hasPersian(m.title) ? "rtl-step" : ""} ${idx === state.activeMicroIndex ? "active" : ""} ${done ? "done" : ""}" data-step-idx="${idx}">
                  <span class="step-status">${done ? `<span class="ico-slot-xs" aria-hidden="true">${Ico("check")}</span>` : idx + 1}</span>
                  <span class="step-title">${escapeHtml(cleanTitle(m.title))}</span>
                </button>
              `;
            }).join("")}
          </div>
        ` : ""}
      </aside>

      <article class="card lesson-card ${state.showFullMicro ? "full-scroll-mode" : ""}">
        <div class="lesson-header-row ${isPersianContent ? "rtl-head" : ""}">
          <div style="min-width:0;width:100%;">
            <div class="lesson-kicker">
              ${isCourse
                ? `<img class="inline-sys-ico" src="${activeCourseMeta?.art || SECTION_ART.psychiatry}" alt="" width="22" height="22" />`
                : `<img class="inline-sys-ico" src="${activeBookMeta?.id === "bates" ? activeBookMeta.art : (PART_WEB_ICONS[ch.part_id] || "icons/systems/intro.webp")}" alt="" width="22" height="22" />`
              }
              <span>${isCourse ? `${escapeHtml(ch.courseTitle)} · فصل ${ch.number}` : `${escapeHtml(activeBookMeta?.titleFa || "McGee")} · فصل ${ch.number}`}</span>
            </div>
            <h1 class="lesson-h1">${escapeHtml(cleanTitle(micro.title))}</h1>
            ${isDone ? `<div class="lesson-chips"><span style="color:var(--ok-text);font-weight:500;">تکمیل شد</span></div>` : ""}
          </div>
        </div>

        <div class="lesson-body-scroll">
          <div class="book-body ${isPersianContent ? "rtl-body" : ""} ${state.lastSlideDir === "next" ? "slide-anim-next" : (state.lastSlideDir === "prev" ? "slide-anim-prev" : "")}" id="lessonBody">
            ${renderMarkdown(contentToRender, chunkPrefix, true)}
          </div>
          ${showChapterQuizCta ? `
            <div class="chapter-end-quiz-bar">
              <button type="button" class="btn btn-chapter-quiz" id="btnGoChapterQuiz">
                <img src="${SECTION_ART.quiz}" alt="" width="24" height="24" />
                <span>سؤالات <bdi dir="ltr">Quiz</bdi> این فصل</span>
                <bdi dir="ltr" class="chapter-quiz-count">${chapterQCount}</bdi>
              </button>
            </div>
          ` : ""}
        </div>

        <div class="reader-thumb-tools">
          <button type="button" class="thumb-tool-btn ${hasNote ? "has-data" : ""}" id="btnOpenNote" title="یادداشت شخصی" aria-label="یادداشت شخصی">
            <span class="ico-slot-sm" aria-hidden="true">${Ico("note")}</span>
            <span>یادداشت</span>
          </button>

          ${ch.references_md ? `
            <button type="button" class="thumb-tool-btn" id="btnOpenRefs" title="منابع فصل" aria-label="منابع فصل">
              <span class="ico-slot-sm" aria-hidden="true">${Ico("refs")}</span>
            </button>
          ` : `<span></span>`}

          <button type="button" class="thumb-tool-btn ${state.showFullMicro ? "is-active-mode" : ""}" id="btnToggleFullMicro" title="${state.showFullMicro ? "بازگشت به صفحه‌به‌صفحه" : "نمایش یکجا"}" aria-label="${state.showFullMicro ? "بازگشت به صفحه‌به‌صفحه" : "نمایش یکجا"}">
            <img class="thumb-tool-art" src="icons/sections/scroll_full.webp" alt="" width="20" height="20" />
            <span>${state.showFullMicro ? "اسلاید" : "یکجا"}</span>
          </button>
        </div>

        <div class="paged-nav-row">
          <button type="button" class="btn nav-action-btn btn-prev-red" id="btnSlidePrev" ${canPrev ? "" : "disabled"}>قبلی</button>

          <div class="paged-center-bar">
            ${!state.showFullMicro && slides.length > 1 ? `
              <div class="slide-dots">
                ${slides.map((_, idx) => `<span class="slide-step-dot ${idx < sIdx ? "visited" : ""} ${idx === sIdx ? "active" : ""}" data-jump-slide="${idx}" title="صفحه ${idx + 1}"></span>`).join("")}
              </div>
              <div class="slide-count-lbl"><bdi dir="ltr">${sIdx + 1} / ${slides.length}</bdi></div>
            ` : `<div class="slide-count-lbl">${state.showFullMicro ? "نمای کامل" : `<bdi dir="ltr">1 / 1</bdi>`}</div>`}
          </div>

          ${!state.showFullMicro && !isLastSlide ? `
            <button type="button" class="btn nav-action-btn btn-next-green" id="btnSlideNext">بعدی</button>
          ` : (isDone ? `
            <button type="button" class="btn nav-action-btn btn-next-green" id="btnNextLesson">بعدی</button>
          ` : `
            <button type="button" class="btn nav-action-btn btn-next-green" id="btnCompleteMicro">بعدی</button>
          `)}
        </div>
      </article>
    </div>
  `;
}


export function bindReaderEvents() {
  document.getElementById("btnBackHub").onclick = () => { state.view = "hub"; hooks.render(true, true); };
  const backRm = document.getElementById("btnBackRoadmap");
  if (backRm) backRm.onclick = () => { state.view = "roadmap"; hooks.render(true, true); };
  const backCourse = document.getElementById("btnBackCourseList");
  if (backCourse) {
    backCourse.onclick = () => {
      state.selectedCourseId = state.activeCourseId;
      state.view = state.activeLessonMode === "micro" ? "micro" : "comprehensive";
      hooks.render(true, true);
    };
  }
  const switchMode = document.getElementById("btnSwitchReaderMode");
  if (switchMode) {
    switchMode.onclick = () => {
      const nextMode = state.activeLessonMode === "micro" ? "comprehensive" : "micro";
      openCourseUnit(state.activeCourseId, state.activeChapter.unit_id, nextMode, state.activeMicroIndex, 0, true);
    };
  }

  const toggleStepperBtn = document.getElementById("btnToggleStepper");
  if (toggleStepperBtn && window.innerWidth <= 1024) {
    toggleStepperBtn.onclick = () => { state.mobileStepperOpen = !state.mobileStepperOpen; hooks.render(false, false); };
  }
  document.querySelectorAll("[data-step-idx]").forEach((btn) => {
    btn.onclick = () => {
      if (window.innerWidth <= 1024) state.mobileStepperOpen = false;
      setActiveMicro(Number(btn.dataset.stepIdx), 0);
      saveAndSync(state.profile);
      hooks.render(true, true);
    };
  });
  document.querySelectorAll("[data-jump-slide]").forEach((dot) => {
    dot.onclick = () => {
      state.activeSlideIndex = Number(dot.dataset.jumpSlide);
      setActiveMicro(state.activeMicroIndex, state.activeSlideIndex);
      saveAndSync(state.profile);
      hooks.render(true, false);
    };
  });
  document.getElementById("btnToggleFullMicro").onclick = () => {
    state.lastSlideDir = "";
    state.showFullMicro = !state.showFullMicro;
    hooks.render(false, false);
  };

  const ch = state.activeChapter;
  const micro = ch.micro_lessons[state.activeMicroIndex];
  document.getElementById("btnOpenNote").onclick = () => {
    document.getElementById("noteModalSubtitle").textContent = `فصل ${ch.number} · ${cleanTitle(micro.title)}`;
    document.getElementById("modalNoteInput").value = state.profile.notes?.[micro.id] || "";
    document.getElementById("noteModal").classList.add("open");
  };
  const btnRefs = document.getElementById("btnOpenRefs");
  if (btnRefs) {
    btnRefs.onclick = () => {
      document.getElementById("refsModalBody").innerHTML = renderMarkdown(ch.references_md);
      document.getElementById("refsModal").classList.add("open");
    };
  }

  // Lock selection/copy/right-click & allow only double-click / double-tap highlight
  const lessonBody = document.getElementById("lessonBody");
  if (lessonBody) {
    // Scroll directly to the element containing the searched query or quiz concept & pulse highlight it
    const pendingJump = state.pendingSearchJump;
    if (pendingJump && (pendingJump.query || pendingJump.mode === "quiz")) {
      state.pendingSearchJump = null;
      if (Date.now() - (pendingJump.ts || 0) <= 15000) {
        let target = null;
        if (pendingJump.mode === "quiz") {
          const candidates = [...lessonBody.querySelectorAll("h2, h3, h4, .info-chunk, td, th, li, p, blockquote")];
          let bestScore = 0;
          for (const el of candidates) {
            const tag = el.tagName;
            const isHeading = tag === "H2" || tag === "H3" || tag === "H4";
            const text = el.textContent || "";
            if (!text.trim()) continue;
            let sc = scoreTextMatch(text, pendingJump, { isHeading });
            if (sc > 0 && el.classList.contains("info-chunk") && text.length <= 280) {
              sc += 8;
            }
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
            const candidates = [...lessonBody.querySelectorAll(".info-chunk, h2, h3, h4, td, th, li, p, blockquote")];
            target = candidates.find((el) => normalizeForMatch(el.textContent).includes(qNorm));
            if (!target && tokens.length > 1) {
              target = candidates.find((el) => {
                const t = normalizeForMatch(el.textContent);
                return tokens.every((tk) => t.includes(tk));
              });
            }
            if (!target) {
              let bestCount = 0;
              for (const el of candidates) {
                const t = normalizeForMatch(el.textContent);
                const cnt = tokens.reduce((s, tk) => s + (t.includes(tk) ? 1 : 0), 0);
                if (cnt > bestCount) { bestCount = cnt; target = el; }
              }
            }
          }
        }
        if (target) {
          requestAnimationFrame(() => {
            requestAnimationFrame(() => {
              target.scrollIntoView({ behavior: "smooth", block: "center" });
              target.classList.add("is-search-hit");
              setTimeout(() => target.classList.remove("is-search-hit"), 2800);
            });
          });
        }
      }
    }
    const toggleChunkHighlight = async (chunkEl) => {
      if (!chunkEl) return;
      const sel = window.getSelection();
      if (sel) sel.removeAllRanges();
      const cid = chunkEl.dataset.chunkId;
      const cText = chunkEl.dataset.chunkText || chunkEl.textContent.trim();
      if (state.profile.savedChunks[cid]) {
        delete state.profile.savedChunks[cid];
        state.profile.deletedChunks[cid] = Date.now();
        chunkEl.classList.remove("saved");
        showToast("از Bank حذف شد");
      } else {
        delete state.profile.deletedChunks[cid];
        state.profile.savedChunks[cid] = {
          id: cid,
          text: cText,
          sourceType: state.activeSourceType,
          bookId: state.activeSourceType === "course" ? null : (ch.bookId || state.activeBookId || "mcgee"),
          courseId: ch.courseId || null,
          unitId: ch.unit_id || null,
          lessonMode: ch.lessonMode || null,
          rawLessonId: micro.raw_lesson_id || null,
          partId: ch.part_id,
          partTitle: ch.part_title_fa || ch.part_title,
          chapterId: ch.id,
          chapterNum: ch.number,
          chapterTitle: ch.title_fa || ch.title,
          microId: micro.id,
          microTitle: micro.title,
          slideIdx: state.activeSlideIndex,
          savedAt: Date.now()
        };
        chunkEl.classList.add("saved");
        showToast("در Bank ذخیره شد");
      }
      await saveAndSync(state.profile);
    };

    ["copy", "cut", "contextmenu", "selectstart"].forEach((evt) => {
      lessonBody.addEventListener(evt, (e) => e.preventDefault());
    });
    lessonBody.ondblclick = (e) => {
      const chunkEl = e.target.closest(".info-chunk");
      if (chunkEl) toggleChunkHighlight(chunkEl);
    };
    let lastTapTime = 0;
    let lastTapCid = "";
    lessonBody.addEventListener("touchstart", (e) => {
      if (e.target.closest(".figure-frame, img")) return;
      const chunkEl = e.target.closest(".info-chunk");
      if (!chunkEl) return;
      const now = Date.now();
      const cid = chunkEl.dataset.chunkId;
      if (cid === lastTapCid && now - lastTapTime < 360) {
        e.preventDefault();
        const sel = window.getSelection();
        if (sel) sel.removeAllRanges();
        lastTapTime = 0;
        lastTapCid = "";
        toggleChunkHighlight(chunkEl);
      } else {
        lastTapTime = now;
        lastTapCid = cid;
      }
    }, { passive: false });
  }

  document.getElementById("btnSlidePrev").onclick = () => {
    if (!state.showFullMicro && state.activeSlideIndex > 0) {
      state.lastSlideDir = "prev";
      state.activeSlideIndex--;
      setActiveMicro(state.activeMicroIndex, state.activeSlideIndex);
      saveAndSync(state.profile);
      hooks.render(false, false);
    } else if (state.activeMicroIndex > 0) {
      state.lastSlideDir = "prev";
      setActiveMicro(state.activeMicroIndex - 1, 0);
      saveAndSync(state.profile);
      hooks.render(true, true);
    }
  };
  const btnSlideNext = document.getElementById("btnSlideNext");
  if (btnSlideNext) {
    btnSlideNext.onclick = () => {
      if (state.activeSlideIndex < state.activeSlides.length - 1) {
        state.lastSlideDir = "next";
        state.activeSlideIndex++;
        setActiveMicro(state.activeMicroIndex, state.activeSlideIndex);
        saveAndSync(state.profile);
        hooks.render(false, false);
      }
    };
  }

  // Smooth 1:1 horizontal touch swipe between slides on phone/tablet (ignores tables & vertical scroll)
  const scrollWrap = document.querySelector(".lesson-body-scroll");
  if (scrollWrap && lessonBody && !state.showFullMicro) {
    let sx = 0, sy = 0, dx = 0, tracking = false, axisLocked = "";
    const resetDrag = () => {
      tracking = false;
      axisLocked = "";
      dx = 0;
      lessonBody.style.transition = "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)";
      lessonBody.style.transform = "";
      setTimeout(() => { if (lessonBody) lessonBody.style.transition = ""; }, 240);
    };
    scrollWrap.addEventListener("touchstart", (e) => {
      if (e.touches.length !== 1 || e.target.closest(".table-wrap, pre, code")) return;
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
      dx = 0;
      axisLocked = "";
      tracking = true;
    }, { passive: true });
    scrollWrap.addEventListener("touchmove", (e) => {
      if (!tracking || e.touches.length !== 1) return;
      const curDx = e.touches[0].clientX - sx;
      const curDy = e.touches[0].clientY - sy;
      if (!axisLocked) {
        if (Math.abs(curDx) < 14 && Math.abs(curDy) < 14) return;
        if (Math.abs(curDy) >= Math.abs(curDx)) {
          axisLocked = "y";
          tracking = false;
          return;
        }
        if (Math.abs(curDx) > Math.abs(curDy) * 1.65) {
          axisLocked = "x";
          lessonBody.style.transition = "none";
        } else {
          return;
        }
      }
      dx = curDx;
      const canGoNext = state.activeSlideIndex < state.activeSlides.length - 1;
      const canGoPrev = state.activeSlideIndex > 0 || state.activeMicroIndex > 0;
      const goNextGesture = dx > 0; // RTL: swipe right advances, swipe left goes back
      const resisted = (goNextGesture && !canGoNext) || (!goNextGesture && !canGoPrev) ? dx * 0.22 : dx * 0.6;
      lessonBody.style.transform = `translate3d(${Math.round(Math.max(-96, Math.min(96, resisted)))}px, 0, 0)`;
    }, { passive: true });
    scrollWrap.addEventListener("touchend", () => {
      if (!tracking) return;
      const delta = dx;
      const threshold = 58;
      if (axisLocked === "x" && Math.abs(delta) >= threshold) {
        const goNext = delta > 0;
        if (goNext && state.activeSlideIndex < state.activeSlides.length - 1) {
          state.lastSlideDir = "next";
          state.activeSlideIndex++;
          setActiveMicro(state.activeMicroIndex, state.activeSlideIndex);
          saveAndSync(state.profile);
          hooks.render(false, false);
          return;
        }
        if (!goNext) {
          if (state.activeSlideIndex > 0) {
            state.lastSlideDir = "prev";
            state.activeSlideIndex--;
            setActiveMicro(state.activeMicroIndex, state.activeSlideIndex);
            saveAndSync(state.profile);
            hooks.render(false, false);
            return;
          }
          if (state.activeMicroIndex > 0) {
            state.lastSlideDir = "prev";
            setActiveMicro(state.activeMicroIndex - 1, 0);
            saveAndSync(state.profile);
            hooks.render(true, true);
            return;
          }
        }
      }
      resetDrag();
    }, { passive: true });
    scrollWrap.addEventListener("touchcancel", resetDrag, { passive: true });
  }

  const advanceToNextLesson = async () => {
    if (state.activeMicroIndex < ch.micro_lessons.length - 1) {
      setActiveMicro(state.activeMicroIndex + 1, 0);
      await saveAndSync(state.profile);
      hooks.render(true, true);
    } else if (state.activeSourceType === "course") {
      state.selectedCourseId = state.activeCourseId;
      state.view = state.activeLessonMode === "micro" ? "micro" : "comprehensive";
      hooks.render(true, true);
    } else {
      const targetBookId = ch.bookId || state.activeBookId || "mcgee";
      const nextChId = findNextChapterId(ch.id, targetBookId);
      if (nextChId) await openBookChapter(targetBookId, nextChId, 0, 0, true);
      else { state.view = "roadmap"; hooks.render(true, true); }
    }
  };

  document.querySelectorAll("#lessonBody .table-wrap").forEach((wrap) => {
    requestAnimationFrame(() => {
      if (wrap.scrollWidth > wrap.clientWidth + 4 && !wrap.previousElementSibling?.classList.contains("table-scroll-hint")) {
        const hint = document.createElement("div");
        hint.className = "table-scroll-hint";
        hint.textContent = "برای دیدن ادامه جدول به کنار بکشید";
        wrap.parentNode.insertBefore(hint, wrap);
        wrap.dataset.scrollable = "true";
      }
    });
  });

  const markMicroCompleteIfNeeded = () => {
    touchStreak();
    if (!state.profile.completed[micro.id]) {
      state.profile.completed[micro.id] = Date.now();
      state.profile.puzzles = (state.profile.puzzles || 0) + PUZZLES_COMPLETE;
      recordDailyActivity(state.profile, { lessons: 1, puzzles: PUZZLES_COMPLETE });
      showToast(`+${PUZZLES_COMPLETE} امتیاز`);
    }
    if (ch.micro_lessons.every((m) => state.profile.completed[m.id])) showToast("فصل تکمیل شد");
  };

  const btnGoChapterQuiz = document.getElementById("btnGoChapterQuiz");
  if (btnGoChapterQuiz) {
    btnGoChapterQuiz.onclick = async () => {
      markMicroCompleteIfNeeded();
      await saveAndSync(state.profile);
      const cached = state.courseQuestionsCache.get(ch.courseId);
      if (!cached) showScreenLoader("در حال آماده‌سازی تست‌های فصل...");
      const qBundle = cached || await fetchCourseQuestions(ch.courseId);
      if (!qBundle) {
        showToast("خطا در بارگذاری تست‌ها");
        hooks.render(false, false);
        return;
      }
      state.selectedQuizCourseId = ch.courseId;
      state.quizMode = "chapter";
      state.quizChapterId = ch.unit_id;
      state.quizIndex = 0;
      state.quizPaletteOpen = false;
      state.quizShowMeta = false;
      state.quizCurrentPick = null;
      state.view = "quiz";
      hooks.render(true, true);
    };
  }

  const btnComplete = document.getElementById("btnCompleteMicro");
  if (btnComplete) {
    btnComplete.onclick = async () => {
      markMicroCompleteIfNeeded();
      await advanceToNextLesson();
    };
  }
  const btnNextLesson = document.getElementById("btnNextLesson");
  if (btnNextLesson) btnNextLesson.onclick = advanceToNextLesson;
}

