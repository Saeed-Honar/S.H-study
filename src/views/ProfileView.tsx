import { useEffect, useMemo, useState } from "react";
import { AVAILABLE_COURSES, PRACTICE_RESOURCES } from "../core/constants";
import { ensureAllBookIndexes, ensureAllCourseIndexes, getActiveBookIndex } from "../core/loader";
import { hooks, state } from "../core/store";
import { getSyncStatusSummary } from "../core/sync";
import {
  dateKey,
  dateKeyFromOffset,
  formatStudyDuration,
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
  const answeredByCourse = useMemo(() => {
    const out: Record<string, number> = {};
    const qa = p?.quizAnswers || {};
    for (const c of AVAILABLE_COURSES) out[c.id] = 0;
    for (const [qid, ans] of Object.entries(qa)) {
      if (typeof ans?.selectedIndex !== "number") continue;
      for (const c of AVAILABLE_COURSES) {
        if (qid.startsWith(c.qPrefix)) {
          out[c.id] += 1;
          break;
        }
      }
    }
    return out;
  }, [p?.quizAnswers, Object.keys(p?.quizAnswers || {}).length]);

  if (!p) return null;

  const displayName = p.displayName || p.code;
  const initial = displayName.trim().slice(0, 1).toUpperCase() || "S";
  const todayScore = getTodayScore(p);
  const todayMins = getTodayMinutes(p);
  const totalMins = Number(p.totalMinutes) || 0;
  const totalScore = Number(p.puzzles) || 0;
  const streak = p.streak?.count || 0;

  const buckets = buildBuckets(state.profileChartRange);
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

      <section className="card" style={{ padding: 18, marginBottom: 14 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 14, marginBottom: 14 }}>
          <div
            style={{
              width: 52,
              height: 52,
              borderRadius: 14,
              background: "var(--accent)",
              color: "#fff",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              fontSize: 22,
              fontWeight: 700
            }}
          >
            {initial}
          </div>
          <div>
            <div style={{ fontSize: 18, fontWeight: 700, color: "var(--text-bright)" }}>
              {displayName}
            </div>
            <div style={{ fontSize: 12.5, color: "var(--text-muted)" }}>
              {toJalaliParts().fullLabel} · {getSyncStatusSummary()}
            </div>
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(120px, 1fr))", gap: 10 }}>
          <div style={{ padding: 10, borderRadius: 10, background: "var(--bg-elev)" }}>
            <div style={{ fontSize: 12, color: "var(--text-muted)" }}>امتیاز امروز</div>
            <div style={{ fontSize: 18, fontWeight: 700 }}>
              <bdi dir="ltr">{todayScore}</bdi>
            </div>
          </div>
          <div style={{ padding: 10, borderRadius: 10, background: "var(--bg-elev)" }}>
            <div style={{ fontSize: 12, color: "var(--text-muted)" }}>امتیاز کل</div>
            <div style={{ fontSize: 18, fontWeight: 700 }}>
              <bdi dir="ltr">{totalScore}</bdi>
            </div>
          </div>
          <div style={{ padding: 10, borderRadius: 10, background: "var(--bg-elev)" }}>
            <div style={{ fontSize: 12, color: "var(--text-muted)" }}>مطالعه امروز</div>
            <div style={{ fontSize: 18, fontWeight: 700 }}>
              <bdi dir="ltr">{formatStudyDuration(todayMins)}</bdi>
            </div>
          </div>
          <div style={{ padding: 10, borderRadius: 10, background: "var(--bg-elev)" }}>
            <div style={{ fontSize: 12, color: "var(--text-muted)" }}>مطالعه کل</div>
            <div style={{ fontSize: 18, fontWeight: 700 }}>
              <bdi dir="ltr">{formatStudyDuration(totalMins)}</bdi>
            </div>
          </div>
          <div style={{ padding: 10, borderRadius: 10, background: "var(--bg-elev)" }}>
            <div style={{ fontSize: 12, color: "var(--text-muted)" }}>روز پیوسته</div>
            <div style={{ fontSize: 18, fontWeight: 700 }}>
              <bdi dir="ltr">{streak}</bdi>
            </div>
          </div>
        </div>
      </section>

      <section className="card" style={{ padding: 18, marginBottom: 14 }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 14 }}>
          <h2 style={{ margin: 0, fontSize: 16, fontWeight: 700 }}>چارت پیشرفت</h2>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <div className="segmented-ctrl" role="group" aria-label="معیار نمودار">
              <button
                type="button"
                className={`seg-btn ${metric === "score" ? "active" : ""}`}
                onClick={() => {
                  state.profileChartMetric = "score";
                  forceTick((n) => n + 1);
                }}
              >
                امتیاز
              </button>
              <button
                type="button"
                className={`seg-btn ${metric === "minutes" ? "active" : ""}`}
                onClick={() => {
                  state.profileChartMetric = "minutes";
                  forceTick((n) => n + 1);
                }}
              >
                زمان
              </button>
            </div>
            <div className="segmented-ctrl" role="group" aria-label="بازه زمانی">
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
                  className={`seg-btn ${state.profileChartRange === r.k ? "active" : ""}`}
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

        <div style={{ display: "flex", alignItems: "flex-end", gap: 6, height: 150, padding: "8px 0" }}>
          {buckets.map((b) => {
            const val = metric === "minutes" ? b.minutes : b.puzzles;
            const pct = maxVal > 0 ? Math.min(100, Math.round((val / maxVal) * 100)) : 0;
            const isSel = selected?.key === b.key;
            return (
              <button
                key={b.key}
                type="button"
                title={`${b.title}: ${metric === "minutes" ? formatStudyDuration(val) : val}`}
                onClick={() => {
                  state.profileSelectedDay = b.key;
                  forceTick((n) => n + 1);
                }}
                style={{
                  flex: 1,
                  minWidth: 16,
                  background: "none",
                  border: "none",
                  padding: 0,
                  cursor: "pointer",
                  display: "flex",
                  flexDirection: "column",
                  alignItems: "center",
                  gap: 4,
                  height: "100%",
                  justifyContent: "flex-end"
                }}
              >
                <span
                  style={{
                    width: "100%",
                    maxWidth: 26,
                    height: `${val > 0 ? Math.max(6, pct) : 2}%`,
                    background: isSel || b.isCurrent ? "var(--accent)" : "var(--accent-soft)",
                    borderRadius: "6px 6px 2px 2px",
                    border: isSel ? "1px solid var(--accent)" : "1px solid transparent"
                  }}
                />
                <span style={{ fontSize: 10.5, color: isSel ? "var(--text-bright)" : "var(--text-muted)" }}>
                  {b.tick}
                </span>
              </button>
            );
          })}
        </div>

        {selected && (
          <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid var(--border)", display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8, fontSize: 13 }}>
            <span style={{ fontWeight: 600 }}>{selected.title}</span>
            <span>
              امتیاز: <bdi dir="ltr">{selected.puzzles}</bdi> · مطالعه:{" "}
              <bdi dir="ltr">{formatStudyDuration(selected.minutes)}</bdi> · تست:{" "}
              <bdi dir="ltr">{selected.questions}</bdi> · درس:{" "}
              <bdi dir="ltr">{selected.lessons}</bdi>
            </span>
          </div>
        )}
      </section>

      <section className="card" style={{ padding: 18 }}>
        <h2 style={{ margin: "0 0 12px", fontSize: 16, fontWeight: 700 }}>پیشرفت منابع</h2>
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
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
                <img src={c.art} alt="" width="34" height="34" loading="lazy" />
                <div style={{ flex: 1, textAlign: "start" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5, marginBottom: 4 }}>
                    <span style={{ fontWeight: 600 }}>{c.titleFa}</span>
                    <span style={{ color: "var(--text-muted)" }}>
                      <bdi dir="ltr">{pct}%</bdi>
                    </span>
                  </div>
                  <div style={{ height: 6, borderRadius: 99, background: "var(--bg-elev)", overflow: "hidden" }}>
                    <div style={{ height: "100%", width: `${pct}%`, background: "var(--accent)", borderRadius: 99 }} />
                  </div>
                  <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 3 }}>
                    <bdi dir="ltr">{chCount}</bdi> فصل · <bdi dir="ltr">{answeredQ}/{totalQ}</bdi> تست
                  </div>
                </div>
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
                <img src={b.art} alt="" width="34" height="34" loading="lazy" />
                <div style={{ flex: 1, textAlign: "start" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13.5, marginBottom: 4 }}>
                    <span style={{ fontWeight: 600 }} dir="ltr">
                      {b.titleFa}
                    </span>
                    <span style={{ color: "var(--text-muted)" }}>
                      <bdi dir="ltr">{pct}%</bdi>
                    </span>
                  </div>
                  <div style={{ height: 6, borderRadius: 99, background: "var(--bg-elev)", overflow: "hidden" }}>
                    <div style={{ height: "100%", width: `${pct}%`, background: "var(--ok)", borderRadius: 99 }} />
                  </div>
                  <div style={{ fontSize: 11.5, color: "var(--text-muted)", marginTop: 3 }}>
                    <bdi dir="ltr">{done}/{total}</bdi> مبحث
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>
    </>
  );
}
