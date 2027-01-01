import { useEffect, useMemo, useState } from "react";
import { AVAILABLE_COURSES, PRACTICE_RESOURCES } from "../core/constants";
import { ensureAllBookIndexes, ensureAllCourseIndexes, getActiveBookIndex } from "../core/loader";
import { hooks, state, syncMeta } from "../core/store";
import { getSyncStatusSummary } from "../core/sync";
import { toFaDigits } from "../core/quizLogic";
import {
  dateKey,
  dateKeyFromOffset,
  formatStudyDurationFa,
  getDayLog,
  getDynamicChartMax,
  getTodayMinutes,
  getTodayScore,
  toJalaliParts,
  todayKey
} from "../core/utils";
import { Icon } from "../components/Icon";

interface Bucket {
  key: string;
  tick: string;
  tickSub: string;
  title: string;
  puzzles: number;
  minutes: number;
  questions: number;
  lessons: number;
  isCurrent: boolean;
}

function buildBuckets(range: "daily" | "weekly" | "monthly"): Bucket[] {
  const p = state.profile;
  if (range === "daily") {
    const out: Bucket[] = [];
    for (let ago = 13; ago >= 0; ago -= 1) {
      const k = dateKeyFromOffset(ago);
      const j = toJalaliParts(k);
      out.push({
        key: k,
        tick: String(j.day),
        tickSub: ago === 0 ? "امروز" : j.weekdayShort,
        title: j.fullLabel,
        isCurrent: ago === 0,
        ...getDayLog(p, k)
      });
    }
    return out;
  }
  if (range === "weekly") {
    const today = new Date();
    today.setHours(12, 0, 0, 0);
    const offsetToSat = (today.getDay() + 1) % 7;
    const curStart = new Date(today);
    curStart.setDate(today.getDate() - offsetToSat);
    const out: Bucket[] = [];
    for (let w = 7; w >= 0; w -= 1) {
      const start = new Date(curStart);
      start.setDate(curStart.getDate() - w * 7);
      let puzzles = 0;
      let minutes = 0;
      let questions = 0;
      let lessons = 0;
      for (let i = 0; i < 7; i += 1) {
        const d = new Date(start);
        d.setDate(start.getDate() + i);
        const log = getDayLog(p, dateKey(d));
        puzzles += log.puzzles;
        minutes += log.minutes;
        questions += log.questions;
        lessons += log.lessons;
      }
      const js = toJalaliParts(start);
      out.push({
        key: `w_${dateKey(start)}`,
        tick: String(js.day),
        tickSub: w === 0 ? "این هفته" : js.monthName,
        title: `هفته ${js.shortLabel}`,
        isCurrent: w === 0,
        puzzles,
        minutes,
        questions,
        lessons
      });
    }
    return out;
  }
  const byMonth = new Map<string, Bucket>();
  const todayJ = toJalaliParts(todayKey());
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  for (let ago = 0; ago < 200; ago += 1) {
    const cur = new Date(d);
    cur.setDate(d.getDate() - ago);
    const j = toJalaliParts(cur);
    const mk = `${j.year}-${String(j.month).padStart(2, "0")}`;
    let b = byMonth.get(mk);
    if (!b) {
      if (byMonth.size >= 6) continue;
      b = {
        key: `m_${mk}`,
        tick: j.monthName,
        tickSub: String(j.year),
        title: `${j.monthName} ${j.year}`,
        isCurrent: j.year === todayJ.year && j.month === todayJ.month,
        puzzles: 0,
        minutes: 0,
        questions: 0,
        lessons: 0
      };
      byMonth.set(mk, b);
    }
    const log = getDayLog(p, dateKey(cur));
    b.puzzles += log.puzzles;
    b.minutes += log.minutes;
    b.questions += log.questions;
    b.lessons += log.lessons;
  }
  return [...byMonth.values()].reverse();
}

export default function ProfileView() {
  const [, forceTick] = useState(0);

  useEffect(() => {
    void Promise.all([ensureAllCourseIndexes(), ensureAllBookIndexes()]).then(() =>
      forceTick((n) => n + 1)
    );
  }, []);

  const p = state.profile;
  const qaMap = p?.quizAnswers;
  const qaCount = useMemo(() => (qaMap ? Object.keys(qaMap).length : 0), [qaMap, p?.updatedAt]);
  const answeredByCourse = useMemo(() => {
    const out: Record<string, number> = {};
    const prefixPairs = AVAILABLE_COURSES.map((c) => [c.id, c.qPrefix] as const);
    for (let i = 0; i < prefixPairs.length; i += 1) out[prefixPairs[i][0]] = 0;
    if (!qaMap) return out;
    for (const qid in qaMap) {
      if (typeof qaMap[qid]?.selectedIndex !== "number") continue;
      for (let i = 0; i < prefixPairs.length; i += 1) {
        if (qid.startsWith(prefixPairs[i][1])) {
          out[prefixPairs[i][0]] += 1;
          break;
        }
      }
    }
    return out;
  }, [qaMap, qaCount]);

  const buckets = useMemo(
    () => buildBuckets(state.profileChartRange),
    [state.profileChartRange, p?.dailyLog, p?.updatedAt]
  );

  if (!p) return null;

  const displayName = p.displayName || p.code;
  const initial = displayName.trim().slice(0, 1).toUpperCase() || "S";
  const todayScore = getTodayScore(p);
  const todayMins = getTodayMinutes(p);
  const totalMins = Number(p.totalMinutes) || 0;
  const totalScore = Number(p.puzzles) || 0;
  const streak = p.streak?.count || 0;

  const metric = state.profileChartMetric;
  const values = buckets.map((b) => (metric === "minutes" ? b.minutes : b.puzzles));
  const maxVal = getDynamicChartMax(Math.max(0, ...values), metric === "minutes");
  const selected =
    buckets.find((b) => b.key === state.profileSelectedDay) || buckets[buckets.length - 1];

  return (
    <>
      <div className="breadcrumb-row">
        <button
          type="button"
          className="crumb-btn"
          onClick={() => {
            state.view = "hub";
            hooks.render(true, true);
          }}
        >
          صفحه اصلی
        </button>
        <span>/</span>
        <span className="crumb-current">پروفایل</span>
      </div>

      <div className="view-header-bar">
        <div className="view-header-start">
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => {
              state.view = "hub";
              hooks.render(true, true);
            }}
          >
            <Icon name="arrowRight" className="ico-slot-xs" />
            <span>بازگشت</span>
          </button>
          <h1 className="view-title">پروفایل</h1>
        </div>
      </div>

      <section className="card profile-hero-card">
        <div className="profile-hero-head">
          <div className="profile-avatar-ring" aria-hidden="true">
            <span className="profile-avatar-inner">{initial}</span>
          </div>
          <div className="profile-identity">
            <div className="profile-display-name"><bdi dir="auto">{displayName}</bdi></div>
            <div className="profile-meta-line">
              <span className="profile-meta-item">
                <Icon name="calendar" className="ico-slot-xs" />
                <span>{toFaDigits(toJalaliParts().fullLabel)}</span>
              </span>
              <span className="profile-meta-item">
                <span className={`sync-dot-inline ${syncMeta.isOffline ? "offline" : syncMeta.state}`} aria-hidden="true" />
                <span>{getSyncStatusSummary()}</span>
              </span>
            </div>
          </div>
        </div>

        <div className="profile-kpi-grid">
          <div className="profile-kpi-tile is-score">
            <span className="profile-kpi-ico is-art" aria-hidden="true">
              <img src="icons/sections/score_diamond.svg?v=84" alt="" width="24" height="24" />
            </span>
            <div className="profile-kpi-copy">
              <span className="profile-kpi-label">امتیاز امروز</span>
              <strong className="profile-kpi-val tabular">
                {toFaDigits(todayScore)}
              </strong>
            </div>
          </div>

          <div className="profile-kpi-tile is-total-score">
            <span className="profile-kpi-ico is-crystal" aria-hidden="true">
              <Icon name="crystal" className="ico-slot-sm" />
            </span>
            <div className="profile-kpi-copy">
              <span className="profile-kpi-label">امتیاز کل</span>
              <strong className="profile-kpi-val tabular">
                {toFaDigits(totalScore)}
              </strong>
            </div>
          </div>

          <div className="profile-kpi-tile is-time">
            <span className="profile-kpi-ico is-accent" aria-hidden="true">
              <Icon name="timer" className="ico-slot-sm" />
            </span>
            <div className="profile-kpi-copy">
              <span className="profile-kpi-label">مطالعه امروز</span>
              <strong className="profile-kpi-val tabular">
                {formatStudyDurationFa(todayMins, true)}
              </strong>
            </div>
          </div>

          <div className="profile-kpi-tile is-total-time">
            <span className="profile-kpi-ico is-teal" aria-hidden="true">
              <Icon name="pulseDoc" className="ico-slot-sm" />
            </span>
            <div className="profile-kpi-copy">
              <span className="profile-kpi-label">مطالعه کل</span>
              <strong className="profile-kpi-val tabular">
                {formatStudyDurationFa(totalMins, true)}
              </strong>
            </div>
          </div>

          <div className={`profile-streak-banner ${streak > 0 ? "is-active" : ""}`}>
            <div className="profile-streak-start">
              <span className="profile-streak-ico" aria-hidden="true">
                <img src="icons/sections/streak_pulse.svg?v=84" alt="" width="28" height="28" />
              </span>
              <div className="profile-streak-copy">
                <span className="profile-streak-title">روزهای پیوسته مطالعه</span>
                <span className="profile-streak-sub">
                  {streak > 0 ? "پیوستگی مطالعه فعال است" : "امروز برای شروع پیوستگی مطالعه کنید"}
                </span>
              </div>
            </div>
            <div className="profile-streak-count tabular">
              <span>{toFaDigits(streak)}</span>
              <span className="profile-streak-unit">روز</span>
            </div>
          </div>
        </div>
      </section>

      <section className="card profile-chart-card">
        <div className="profile-chart-head">
          <h2 className="profile-sec-title">
            <span className="profile-sec-ico" aria-hidden="true">
              <Icon name="yieldChart" className="ico-slot-sm" />
            </span>
            <span>چارت پیشرفت</span>
          </h2>
          <div className="profile-chart-controls">
            <div className="segmented-ctrl profile-seg-metric" role="group" aria-label="معیار نمودار">
              <button
                type="button"
                className={`seg-btn profile-seg-btn ${metric === "score" ? "active" : ""}`}
                onClick={() => {
                  state.profileChartMetric = "score";
                  forceTick((n) => n + 1);
                }}
              >
                <Icon name="diamondLine" className="ico-slot-xs" />
                <span>امتیاز</span>
              </button>
              <button
                type="button"
                className={`seg-btn profile-seg-btn ${metric === "minutes" ? "active" : ""}`}
                onClick={() => {
                  state.profileChartMetric = "minutes";
                  forceTick((n) => n + 1);
                }}
              >
                <Icon name="timer" className="ico-slot-xs" />
                <span>زمان</span>
              </button>
            </div>
            <div className="segmented-ctrl profile-seg-range" role="group" aria-label="بازه زمانی">
              {(
                [
                  { k: "daily", l: "روزانه" },
                  { k: "weekly", l: "هفتگی" },
                  { k: "monthly", l: "ماهانه" }
                ] as const
              ).map((r) => (
                <button
                  key={r.k}
                  type="button"
                  className={`seg-btn profile-seg-btn ${state.profileChartRange === r.k ? "active" : ""}`}
                  onClick={() => {
                    state.profileChartRange = r.k;
                    state.profileSelectedDay = null;
                    forceTick((n) => n + 1);
                  }}
                >
                  {r.l}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className={`profile-bars-stage ${values.every((v) => v <= 0) ? "is-empty" : ""}`}>
          {values.every((v) => v <= 0) && (
            <div className="profile-bars-empty-hint">
              در این بازه هنوز فعالیتی ثبت نشده است
            </div>
          )}
          {buckets.map((b) => {
            const val = metric === "minutes" ? b.minutes : b.puzzles;
            const pct = maxVal > 0 ? Math.min(100, Math.round((val / maxVal) * 100)) : 0;
            const isSel = selected?.key === b.key;
            return (
              <button
                key={b.key}
                type="button"
                className={`profile-bar-col ${isSel ? "is-selected" : ""} ${b.isCurrent ? "is-today" : ""} ${val > 0 ? "has-val" : ""}`}
                title={`${toFaDigits(b.title)}: ${metric === "minutes" ? formatStudyDurationFa(val) : toFaDigits(val)}`}
                onClick={() => {
                  state.profileSelectedDay = b.key;
                  forceTick((n) => n + 1);
                }}
              >
                <span className="profile-bar-fill" style={{ height: `${val > 0 ? Math.max(8, pct) : 4}%` }} />
                <span className="profile-bar-tick">{toFaDigits(b.tick)}</span>
              </button>
            );
          })}
        </div>

        {selected && (
          <div className="profile-day-panel">
            <div className="profile-day-date">
              <Icon name="calendar" className="ico-slot-xs" />
              <span>{toFaDigits(selected.title)}</span>
            </div>
            <div className="profile-day-stats">
              <span className="profile-day-chip">
                <img src="icons/sections/score_diamond.svg?v=84" alt="" width="15" height="15" />
                <span className="profile-day-chip-lbl">امتیاز</span>
                <span className="tabular">{toFaDigits(selected.puzzles)}</span>
              </span>
              <span className="profile-day-chip">
                <Icon name="timer" className="ico-slot-xs" />
                <span className="profile-day-chip-lbl">مطالعه</span>
                <span className="tabular">{formatStudyDurationFa(selected.minutes, true)}</span>
              </span>
              <span className="profile-day-chip">
                <Icon name="quiz" className="ico-slot-xs" />
                <span className="profile-day-chip-lbl">تست</span>
                <span className="tabular">{toFaDigits(selected.questions)}</span>
              </span>
              <span className="profile-day-chip">
                <Icon name="learning" className="ico-slot-xs" />
                <span className="profile-day-chip-lbl">درس</span>
                <span className="tabular">{toFaDigits(selected.lessons)}</span>
              </span>
            </div>
          </div>
        )}
      </section>

      <section className="card profile-res-card">
        <h2 className="profile-sec-title" style={{ marginBottom: 12 }}>
          <span className="profile-sec-ico" aria-hidden="true">
            <Icon name="compass" className="ico-slot-sm" />
          </span>
          <span>پیشرفت منابع</span>
        </h2>
        <div className="profile-res-list">
          {AVAILABLE_COURSES.map((c) => {
            const idx = state.courseIndexCache.get(c.id);
            const chCount = idx?.chapters?.length || 0;
            const totalQ =
              idx?.total_questions ||
              (idx?.chapters || []).reduce((s, ch) => s + Number(ch.question_count || ch.questions_count || 0), 0);
            const answeredQ = answeredByCourse[c.id] || 0;
            const pct = totalQ > 0 ? Math.round((answeredQ / totalQ) * 100) : 0;
            return (
              <button
                key={c.id}
                type="button"
                className="profile-res-btn"
                onClick={() => {
                  state.selectedCourseId = c.id;
                  state.expandedUnitId = null;
                  state.view = "comprehensive";
                  hooks.render(true, true);
                }}
              >
                <img src={c.art} alt="" width="36" height="36" loading="lazy" decoding="async" />
                <div className="profile-res-body">
                  <div className="profile-res-row">
                    <span className="profile-res-name">{c.titleFa}</span>
                    <span className="profile-res-pct">{toFaDigits(pct)}٪</span>
                  </div>
                  <div className="profile-res-track">
                    <div
                      className="profile-res-fill"
                      style={{ width: `${pct}%`, background: c.accent }}
                    />
                  </div>
                  <div className="profile-res-meta">
                    <span>{toFaDigits(chCount)} فصل</span>
                    <span>·</span>
                    <span>
                      {toFaDigits(answeredQ)} از {toFaDigits(totalQ)} تست
                    </span>
                  </div>
                </div>
                <span className="profile-res-chev" aria-hidden="true">
                  <Icon name="chevronLeft" className="ico-slot-xs" />
                </span>
              </button>
            );
          })}

          {PRACTICE_RESOURCES.map((b) => {
            const idx = getActiveBookIndex(b.id);
            const allMicros = (idx?.parts || []).flatMap((pt) =>
              (pt.chapters || []).flatMap((ch) => ch.micro_titles || [])
            );
            const done = allMicros.filter((m) => p.completed?.[m.id]).length;
            const total = allMicros.length;
            const pct = total > 0 ? Math.round((done / total) * 100) : 0;
            return (
              <button
                key={b.id}
                type="button"
                className="profile-res-btn"
                onClick={() => {
                  state.activeBookId = b.id;
                  state.openParts.clear();
                  state.openPartsInitialized = false;
                  state.roadmapFilter = "all";
                  state.view = "roadmap";
                  hooks.render(true, true);
                }}
              >
                <img src={b.art} alt="" width="36" height="36" loading="lazy" decoding="async" />
                <div className="profile-res-body">
                  <div className="profile-res-row">
                    <span className="profile-res-name" dir="ltr">
                      {b.titleFa}
                    </span>
                    <span className="profile-res-pct">{toFaDigits(pct)}٪</span>
                  </div>
                  <div className="profile-res-track">
                    <div
                      className="profile-res-fill"
                      style={{ width: `${pct}%`, background: "var(--ok)" }}
                    />
                  </div>
                  <div className="profile-res-meta">
                    <bdi dir="ltr">{done}/{total}</bdi> مبحث
                  </div>
                </div>
                <span className="profile-res-chev" aria-hidden="true">
                  <Icon name="chevronLeft" className="ico-slot-xs" />
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </>
  );
}
