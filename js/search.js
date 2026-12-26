/* O(1)-Scaling Search Engine: 2-char-prefix Sharded Inverted Index + Lazy On-Demand Doc Chunks */
import { AVAILABLE_COURSES, PART_WEB_ICONS, PRACTICE_RESOURCES, SECTION_ART } from "./constants.js";
import { hooks, state } from "./state.js";
import {
  fetchCourseChapterQuestions,
  fetchCourseQuestions,
  openBookChapter,
  openBookMicroById,
  openChapter,
  openCourseLessonById,
  openCourseUnit,
  openMicroById
} from "./loader.js";
import { Ico, cleanTitle, escapeHtml } from "./utils.js";

// Sharded inverted index state (content-size independent!)
let searchMeta = null;
let metaPromise = null;
const shardCache = new Map();
const shardInFlight = new Map();
const docChunkCache = new Map();
const docChunkInFlight = new Map();
let shardModeFailed = false;
let activeQuerySeq = 0;

// Active sharded search result snapshot for lazy accordion expansion
let activeShardedState = null;

// Preserve accordion open/closed state across clicks on the same query
let lastTreeQuery = "";
let lastRawQuery = "";
const openTreeKeys = new Set();
const expandedLeafKeys = new Set();
const lastAccPayloads = new Map();

const MAX_VISIBLE_LEAVES = 40;
const MAX_CHUNKS_PER_OPEN = 3;

// Legacy in-memory index cache (used by unit tests & offline fallback when meta.json is absent)
let indexDirty = true;
let searchIndex = null;
let lastIndexedCountsSig = "";
const unitIndexCache = new WeakMap();
const qBundleIndexCache = new WeakMap();
const bookIndexCacheMeta = new WeakMap();

// Reusable typed arrays for zero-allocation bounded Damerau-Levenshtein
let dlPrev2 = new Uint16Array(64);
let dlPrev1 = new Uint16Array(64);
let dlCurr = new Uint16Array(64);

export const SEARCH_TABS = [
  { key: "comp", label: "Deep" },
  { key: "micro", label: "Flash" },
  { key: "quiz", label: "Quiz" },
  { key: "practice", label: "M.D" }
];

const STOP_WORDS = new Set([
  "در", "از", "به", "با", "که", "را", "این", "آن", "های", "ها", "است", "بود", "شود", "می", "برای", "تا", "بر", "یا", "هم", "اگر", "اما", "ولی", "پس", "چون", "چه", "کل", "یک", "دو", "سه",
  "the", "and", "for", "with", "that", "this", "from", "are", "was", "were", "have", "has", "not", "but", "can", "into", "more", "than", "when", "who"
]);

const HEADING_RE = /^#{1,4}\s+(.+)$/gm;
const TOKEN_RE = /[\p{L}\p{N}]{2,}/gu;

const courseMetaById = new Map(AVAILABLE_COURSES.map((c) => [c.id, c]));
const bookMetaById = new Map(PRACTICE_RESOURCES.map((b) => [b.id, b]));

export function normalizeSearchText(str) {
  return String(str || "")
    .toLowerCase()
    .replace(/[`\u200c\u200f\u200e\u064b-\u065f\u0670]/g, " ")
    .replace(/[يیى]/g, "ی")
    .replace(/[كک]/g, "ک")
    .replace(/[ةهۀ]/g, "ه")
    .replace(/[أإآا]/g, "ا")
    .replace(/ؤ/g, "و")
    .replace(/ئ/g, "ی")
    .replace(/\s+/g, " ")
    .trim();
}

function prefixShard(tok, numShards = 64) {
  const p = tok.slice(0, 2);
  let h = 2166136261;
  for (let i = 0; i < p.length; i += 1) {
    h = Math.imul(h ^ p.charCodeAt(i), 16777619);
  }
  return (h >>> 0) % numShards;
}

function deltaDecode(arr) {
  const out = new Array(arr.length);
  let acc = 0;
  for (let i = 0; i < arr.length; i += 1) {
    acc += arr[i];
    out[i] = acc;
  }
  return out;
}

async function fetchJsonCached(url, cacheMap, inFlightMap, key) {
  if (cacheMap.has(key)) return cacheMap.get(key);
  if (inFlightMap.has(key)) return inFlightMap.get(key);
  const p = (async () => {
    try {
      const resp = await fetch(url);
      if (!resp.ok) return null;
      const data = await resp.json();
      cacheMap.set(key, data);
      return data;
    } catch (_) {
      return null;
    } finally {
      inFlightMap.delete(key);
    }
  })();
  inFlightMap.set(key, p);
  return p;
}

export async function ensureSearchMeta() {
  if (searchMeta) return searchMeta;
  if (shardModeFailed) return null;
  if (metaPromise) return metaPromise;
  metaPromise = (async () => {
    try {
      const resp = await fetch("data/search/meta.json");
      if (!resp.ok) {
        shardModeFailed = true;
        return null;
      }
      const data = await resp.json();
      if (data && data.v === 2 && data.ranges) {
        searchMeta = data;
        return data;
      }
      shardModeFailed = true;
      return null;
    } catch (_) {
      shardModeFailed = true;
      return null;
    } finally {
      metaPromise = null;
    }
  })();
  return metaPromise;
}

export function isSearchCorpusReady() {
  return Boolean(searchMeta);
}

export function isSearchCorpusWarming() {
  return Boolean(metaPromise);
}

export async function ensureSearchCorpus(onProgress = null) {
  const meta = await ensureSearchMeta();
  if (meta) {
    onProgress?.(true);
    return meta;
  }
  return null;
}

/**
 * Zero-allocation bounded Damerau-Levenshtein using reusable Uint16Arrays.
 */
export function damerauLevenshtein(a, b, maxDist = 2) {
  const al = a.length;
  const bl = b.length;
  if (Math.abs(al - bl) > maxDist) return maxDist + 1;
  if (a === b) return 0;
  if (!al) return bl;
  if (!bl) return al;

  if (bl + 1 > dlCurr.length) {
    const cap = bl + 32;
    dlPrev2 = new Uint16Array(cap);
    dlPrev1 = new Uint16Array(cap);
    dlCurr = new Uint16Array(cap);
  }

  for (let j = 0; j <= bl; j += 1) dlPrev1[j] = j;

  for (let i = 1; i <= al; i += 1) {
    dlCurr[0] = i;
    let rowMin = i;
    const ac = a.charCodeAt(i - 1);
    const ap = i > 1 ? a.charCodeAt(i - 2) : 0;

    for (let j = 1; j <= bl; j += 1) {
      const bc = b.charCodeAt(j - 1);
      const cost = ac === bc ? 0 : 1;
      let val = dlPrev1[j] + 1;
      const ins = dlCurr[j - 1] + 1;
      if (ins < val) val = ins;
      const sub = dlPrev1[j - 1] + cost;
      if (sub < val) val = sub;
      if (i > 1 && j > 1 && ac === b.charCodeAt(j - 2) && ap === bc) {
        const trans = dlPrev2[j - 2] + 1;
        if (trans < val) val = trans;
      }
      dlCurr[j] = val;
      if (val < rowMin) rowMin = val;
    }

    if (rowMin > maxDist) return maxDist + 1;
    const tmp = dlPrev2;
    dlPrev2 = dlPrev1;
    dlPrev1 = dlCurr;
    dlCurr = tmp;
  }
  return dlPrev1[bl];
}

function getQueryTokens(rawQuery) {
  const norm = normalizeSearchText(rawQuery);
  if (!norm) return [];
  const rawTokens = norm.split(" ").filter(Boolean);
  const filtered = rawTokens.filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  return filtered.length ? filtered : rawTokens.filter((t) => t.length >= 2);
}

function findMatchingDocIdsInShard(shard, tok) {
  const titleHits = new Set();
  const bodyHits = new Set();
  const prefixTerms = [];

  const scanMap = (obj, outSet, collectPrefix) => {
    if (!obj) return;
    if (obj[tok]) {
      const ids = deltaDecode(obj[tok]);
      for (let i = 0; i < ids.length; i += 1) outSet.add(ids[i]);
    }
    for (const key in obj) {
      if (key === tok) continue;
      if (key.startsWith(tok)) {
        const ids = deltaDecode(obj[key]);
        for (let i = 0; i < ids.length; i += 1) outSet.add(ids[i]);
        if (collectPrefix && prefixTerms.length < 16) prefixTerms.push({ term: key, freq: ids.length });
      }
    }
  };

  scanMap(shard?.t, titleHits, true);
  scanMap(shard?.b, bodyHits, prefixTerms.length < 8);
  return { titleHits, bodyHits, prefixTerms };
}

function suggestFuzzyInShard(shard, tok, max = 5) {
  if (!shard || tok.length < 4) return [];
  const maxDist = tok.length <= 5 ? 1 : 2;
  const out = [];
  const seen = new Set();
  const maps = [shard.t, shard.b];
  let scanned = 0;

  for (const map of maps) {
    if (!map) continue;
    for (const key in map) {
      if (scanned++ > 600) break;
      if (key === tok || seen.has(key)) continue;
      if (Math.abs(key.length - tok.length) > maxDist) continue;
      const dist = damerauLevenshtein(tok, key, maxDist);
      if (dist <= maxDist) {
        seen.add(key);
        out.push({ term: key, dist, freq: map[key].length });
      }
    }
  }
  return out
    .sort((a, b) => a.dist - b.dist || b.freq - a.freq)
    .slice(0, max)
    .map((x) => x.term);
}

function intersectSortedArrays(a, b) {
  const out = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { out.push(a[i]); i += 1; j += 1; }
    else if (a[i] < b[j]) i += 1;
    else j += 1;
  }
  return out;
}

function groupIdsByRange(sortedIds, ranges) {
  const groups = [];
  let ri = 0;
  let ii = 0;
  while (ri < ranges.length && ii < sortedIds.length) {
    const r = ranges[ri];
    const start = r[1];
    const end = r[2];
    while (ii < sortedIds.length && sortedIds[ii] < start) ii += 1;
    const hitStart = ii;
    while (ii < sortedIds.length && sortedIds[ii] < end) ii += 1;
    if (ii > hitStart) {
      groups.push({
        id: r[0],
        start,
        end,
        chunkSize: r[3] || 0,
        ids: sortedIds.slice(hitStart, ii)
      });
    }
    ri += 1;
  }
  return groups;
}

async function runShardedSearchCore(rawQuery) {
  const meta = await ensureSearchMeta();
  if (!meta) return null;

  const tokens = getQueryTokens(rawQuery);
  if (!tokens.length) {
    return {
      query: rawQuery,
      total: 0,
      counts: { comp: 0, micro: 0, quiz: 0, practice: 0 },
      groups: { comp: [], micro: [], quiz: [], practice: [] },
      titleHitSet: new Set(),
      suggestions: []
    };
  }

  const shardIds = Array.from(new Set(tokens.map((t) => prefixShard(t, meta.numShards))));
  const shards = await Promise.all(
    shardIds.map((sid) => fetchJsonCached(`data/search/s/${sid}.json`, shardCache, shardInFlight, sid))
  );
  const shardById = new Map();
  shardIds.forEach((sid, i) => shardById.set(sid, shards[i]));

  let combinedIds = null;
  const titleHitSet = new Set();
  const prefixPool = [];

  for (let i = 0; i < tokens.length; i += 1) {
    const tok = tokens[i];
    const shard = shardById.get(prefixShard(tok, meta.numShards));
    const { titleHits, bodyHits, prefixTerms } = findMatchingDocIdsInShard(shard, tok);
    if (i === tokens.length - 1) prefixPool.push(...prefixTerms);

    const tokAll = new Set(titleHits);
    for (const id of bodyHits) tokAll.add(id);
    for (const id of titleHits) titleHitSet.add(id);

    const arr = Array.from(tokAll).sort((a, b) => a - b);
    combinedIds = combinedIds === null ? arr : intersectSortedArrays(combinedIds, arr);
    if (!combinedIds.length) break;
  }

  const finalIds = combinedIds || [];
  const groups = {
    comp: groupIdsByRange(finalIds, meta.ranges.comp).sort((a, b) => b.ids.length - a.ids.length),
    micro: groupIdsByRange(finalIds, meta.ranges.micro).sort((a, b) => b.ids.length - a.ids.length),
    quiz: groupIdsByRange(finalIds, meta.ranges.quiz).sort((a, b) => b.ids.length - a.ids.length),
    practice: groupIdsByRange(finalIds, meta.ranges.practice).sort((a, b) => b.ids.length - a.ids.length)
  };
  const counts = {
    comp: groups.comp.reduce((s, g) => s + g.ids.length, 0),
    micro: groups.micro.reduce((s, g) => s + g.ids.length, 0),
    quiz: groups.quiz.reduce((s, g) => s + g.ids.length, 0),
    practice: groups.practice.reduce((s, g) => s + g.ids.length, 0)
  };
  const total = counts.comp + counts.micro + counts.quiz + counts.practice;

  let suggestions = [];
  if (total === 0) {
    const lastTok = tokens[tokens.length - 1];
    const lastShard = shardById.get(prefixShard(lastTok, meta.numShards));
    suggestions = suggestFuzzyInShard(lastShard, lastTok, 5);
  } else if (tokens[tokens.length - 1].length >= 2 && tokens[tokens.length - 1].length <= 6) {
    const seen = new Set();
    suggestions = prefixPool
      .sort((a, b) => b.freq - a.freq)
      .filter((x) => {
        if (seen.has(x.term)) return false;
        seen.add(x.term);
        return true;
      })
      .slice(0, 5)
      .map((x) => x.term);
  }

  return { query: rawQuery, total, counts, groups, titleHitSet, suggestions };
}

function resolveActiveTab(counts, requestedFilter) {
  const validKeys = SEARCH_TABS.map((t) => t.key);
  if (validKeys.includes(requestedFilter)) return requestedFilter;
  const firstWithHits = SEARCH_TABS.find((t) => counts[t.key] > 0);
  return firstWithHits ? firstWithHits.key : "comp";
}

function renderLessonLeafHtml(modeKey, courseId, unitId, lessonId, lessonIdx, title, isTitleHit) {
  const metaChip = isTitleHit ? "" : `<span class="srch-match-tag">متن درس</span>`;
  return `
    <button type="button" class="srch-leaf-btn" data-srch-open-lesson="${modeKey}|${courseId}|${unitId}|${lessonId}">
      <span class="srch-leaf-num"><bdi dir="ltr">${lessonIdx || "•"}</bdi></span>
      <span class="srch-leaf-copy">
        <span class="srch-leaf-title-row">
          <span class="srch-leaf-title">${escapeHtml(title)}</span>
          ${metaChip}
        </span>
      </span>
    </button>
  `;
}

function renderCappedList(key, items, renderItem) {
  const expanded = expandedLeafKeys.has(key);
  const shown = expanded || items.length <= MAX_VISIBLE_LEAVES ? items : items.slice(0, MAX_VISIBLE_LEAVES);
  const remain = items.length - shown.length;
  const moreBtn = remain > 0
    ? `<button type="button" class="srch-leaf-btn srch-more-btn" data-srch-show-all="${escapeHtml(key)}"><span class="srch-leaf-copy"><span class="srch-leaf-title">نمایش ${remain} مورد دیگر</span></span></button>`
    : "";
  return shown.map(renderItem).join("") + moreBtn;
}

async function fetchAndBuildShardedGroupInner(tabKey, group, shardedState) {
  const meta = searchMeta;
  if (!meta) return "";
  const titleSet = shardedState.titleHitSet;

  if (tabKey === "comp" || tabKey === "micro") {
    const courseId = group.id;
    const data = await fetchJsonCached(`data/search/d/l_${courseId}.json`, docChunkCache, docChunkInFlight, `l:${courseId}`);
    if (!data) return `<div class="srch-empty-guide"><div class="srch-empty-title">خطا در دریافت نتایج</div></div>`;
    const list = tabKey === "micro" ? (data.m || []) : (data.c || []);
    const chapters = meta.chapters[courseId] || [];

    const chMap = new Map();
    for (let i = 0; i < group.ids.length; i += 1) {
      const docId = group.ids[i];
      const row = list[docId - group.start];
      if (!row) continue;
      const chIdx = row[0];
      const chMeta = chapters[chIdx];
      if (!chMeta) continue;
      let chNode = chMap.get(chIdx);
      if (!chNode) {
        chNode = { unitId: chMeta[0], num: chMeta[1], title: chMeta[2], items: [] };
        chMap.set(chIdx, chNode);
      }
      chNode.items.push({
        lessonId: row[1],
        lessonIdx: row[2],
        title: row[3],
        isTitleHit: titleSet.has(docId)
      });
    }

    const sortedChs = [...chMap.values()].sort((a, b) => a.num - b.num);
    return sortedChs.map((ch) => {
      const chKey = `${tabKey}:ch:${courseId}:${ch.unitId}`;
      const chOpen = openTreeKeys.has(chKey);
      ch.items.sort((a, b) => (b.isTitleHit - a.isTitleHit) || (a.lessonIdx - b.lessonIdx));
      lastAccPayloads.set(chKey, { kind: "sharded-lesson-ch", tabKey, courseId, ch });
      return `
        <div class="srch-acc-ch ${chOpen ? "is-open" : ""}" data-srch-acc="${chKey}">
          <button type="button" class="srch-acc-ch-head" data-srch-toggle="${chKey}" aria-expanded="${chOpen}">
            <span class="srch-acc-ch-title">فصل <bdi dir="ltr">${ch.num}</bdi>: ${escapeHtml(ch.title)}</span>
            <span class="srch-acc-end">
              <span class="srch-acc-count"><bdi dir="ltr">${ch.items.length}</bdi></span>
              <span class="srch-acc-chev ico-slot-xs" aria-hidden="true">${Ico("chevronDown")}</span>
            </span>
          </button>
          <div class="srch-acc-body">
            <div class="srch-acc-inner" data-srch-inner="${chKey}">
              ${chOpen ? renderCappedList(chKey, ch.items, (it) => renderLessonLeafHtml(tabKey, courseId, ch.unitId, it.lessonId, it.lessonIdx, it.title, it.isTitleHit)) : ""}
            </div>
          </div>
        </div>
      `;
    }).join("");
  }

  if (tabKey === "quiz") {
    const courseId = group.id;
    const chunkSize = group.chunkSize || meta.qChunkSize || 250;
    const chapters = meta.chapters[courseId] || [];

    // Find only the chunks that contain matching docIds (cap initial fetch for giant searches)
    const neededChunks = [];
    const seenCh = new Set();
    for (let i = 0; i < group.ids.length; i += 1) {
      const ci = Math.floor((group.ids[i] - group.start) / chunkSize);
      if (!seenCh.has(ci)) {
        seenCh.add(ci);
        neededChunks.push(ci);
      }
    }
    const fetchChunks = neededChunks.slice(0, MAX_CHUNKS_PER_OPEN);
    const loadedArr = await Promise.all(
      fetchChunks.map((ci) =>
        fetchJsonCached(`data/search/d/q_${courseId}_${ci}.json`, docChunkCache, docChunkInFlight, `q:${courseId}:${ci}`)
      )
    );
    const chunkByIdx = new Map();
    fetchChunks.forEach((ci, idx) => chunkByIdx.set(ci, loadedArr[idx]));

    const chMap = new Map();
    let shownCount = 0;
    for (let i = 0; i < group.ids.length; i += 1) {
      const docId = group.ids[i];
      const rel = docId - group.start;
      const ci = Math.floor(rel / chunkSize);
      const chunk = chunkByIdx.get(ci);
      if (!chunk) continue;
      const row = chunk[rel % chunkSize];
      if (!row) continue;
      shownCount += 1;
      const chMeta = chapters[row[0]];
      if (!chMeta) continue;
      let chNode = chMap.get(row[0]);
      if (!chNode) {
        chNode = { unitId: chMeta[0], num: chMeta[1], title: chMeta[2], count: 0, subtopics: new Map() };
        chMap.set(row[0], chNode);
      }
      chNode.count += 1;
      const sKeyId = row[1] || `tag:${row[5]}`;
      let sub = chNode.subtopics.get(sKeyId);
      if (!sub) {
        sub = { id: sKeyId, title: row[5], index: row[6] || 999, items: [] };
        chNode.subtopics.set(sKeyId, sub);
      }
      sub.items.push({ unitId: chMeta[0], lessonId: row[1], qId: row[2], stem: row[3], examLabel: row[4] });
    }

    const sortedChs = [...chMap.values()].sort((a, b) => a.num - b.num);
    const remainTotal = group.ids.length - shownCount;
    const moreHint = remainTotal > 0
      ? `<div class="srch-empty-guide" style="padding:8px;"><div class="srch-empty-title" style="font-size:12px;">نمایش ${shownCount} از ${group.ids.length} سؤال (عبارت را دقیق‌تر بنویسید)</div></div>`
      : "";

    return sortedChs.map((ch) => {
      const chKey = `quiz:ch:${courseId}:${ch.unitId}`;
      const chOpen = openTreeKeys.has(chKey);
      const subs = [...ch.subtopics.values()].sort((a, b) => a.index - b.index || b.items.length - a.items.length);
      lastAccPayloads.set(chKey, { kind: "sharded-quiz-ch", courseId, ch, subs });
      return `
        <div class="srch-acc-ch ${chOpen ? "is-open" : ""}" data-srch-acc="${chKey}">
          <button type="button" class="srch-acc-ch-head" data-srch-toggle="${chKey}" aria-expanded="${chOpen}">
            <span class="srch-acc-ch-title">فصل <bdi dir="ltr">${ch.num}</bdi>: ${escapeHtml(ch.title)}</span>
            <span class="srch-acc-end">
              <span class="srch-acc-count"><bdi dir="ltr">${ch.count}</bdi></span>
              <span class="srch-acc-chev ico-slot-xs" aria-hidden="true">${Ico("chevronDown")}</span>
            </span>
          </button>
          <div class="srch-acc-body">
            <div class="srch-acc-inner srch-acc-subs" data-srch-inner="${chKey}">
              ${chOpen ? renderShardedQuizSubs(courseId, ch, subs) : ""}
            </div>
          </div>
        </div>
      `;
    }).join("") + moreHint;
  }

  // practice (M.D books: McGee / Bates)
  const bookId = group.id;
  const rows = await fetchJsonCached(`data/search/d/b_${bookId}.json`, docChunkCache, docChunkInFlight, `b:${bookId}`);
  if (!rows) return "";
  const chMap = new Map();
  for (let i = 0; i < group.ids.length; i += 1) {
    const docId = group.ids[i];
    const r = rows[docId - group.start];
    if (!r) continue;
    const isChapter = r[0] === 1;
    const partId = r[1];
    const chId = r[4];
    let chNode = chMap.get(chId);
    if (!chNode) {
      chNode = { id: chId, num: r[5], title: r[6], items: [], art: bookId === "mcgee" ? (PART_WEB_ICONS[partId] || SECTION_ART.mcgee) : SECTION_ART.bates };
      chMap.set(chId, chNode);
    }
    if (!isChapter) chNode.items.push({ mid: r[7], microIndex: r[8], title: r[9] });
  }
  const sortedChs = [...chMap.values()].sort((a, b) => a.num - b.num);
  return sortedChs.map((ch) => {
    if (!ch.items.length) {
      return `
        <button type="button" class="srch-leaf-btn" data-srch-open-book="${bookId}|${ch.id}|">
          <span class="srch-leaf-num"><bdi dir="ltr">${ch.num}</bdi></span>
          <span class="srch-leaf-copy"><span class="srch-leaf-title">فصل <bdi dir="ltr">${ch.num}</bdi>: ${escapeHtml(ch.title)}</span></span>
        </button>
      `;
    }
    const chKey = `practice:ch:${bookId}:${ch.id}`;
    const chOpen = openTreeKeys.has(chKey);
    ch.items.sort((a, b) => a.microIndex - b.microIndex);
    lastAccPayloads.set(chKey, { kind: "sharded-book-ch", bookId, ch });
    return `
      <div class="srch-acc-ch ${chOpen ? "is-open" : ""}" data-srch-acc="${chKey}">
        <button type="button" class="srch-acc-ch-head" data-srch-toggle="${chKey}" aria-expanded="${chOpen}">
          <span class="srch-acc-ch-title">فصل <bdi dir="ltr">${ch.num}</bdi>: ${escapeHtml(ch.title)}</span>
          <span class="srch-acc-end">
            <span class="srch-acc-count"><bdi dir="ltr">${ch.items.length}</bdi></span>
            <span class="srch-acc-chev ico-slot-xs" aria-hidden="true">${Ico("chevronDown")}</span>
          </span>
        </button>
        <div class="srch-acc-body">
          <div class="srch-acc-inner" data-srch-inner="${chKey}">
            ${chOpen ? renderCappedList(chKey, ch.items, (m) => `
              <button type="button" class="srch-leaf-btn" data-srch-open-book="${bookId}|${ch.id}|${m.mid}">
                <span class="srch-leaf-num"><bdi dir="ltr">${m.microIndex || "•"}</bdi></span>
                <span class="srch-leaf-copy"><span class="srch-leaf-title">${escapeHtml(m.title)}</span></span>
              </button>
            `) : ""}
          </div>
        </div>
      </div>
    `;
  }).join("");
}

function renderShardedQuizSubs(courseId, ch, subs) {
  return subs.map((sub) => {
    const sKey = `quiz:s:${courseId}:${ch.unitId}:${sub.id}`;
    const sOpen = openTreeKeys.has(sKey);
    lastAccPayloads.set(sKey, { kind: "sharded-quiz-sub", courseId, sub });
    return `
      <div class="srch-acc-sub ${sOpen ? "is-open" : ""}" data-srch-acc="${sKey}">
        <button type="button" class="srch-acc-sub-head" data-srch-toggle="${sKey}" aria-expanded="${sOpen}">
          <span class="srch-acc-sub-title">${escapeHtml(sub.title)}</span>
          <span class="srch-acc-end">
            <span class="srch-acc-count"><bdi dir="ltr">${sub.items.length}</bdi></span>
            <span class="srch-acc-chev ico-slot-xs" aria-hidden="true">${Ico("chevronDown")}</span>
          </span>
        </button>
        <div class="srch-acc-body">
          <div class="srch-acc-inner" data-srch-inner="${sKey}">
            ${sOpen ? renderShardedQuizLeaves(courseId, sub, sKey) : ""}
          </div>
        </div>
      </div>
    `;
  }).join("");
}

function renderShardedQuizLeaves(courseId, sub, sKey) {
  return renderCappedList(sKey, sub.items, (q) => `
    <button type="button" class="srch-leaf-btn is-quiz-leaf" data-srch-jump-q="${courseId}|${q.unitId}|${q.lessonId}|${q.qId}">
      <span class="srch-q-dot" aria-hidden="true">${Ico("quiz")}</span>
      <span class="srch-leaf-copy">
        <span class="srch-leaf-title">${escapeHtml(q.stem)}</span>
        <span class="srch-leaf-meta">${escapeHtml(q.examLabel)}</span>
      </span>
    </button>
  `);
}

function renderShardedShellHtml(shardedState, filter) {
  const activeTab = resolveActiveTab(shardedState.counts, filter);
  const tabsHtml = `
    <div class="srch-filter-row" role="tablist" aria-label="نتایج بر اساس بخش">
      ${SEARCH_TABS.map((t) => `
        <button type="button" role="tab" aria-selected="${activeTab === t.key}" class="srch-ftab ${activeTab === t.key ? "active" : ""}" data-srch-filter="${t.key}">
          <span dir="ltr">${t.label}</span>
          <span class="srch-ftab-cnt"><bdi dir="ltr">${shardedState.counts[t.key]}</bdi></span>
        </button>
      `).join("")}
    </div>
  `;
  const suggestHtml = shardedState.suggestions.length
    ? `<div class="srch-suggest-row" role="list" aria-label="پیشنهاد واژه">
        ${shardedState.suggestions.map((term) => `<button type="button" class="srch-chip" data-srch-suggestion="${escapeHtml(term)}">${escapeHtml(term)}</button>`).join("")}
      </div>`
    : "";
  const headHtml = `<div class="srch-panel-head">${tabsHtml}${suggestHtml}</div>`;

  const activeGroups = shardedState.groups[activeTab] || [];
  if (!activeGroups.length) {
    const label = SEARCH_TABS.find((t) => t.key === activeTab)?.label || "";
    return `${headHtml}<div class="srch-scroll-body"><div class="srch-empty-guide"><div class="srch-empty-title">در <bdi dir="ltr">${label}</bdi> نتیجه‌ای پیدا نشد.</div></div></div>`;
  }

  const single = activeGroups.length === 1;
  const rowsHtml = activeGroups.map((g) => {
    const isBook = activeTab === "practice";
    const meta = isBook ? bookMetaById.get(g.id) : courseMetaById.get(g.id);
    const title = meta?.titleFa || g.id;
    const art = meta?.art || SECTION_ART.psychiatry;
    const cKey = `${activeTab}:${isBook ? "b" : "c"}:${g.id}`;
    const cOpen = openTreeKeys.has(cKey) || (single && !openTreeKeys.has(`!${cKey}`));
    lastAccPayloads.set(cKey, { kind: "sharded-group", tabKey: activeTab, group: g });
    return `
      <div class="srch-acc-course ${cOpen ? "is-open" : ""}" data-srch-acc="${cKey}">
        <button type="button" class="srch-acc-course-head" data-srch-toggle="${cKey}" aria-expanded="${cOpen}">
          <span class="srch-acc-course-start">
            <img class="srch-item-art" src="${art}" alt="" width="28" height="28" loading="lazy" decoding="async" />
            <span class="srch-acc-course-title" ${isBook ? 'dir="ltr"' : ""}>${escapeHtml(title)}</span>
          </span>
          <span class="srch-acc-end">
            <span class="srch-acc-count"><bdi dir="ltr">${g.ids.length}</bdi></span>
            <span class="srch-acc-chev ico-slot-xs" aria-hidden="true">${Ico("chevronDown")}</span>
          </span>
        </button>
        <div class="srch-acc-body">
          <div class="srch-acc-inner srch-acc-chapters" data-srch-inner="${cKey}" data-sharded-lazy="${cOpen ? "1" : ""}">
            ${cOpen ? `<div class="srch-empty-guide" style="padding:10px;"><div class="srch-empty-title" style="font-size:12px;">در حال باز کردن...</div></div>` : ""}
          </div>
        </div>
      </div>
    `;
  }).join("");

  return `${headHtml}<div class="srch-scroll-body"><div class="srch-tree-wrap">${rowsHtml}</div></div>`;
}

/**
 * Primary async entry point for Hub search & Global search modal.
 * Fetches only meta.json (2.4 KB gz) + 1–2 tiny prefix shards (~9 KB gz each)!
 */
export async function renderSearchInto(container, rawQuery, filter = "", bindOpts = {}) {
  if (!container) return;
  const trimmed = String(rawQuery || "").trim();
  if (!trimmed) {
    container.innerHTML = "";
    activeShardedState = null;
    return;
  }

  const seq = ++activeQuerySeq;
  const qNorm = normalizeSearchText(trimmed);
  lastRawQuery = trimmed;
  if (qNorm !== lastTreeQuery) {
    lastTreeQuery = qNorm;
    openTreeKeys.clear();
    expandedLeafKeys.clear();
  }
  lastAccPayloads.clear();

  const res = await runShardedSearchCore(trimmed);
  if (seq !== activeQuerySeq) return; // stale query

  if (!res) {
    // Legacy fallback if meta.json unavailable
    container.innerHTML = renderSearchResultsHtml(trimmed, filter);
    bindSearchResultsActions(container, { ...bindOpts, query: trimmed });
    return;
  }

  activeShardedState = res;
  container.innerHTML = renderShardedShellHtml(res, filter);
  bindSearchResultsActions(container, { ...bindOpts, query: trimmed });

  // Hydrate any auto-opened or previously-opened course accordion asynchronously
  const openInners = container.querySelectorAll('[data-sharded-lazy="1"]');
  for (const inner of openInners) {
    const key = inner.dataset.srchInner;
    const payload = lastAccPayloads.get(key);
    if (!payload || payload.kind !== "sharded-group") continue;
    fetchAndBuildShardedGroupInner(payload.tabKey, payload.group, res).then((html) => {
      if (seq !== activeQuerySeq || !inner.isConnected) return;
      inner.removeAttribute("data-sharded-lazy");
      inner.innerHTML = html;
      bindSubtreeActions(inner, makeSubtreeBindOpts(bindOpts, trimmed));
    });
  }
}

function makeSubtreeBindOpts(bindOpts, activeQuery) {
  return {
    onNavigate: bindOpts.onNavigate,
    markPendingJump: () => {
      state.pendingSearchJump = activeQuery ? { query: activeQuery, ts: Date.now() } : null;
    }
  };
}

function renderPayloadInnerSync(key, payload) {
  if (!payload) return "";
  if (payload.kind === "sharded-lesson-ch") {
    return renderCappedList(key, payload.ch.items, (it) =>
      renderLessonLeafHtml(payload.tabKey, payload.courseId, payload.ch.unitId, it.lessonId, it.lessonIdx, it.title, it.isTitleHit)
    );
  }
  if (payload.kind === "sharded-quiz-ch") {
    return renderShardedQuizSubs(payload.courseId, payload.ch, payload.subs);
  }
  if (payload.kind === "sharded-quiz-sub") {
    return renderShardedQuizLeaves(payload.courseId, payload.sub, key);
  }
  if (payload.kind === "sharded-book-ch") {
    return renderCappedList(key, payload.ch.items, (m) => `
      <button type="button" class="srch-leaf-btn" data-srch-open-book="${payload.bookId}|${payload.ch.id}|${m.mid}">
        <span class="srch-leaf-num"><bdi dir="ltr">${m.microIndex || "•"}</bdi></span>
        <span class="srch-leaf-copy"><span class="srch-leaf-title">${escapeHtml(m.title)}</span></span>
      </button>
    `);
  }
  // Legacy fallback payloads
  if (payload.kind === "course") return renderCourseChaptersLegacy(payload.cNode, payload.modeKey, openTreeKeys);
  if (payload.kind === "course-ch") return renderCappedList(key, payload.ch.items, (h) => renderLessonLeafLegacy(h, payload.modeKey));
  if (payload.kind === "quiz-course") return renderQuizChaptersLegacy(payload.cNode, openTreeKeys);
  if (payload.kind === "quiz-ch") return renderQuizSubsLegacy(payload.cNode, payload.ch, openTreeKeys);
  if (payload.kind === "quiz-sub") return renderCappedList(key, payload.sub.items, (q) => renderQuizLeafLegacy(q));
  if (payload.kind === "practice-book") return renderPracticeChaptersLegacy(payload.bNode, openTreeKeys);
  if (payload.kind === "practice-ch") return renderCappedList(key, payload.ch.items, (m) => renderPracticeLeafLegacy(payload.bNode, payload.ch, m));
  return "";
}

async function launchQuestionDirectly(courseId, chapterId, lessonId, qId) {
  let qBundle = chapterId
    ? (state.courseChapterQuestionsCache.get(`${courseId}:${chapterId}`) || state.courseQuestionsCache.get(courseId))
    : state.courseQuestionsCache.get(courseId);
  if (!qBundle) {
    qBundle = chapterId
      ? await fetchCourseChapterQuestions(courseId, chapterId)
      : await fetchCourseQuestions(courseId);
  }
  const filtered = (qBundle?.questions || []).filter((q) => {
    if (chapterId && q.chapter_id !== chapterId) return false;
    if (lessonId && q.lesson_id !== lessonId) return false;
    return true;
  });
  const qIdx = Math.max(0, filtered.findIndex((q) => q.q_id === qId));
  state.selectedQuizCourseId = courseId;
  state.quizMode = "chapter";
  state.quizExamGroup = null;
  state.quizChapterId = chapterId;
  state.quizLessonId = lessonId || null;
  state.quizIndex = qIdx;
  state.quizPalettePage = Math.floor(qIdx / 20);
  state.quizPaletteOpen = false;
  state.quizShowMeta = false;
  state.quizCurrentPick = null;
  state.view = "quiz";
  hooks.render(true, true);
}

function bindSubtreeActions(scope, opts) {
  const { onNavigate, markPendingJump } = opts;

  scope.querySelectorAll("[data-srch-show-all]").forEach((btn) => {
    btn.onclick = (e) => {
      e.stopPropagation();
      const key = btn.dataset.srchShowAll;
      expandedLeafKeys.add(key);
      const inner = btn.closest("[data-srch-inner]");
      const payload = lastAccPayloads.get(key);
      if (inner && payload) {
        inner.innerHTML = renderPayloadInnerSync(key, payload);
        bindSubtreeActions(inner, opts);
      }
    };
  });

  scope.querySelectorAll("[data-srch-toggle]").forEach((btn) => {
    btn.onclick = () => {
      const key = btn.dataset.srchToggle;
      const box = btn.closest("[data-srch-acc]");
      if (!box) return;
      const willOpen = !box.classList.contains("is-open");
      if (willOpen) {
        openTreeKeys.add(key);
        openTreeKeys.delete(`!${key}`);
        const safeKey = typeof CSS !== "undefined" && CSS.escape ? CSS.escape(key) : key.replace(/"/g, '\\"');
        const inner = box.querySelector(`[data-srch-inner="${safeKey}"]`);
        if (inner && !inner.childElementCount) {
          const payload = lastAccPayloads.get(key);
          if (payload && payload.kind === "sharded-group" && activeShardedState) {
            const snapSeq = activeQuerySeq;
            inner.innerHTML = `<div class="srch-empty-guide" style="padding:10px;"><div class="srch-empty-title" style="font-size:12px;">در حال باز کردن...</div></div>`;
            fetchAndBuildShardedGroupInner(payload.tabKey, payload.group, activeShardedState).then((html) => {
              if (snapSeq !== activeQuerySeq || !inner.isConnected) return;
              inner.innerHTML = html;
              bindSubtreeActions(inner, opts);
            });
          } else if (payload) {
            inner.innerHTML = renderPayloadInnerSync(key, payload);
            bindSubtreeActions(inner, opts);
          }
        }
      } else {
        openTreeKeys.delete(key);
        openTreeKeys.add(`!${key}`);
      }
      box.classList.toggle("is-open", willOpen);
      btn.setAttribute("aria-expanded", String(willOpen));
    };
  });

  scope.querySelectorAll("[data-srch-open-lesson]").forEach((btn) => {
    btn.onclick = async () => {
      const [modeRaw, cId, uId, lId] = btn.dataset.srchOpenLesson.split("|");
      const mode = modeRaw === "micro" ? "micro" : "comprehensive";
      markPendingJump();
      onNavigate?.();
      if (lId) await openCourseLessonById(cId, uId, lId, mode, 0);
      else await openCourseUnit(cId, uId, mode, 0, 0, true);
    };
  });

  scope.querySelectorAll("[data-srch-jump-q]").forEach((btn) => {
    btn.onclick = async () => {
      const [cId, chId, lId, qId] = btn.dataset.srchJumpQ.split("|");
      state.pendingSearchJump = null;
      onNavigate?.();
      await launchQuestionDirectly(cId, chId, lId, qId);
    };
  });

  scope.querySelectorAll("[data-srch-open-book]").forEach((btn) => {
    btn.onclick = async () => {
      const [bId, chId, mid] = btn.dataset.srchOpenBook.split("|");
      markPendingJump();
      onNavigate?.();
      if (mid) {
        if (bId === "mcgee") await openMicroById(mid, 0);
        else await openBookMicroById(bId, mid, 0);
      } else {
        if (bId === "mcgee") await openChapter(chId, 0, 0, true);
        else await openBookChapter(bId, chId, 0, 0, true);
      }
    };
  });
}

export function bindSearchResultsActions(container, { onNavigate, onSuggestion, onFilter, query } = {}) {
  if (!container) return;
  const activeQuery = String(query ?? lastRawQuery ?? "").trim();
  const opts = makeSubtreeBindOpts({ onNavigate }, activeQuery);

  container.querySelectorAll("[data-srch-suggestion]").forEach((btn) => {
    btn.onclick = () => onSuggestion?.(btn.dataset.srchSuggestion);
  });
  container.querySelectorAll("[data-srch-filter]").forEach((btn) => {
    btn.onclick = () => onFilter?.(btn.dataset.srchFilter);
  });
  bindSubtreeActions(container, opts);
}

/* ============================================================================
 * Legacy In-Memory Index (preserved for unit tests & non-sharded fallback)
 * ============================================================================ */

function stripMarkdownFast(md) {
  return String(md || "")
    .replace(/!\[[^\]]*\]\([^)]+\)/g, " ")
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/[#>*_`~|\[\]()]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractHeadings(md) {
  const out = [];
  if (!md) return out;
  HEADING_RE.lastIndex = 0;
  let m;
  while ((m = HEADING_RE.exec(md)) !== null) {
    const clean = cleanTitle(m[1].replace(/[*_`]/g, "").trim());
    if (clean && clean.length >= 2) out.push(clean);
  }
  return out;
}

function buildSnippet(plainText, plainNorm, normQuery, maxLen = 84) {
  const raw = String(plainText || "");
  if (!raw) return "";
  const norm = plainNorm || normalizeSearchText(raw);
  const idx = norm.indexOf(normQuery);
  if (idx < 0) return raw.length > maxLen ? `${raw.slice(0, maxLen)}…` : raw;
  const approxRatio = raw.length / Math.max(1, norm.length);
  const center = Math.floor(idx * approxRatio);
  const half = Math.floor(maxLen / 2);
  let start = Math.max(0, center - half);
  let end = Math.min(raw.length, start + maxLen);
  return `${start > 0 ? "…" : ""}${raw.slice(start, end).trim()}${end < raw.length ? "…" : ""}`;
}

function addVocab(vocabMap, rawText, weight = 1) {
  if (!rawText) return;
  const cleaned = String(rawText).replace(/[`*_#\[\]()]/g, " ");
  TOKEN_RE.lastIndex = 0;
  let m;
  while ((m = TOKEN_RE.exec(cleaned)) !== null) {
    const display = m[0];
    if (display.length < 3 || /^\d+$/.test(display)) continue;
    const norm = normalizeSearchText(display).replace(/\s+/g, "");
    if (norm.length < 3 || STOP_WORDS.has(norm)) continue;
    const prev = vocabMap.get(norm);
    if (prev) {
      prev.freq += weight;
      if (weight > prev.maxW) { prev.maxW = weight; prev.display = display; }
    } else {
      vocabMap.set(norm, { norm, display, freq: weight, maxW: weight });
    }
  }
}

function getPreparsedUnit(unitData) {
  let cached = unitIndexCache.get(unitData);
  if (cached) return cached;
  const parseList = (list) => (list || []).map((l, li) => {
    const lTitle = cleanTitle(l.title || "");
    const headingsRaw = extractHeadings(l.markdown);
    const plain = stripMarkdownFast(l.markdown);
    return {
      lessonId: l.lesson_id,
      lessonIndex: Number(l.index) || (li + 1),
      title: lTitle,
      titleNorm: normalizeSearchText(lTitle),
      headingsRaw,
      headings: headingsRaw.map((h) => ({ raw: h, norm: normalizeSearchText(h) })),
      plain,
      plainNorm: normalizeSearchText(plain)
    };
  });
  cached = { comp: parseList(unitData.comprehensive_lessons), micro: parseList(unitData.micro_lessons) };
  unitIndexCache.set(unitData, cached);
  return cached;
}

function getPreparsedQuestions(qBundle) {
  let cached = qBundleIndexCache.get(qBundle);
  if (cached) return cached;
  const list = Array.isArray(qBundle?.questions) ? qBundle.questions : [];
  cached = list.map((q) => {
    const tags = Array.isArray(q.topic_tags) ? q.topic_tags.map((t) => cleanTitle(t)).filter(Boolean) : [];
    const stem = String(q.stem || "").replace(/\s+/g, " ").trim();
    const tagsStr = tags.join(" · ");
    return {
      qId: q.q_id,
      chapterId: q.chapter_id,
      lessonId: q.lesson_id || "",
      stemShort: stem.length > 96 ? `${stem.slice(0, 96)}…` : stem,
      stemNorm: normalizeSearchText(stem),
      tags,
      tagsStr,
      tagsNorm: normalizeSearchText(tagsStr),
      examLabel: q.exam_label || q.exam_type || "آزمون"
    };
  });
  qBundleIndexCache.set(qBundle, cached);
  return cached;
}

function getPreparsedBook(bIdx) {
  let cached = bookIndexCacheMeta.get(bIdx);
  if (cached) return cached;
  const items = [];
  for (const part of (Array.isArray(bIdx?.parts) ? bIdx.parts : [])) {
    const partName = cleanTitle(part.title_fa || part.title || "");
    const partNum = Number(part.index) || 0;
    for (const ch of (part.chapters || [])) {
      const chName = cleanTitle(ch.title_fa || ch.title || "");
      const chNum = Number(ch.number) || 0;
      items.push({
        isChapter: true, partId: part.id, partNum, partName, chId: ch.id, chNum, chName, mid: "", microIndex: 0,
        title: `فصل ${ch.number}: ${chName}`,
        titleNorm: normalizeSearchText(`${ch.title || ""} ${chName}`),
        ctxNorm: normalizeSearchText(`${ch.title || ""} ${chName} ${partName}`)
      });
      (ch.micro_titles || []).forEach((m, mi) => {
        const mTitle = cleanTitle(m.title || "");
        items.push({
          isChapter: false, partId: part.id, partNum, partName, chId: ch.id, chNum, chName, mid: m.id, microIndex: mi + 1,
          title: mTitle, titleNorm: normalizeSearchText(mTitle), ctxNorm: normalizeSearchText(`${mTitle} ${chName} ${partName}`)
        });
      });
    }
  }
  cached = items;
  bookIndexCacheMeta.set(bIdx, cached);
  return cached;
}

function computeCacheSignature() {
  return `${state.courseIndexCache.size}:${state.courseChapterCache.size}:${state.courseQuestionsCache.size}:${state.bookIndexCache.size + (state.index?.parts?.length ? 1 : 0)}`;
}

export function buildSearchIndex() {
  const compLessons = [];
  const microLessons = [];
  const quizItems = [];
  const practiceItems = [];
  const vocabMap = new Map();

  for (const c of AVAILABLE_COURSES) {
    const idx = state.courseIndexCache.get(c.id);
    const chList = Array.isArray(idx?.chapters) ? idx.chapters : [];
    const chMetaById = new Map();
    const lessonMetaByUnitAndId = new Map();

    for (const ch of chList) {
      chMetaById.set(ch.unit_id, ch);
      const chTitle = cleanTitle(ch.title_fa || ch.title || "");
      const chTitleNorm = normalizeSearchText(chTitle);
      addVocab(vocabMap, chTitle, 8);
      const unitData = state.courseChapterCache.get(`${c.id}:${ch.unit_id}`);
      if (!unitData) continue;
      const parsed = getPreparsedUnit(unitData);
      for (const [list, target, modeKey] of [[parsed.comp, compLessons, "comp"], [parsed.micro, microLessons, "micro"]]) {
        for (const p of list) {
          const lk = `${ch.unit_id}:${p.lessonId}`;
          if (!lessonMetaByUnitAndId.has(lk)) lessonMetaByUnitAndId.set(lk, { title: p.title, titleNorm: p.titleNorm, index: p.lessonIndex });
          addVocab(vocabMap, p.title, 10);
          for (const h of p.headingsRaw) addVocab(vocabMap, h, 4);
          target.push({
            mode: modeKey, isChapterStub: false, courseId: c.id, courseFa: c.titleFa, unitId: ch.unit_id,
            chapterNum: Number(ch.number) || 0, chapterTitle: chTitle, lessonId: p.lessonId, lessonIndex: p.lessonIndex,
            title: p.title, titleNorm: p.titleNorm, ctxNorm: `${p.titleNorm} ${chTitleNorm}`,
            headings: p.headings, plain: p.plain, plainNorm: p.plainNorm, art: c.art
          });
        }
      }
    }

    const qBundle = state.courseQuestionsCache.get(c.id);
    if (qBundle) {
      for (const pq of getPreparsedQuestions(qBundle)) {
        const chMeta = chMetaById.get(pq.chapterId);
        const chTitle = cleanTitle(chMeta?.title_fa || chMeta?.title || "");
        const lessonMeta = pq.lessonId ? lessonMetaByUnitAndId.get(`${pq.chapterId}:${pq.lessonId}`) : null;
        if (pq.tagsStr) addVocab(vocabMap, pq.tagsStr, 7);
        quizItems.push({
          courseId: c.id, courseFa: c.titleFa, chapterId: pq.chapterId, chapterNum: Number(chMeta?.number) || 0, chapterTitle: chTitle,
          lessonId: pq.lessonId, subtopicKey: pq.lessonId || `tag:${normalizeSearchText(pq.tags[0] || "other")}`,
          subtopicTitle: lessonMeta?.title || pq.tags[0] || "سوالات متفرقه", subtopicIndex: lessonMeta?.index || 999,
          qId: pq.qId, art: c.art, title: pq.stemShort, stemNorm: pq.stemNorm, tagsNorm: pq.tagsNorm,
          lessonTitleNorm: lessonMeta?.titleNorm || "", examLabel: pq.examLabel
        });
      }
    }
  }

  for (const book of PRACTICE_RESOURCES) {
    const bIdx = book.id === "mcgee" ? state.index : state.bookIndexCache.get(book.id);
    if (!Array.isArray(bIdx?.parts)) continue;
    for (const p of getPreparsedBook(bIdx)) {
      addVocab(vocabMap, p.isChapter ? p.chName : p.title, p.isChapter ? 7 : 6);
      practiceItems.push({ ...p, bookId: book.id, bookFa: book.titleFa, bookArt: book.art, art: book.id === "mcgee" ? (PART_WEB_ICONS[p.partId] || book.art) : book.art });
    }
  }

  const vocab = [...vocabMap.values()].sort((a, b) => b.freq - a.freq);
  const vocabByLen = new Map();
  const vocabByFirstChar = new Map();
  for (const v of vocab) {
    const lb = vocabByLen.get(v.norm.length) || [];
    lb.push(v);
    vocabByLen.set(v.norm.length, lb);
    const cb = vocabByFirstChar.get(v.norm[0]) || [];
    cb.push(v);
    vocabByFirstChar.set(v.norm[0], cb);
  }
  lastIndexedCountsSig = computeCacheSignature();
  indexDirty = false;
  searchIndex = { compLessons, microLessons, quizItems, practiceItems, vocab, vocabMap, vocabByLen, vocabByFirstChar };
  return searchIndex;
}

function getFreshIndex() {
  if (!searchIndex || indexDirty || computeCacheSignature() !== lastIndexedCountsSig) return buildSearchIndex();
  return searchIndex;
}

export function rebuildSearchIndex() {
  indexDirty = true;
  return buildSearchIndex();
}

export function suggestTerms(rawQuery, max = 5, allowFuzzy = true) {
  const idx = getFreshIndex();
  const qNorm = normalizeSearchText(rawQuery);
  if (!qNorm) return [];
  const tokens = qNorm.split(" ").filter((t) => t.length >= 2);
  if (!tokens.length) return [];
  const target = tokens[tokens.length - 1];
  const out = [];
  const seen = new Set();
  const bucket = idx.vocabByFirstChar.get(target[0]) || [];
  for (const entry of bucket) {
    if (entry.norm.length > target.length && entry.norm.startsWith(target) && !seen.has(entry.norm)) {
      seen.add(entry.norm);
      out.push(entry.display);
      if (out.length >= max) return out;
    }
  }
  if (!allowFuzzy || target.length < 4) return out;
  const maxDist = target.length <= 5 ? 1 : 2;
  const candidates = [];
  for (let len = Math.max(3, target.length - maxDist); len <= target.length + maxDist; len += 1) {
    for (const entry of (idx.vocabByLen.get(len) || [])) {
      if (entry.norm === target || seen.has(entry.norm)) continue;
      const dist = damerauLevenshtein(target, entry.norm, maxDist);
      if (dist <= maxDist) candidates.push({ term: entry.display, norm: entry.norm, rankScore: dist - (entry.norm[0] === target[0] ? 0.35 : 0), freq: entry.freq });
    }
  }
  candidates.sort((a, b) => a.rankScore - b.rankScore || b.freq - a.freq);
  for (const c of candidates) {
    if (!seen.has(c.norm)) { seen.add(c.norm); out.push(c.term); if (out.length >= max) break; }
  }
  return out;
}

function scoreField(normText, tokens, fullQuery, baseScore) {
  if (!normText) return 0;
  for (let i = 0; i < tokens.length; i += 1) if (!normText.includes(tokens[i])) return 0;
  let bonus = 0;
  if (normText === fullQuery) bonus = 24;
  else if (normText.startsWith(fullQuery)) bonus = 16;
  else if (normText.includes(` ${fullQuery}`)) bonus = 12;
  else if (normText.includes(fullQuery)) bonus = 8;
  return baseScore + bonus;
}

export function runFullSearch(rawQuery, opts = {}) {
  const qNorm = normalizeSearchText(rawQuery);
  if (!qNorm) return { total: 0, counts: { comp: 0, micro: 0, quiz: 0, practice: 0 }, groups: { comp: [], micro: [], quiz: [], practice: [] }, trees: { comp: [], micro: [], quiz: [], practice: [] }, suggestions: [] };
  const idx = getFreshIndex();
  const tokens = qNorm.split(" ").filter(Boolean);
  const includeBody = opts.includeBody !== false && qNorm.length >= 2;

  const searchLessonList = (list, modeKey) => {
    const out = [];
    for (const l of list) {
      let bestScore = scoreField(l.titleNorm, tokens, qNorm, 100);
      let matchMeta = bestScore ? "مبحث" : "";
      let snippet = "";
      if (!bestScore && tokens.every((t) => l.ctxNorm.includes(t))) { bestScore = 80; matchMeta = "فصل"; }
      if (!bestScore) {
        for (const h of l.headings) {
          const hs = scoreField(h.norm, tokens, qNorm, 48);
          if (hs > bestScore) { bestScore = hs; matchMeta = "سرتیتر"; snippet = h.raw; }
        }
      }
      if (!bestScore && includeBody && l.plainNorm && tokens.every((t) => l.plainNorm.includes(t))) {
        bestScore = 26; matchMeta = "متن درس"; snippet = buildSnippet(l.plain, l.plainNorm, qNorm);
      }
      if (bestScore > 0) out.push({ kind: modeKey, score: bestScore, courseId: l.courseId, courseFa: l.courseFa, unitId: l.unitId, chapterNum: l.chapterNum, chapterTitle: l.chapterTitle, lessonId: l.lessonId, lessonIndex: l.lessonIndex, art: l.art, title: l.title, matchMeta, snippet });
    }
    return out;
  };

  const compHits = searchLessonList(idx.compLessons, "comp");
  const microHits = searchLessonList(idx.microLessons, "micro");
  const quizHits = [];
  for (const q of idx.quizItems) {
    const tagScore = scoreField(q.tagsNorm, tokens, qNorm, 80);
    const lessonScore = q.lessonTitleNorm ? scoreField(q.lessonTitleNorm, tokens, qNorm, 74) : 0;
    const stemScore = scoreField(q.stemNorm, tokens, qNorm, 60);
    const score = Math.max(tagScore, lessonScore, stemScore);
    if (score > 0) quizHits.push({ kind: "quiz", score, courseId: q.courseId, courseFa: q.courseFa, chapterId: q.chapterId, chapterNum: q.chapterNum, chapterTitle: q.chapterTitle, lessonId: q.lessonId, subtopicKey: q.subtopicKey, subtopicTitle: q.subtopicTitle, subtopicIndex: q.subtopicIndex, qId: q.qId, art: q.art, title: q.title, examLabel: q.examLabel });
  }
  const practiceHits = [];
  for (const p of idx.practiceItems) {
    const s = p.isChapter ? scoreField(p.titleNorm, tokens, qNorm, 84) : (scoreField(p.titleNorm, tokens, qNorm, 94) || (tokens.every((t) => p.ctxNorm.includes(t)) ? 60 : 0));
    if (s > 0) practiceHits.push({ kind: "practice", score: s, bookId: p.bookId, bookFa: p.bookFa, bookArt: p.bookArt, chId: p.chId, chNum: p.chNum, chName: p.chName, mid: p.mid, microIndex: p.microIndex, art: p.art, title: p.title, isChapter: p.isChapter });
  }

  const buildCourseTree = (hits) => {
    const m = new Map();
    for (const h of hits) {
      let c = m.get(h.courseId);
      if (!c) { c = { id: h.courseId, title: h.courseFa, art: h.art, count: 0, chapters: new Map() }; m.set(h.courseId, c); }
      c.count += 1;
      let ch = c.chapters.get(h.unitId);
      if (!ch) { ch = { id: h.unitId, num: h.chapterNum, title: h.chapterTitle, count: 0, items: [] }; c.chapters.set(h.unitId, ch); }
      ch.count += 1; ch.items.push(h);
    }
    return [...m.values()].sort((a, b) => b.count - a.count).map((c) => ({ ...c, chapters: [...c.chapters.values()].sort((a, b) => a.num - b.num) }));
  };
  const buildQuizTree = (hits) => {
    const m = new Map();
    for (const h of hits) {
      let c = m.get(h.courseId);
      if (!c) { c = { id: h.courseId, title: h.courseFa, art: h.art, count: 0, chapters: new Map() }; m.set(h.courseId, c); }
      c.count += 1;
      let ch = c.chapters.get(h.chapterId);
      if (!ch) { ch = { id: h.chapterId, num: h.chapterNum, title: h.chapterTitle, count: 0, subtopics: new Map() }; c.chapters.set(h.chapterId, ch); }
      ch.count += 1;
      let s = ch.subtopics.get(h.subtopicKey);
      if (!s) { s = { id: h.subtopicKey, title: h.subtopicTitle, index: h.subtopicIndex, items: [] }; ch.subtopics.set(h.subtopicKey, s); }
      s.items.push(h);
    }
    return [...m.values()].sort((a, b) => b.count - a.count).map((c) => ({ ...c, chapters: [...c.chapters.values()].sort((a, b) => a.num - b.num).map((ch) => ({ ...ch, subtopics: [...ch.subtopics.values()] })) }));
  };
  const buildPracticeTree = (hits) => {
    const m = new Map();
    for (const h of hits) {
      let b = m.get(h.bookId);
      if (!b) { b = { id: h.bookId, title: h.bookFa, art: h.bookArt, count: 0, chapters: new Map() }; m.set(h.bookId, b); }
      b.count += 1;
      let ch = b.chapters.get(h.chId);
      if (!ch) { ch = { id: h.chId, num: h.chNum, title: h.chName, count: 0, items: [] }; b.chapters.set(h.chId, ch); }
      ch.count += 1;
      if (!h.isChapter) ch.items.push(h);
    }
    return [...m.values()].sort((a, b) => b.count - a.count).map((b) => ({ ...b, chapters: [...b.chapters.values()].sort((a, b) => a.num - b.num) }));
  };

  const counts = { comp: compHits.length, micro: microHits.length, quiz: quizHits.length, practice: practiceHits.length };
  const total = counts.comp + counts.micro + counts.quiz + counts.practice;
  const needSuggestions = total === 0 || (tokens[tokens.length - 1].length >= 2 && tokens[tokens.length - 1].length <= 6);
  const suggestions = needSuggestions ? suggestTerms(rawQuery, 5, (opts.allowFuzzy !== false) && total === 0) : [];
  return {
    total, counts,
    groups: { comp: compHits, micro: microHits, quiz: quizHits, practice: practiceHits },
    trees: { comp: buildCourseTree(compHits), micro: buildCourseTree(microHits), quiz: buildQuizTree(quizHits), practice: buildPracticeTree(practiceHits) },
    suggestions
  };
}

function renderLessonLeafLegacy(h, modeRaw) {
  return `<button type="button" class="srch-leaf-btn" data-srch-open-lesson="${modeRaw}|${h.courseId}|${h.unitId}|${h.lessonId}"><span class="srch-leaf-num"><bdi dir="ltr">${h.lessonIndex || "•"}</bdi></span><span class="srch-leaf-copy"><span class="srch-leaf-title">${escapeHtml(h.title)}</span>${h.snippet ? `<span class="srch-item-snippet">${escapeHtml(h.snippet)}</span>` : ""}</span></button>`;
}
function renderQuizLeafLegacy(q) {
  return `<button type="button" class="srch-leaf-btn is-quiz-leaf" data-srch-jump-q="${q.courseId}|${q.chapterId}|${q.lessonId}|${q.qId}"><span class="srch-q-dot" aria-hidden="true">${Ico("quiz")}</span><span class="srch-leaf-copy"><span class="srch-leaf-title">${escapeHtml(q.title)}</span><span class="srch-leaf-meta">${escapeHtml(q.examLabel)}</span></span></button>`;
}
function renderPracticeLeafLegacy(bNode, ch, m) {
  return `<button type="button" class="srch-leaf-btn" data-srch-open-book="${bNode.id}|${ch.id}|${m.mid}"><span class="srch-leaf-num"><bdi dir="ltr">${m.microIndex || "•"}</bdi></span><span class="srch-leaf-copy"><span class="srch-leaf-title">${escapeHtml(m.title)}</span></span></button>`;
}
function renderCourseChaptersLegacy(cNode, modeKey, openKeys) {
  return cNode.chapters.map((ch) => {
    const chKey = `${modeKey}:ch:${cNode.id}:${ch.id}`;
    const chOpen = openKeys.has(chKey);
    lastAccPayloads.set(chKey, { kind: "course-ch", modeKey, ch });
    return `<div class="srch-acc-ch ${chOpen ? "is-open" : ""}" data-srch-acc="${chKey}"><button type="button" class="srch-acc-ch-head" data-srch-toggle="${chKey}"><span class="srch-acc-ch-title">فصل <bdi dir="ltr">${ch.num}</bdi>: ${escapeHtml(ch.title)}</span><span class="srch-acc-end"><span class="srch-acc-count"><bdi dir="ltr">${ch.count}</bdi></span><span class="srch-acc-chev ico-slot-xs" aria-hidden="true">${Ico("chevronDown")}</span></span></button><div class="srch-acc-body"><div class="srch-acc-inner" data-srch-inner="${chKey}">${chOpen ? renderCappedList(chKey, ch.items, (h) => renderLessonLeafLegacy(h, modeKey)) : ""}</div></div></div>`;
  }).join("");
}
function renderQuizSubsLegacy(cNode, ch, openKeys) {
  return ch.subtopics.map((sub) => {
    const sKey = `quiz:s:${cNode.id}:${ch.id}:${sub.id}`;
    const sOpen = openKeys.has(sKey);
    lastAccPayloads.set(sKey, { kind: "quiz-sub", sub });
    return `<div class="srch-acc-sub ${sOpen ? "is-open" : ""}" data-srch-acc="${sKey}"><button type="button" class="srch-acc-sub-head" data-srch-toggle="${sKey}"><span class="srch-acc-sub-title">${escapeHtml(sub.title)}</span><span class="srch-acc-end"><span class="srch-acc-count"><bdi dir="ltr">${sub.items.length}</bdi></span><span class="srch-acc-chev ico-slot-xs" aria-hidden="true">${Ico("chevronDown")}</span></span></button><div class="srch-acc-body"><div class="srch-acc-inner" data-srch-inner="${sKey}">${sOpen ? renderCappedList(sKey, sub.items, renderQuizLeafLegacy) : ""}</div></div></div>`;
  }).join("");
}
function renderQuizChaptersLegacy(cNode, openKeys) {
  return cNode.chapters.map((ch) => {
    const chKey = `quiz:ch:${cNode.id}:${ch.id}`;
    const chOpen = openKeys.has(chKey);
    lastAccPayloads.set(chKey, { kind: "quiz-ch", cNode, ch });
    return `<div class="srch-acc-ch ${chOpen ? "is-open" : ""}" data-srch-acc="${chKey}"><button type="button" class="srch-acc-ch-head" data-srch-toggle="${chKey}"><span class="srch-acc-ch-title">فصل <bdi dir="ltr">${ch.num}</bdi>: ${escapeHtml(ch.title)}</span><span class="srch-acc-end"><span class="srch-acc-count"><bdi dir="ltr">${ch.count}</bdi></span><span class="srch-acc-chev ico-slot-xs" aria-hidden="true">${Ico("chevronDown")}</span></span></button><div class="srch-acc-body"><div class="srch-acc-inner srch-acc-subs" data-srch-inner="${chKey}">${chOpen ? renderQuizSubsLegacy(cNode, ch, openKeys) : ""}</div></div></div>`;
  }).join("");
}
function renderPracticeChaptersLegacy(bNode, openKeys) {
  return bNode.chapters.map((ch) => {
    const chKey = `practice:ch:${bNode.id}:${ch.id}`;
    const chOpen = openKeys.has(chKey);
    lastAccPayloads.set(chKey, { kind: "practice-ch", bNode, ch });
    return `<div class="srch-acc-ch ${chOpen ? "is-open" : ""}" data-srch-acc="${chKey}"><button type="button" class="srch-acc-ch-head" data-srch-toggle="${chKey}"><span class="srch-acc-ch-title">فصل <bdi dir="ltr">${ch.num}</bdi>: ${escapeHtml(ch.title)}</span><span class="srch-acc-end"><span class="srch-acc-count"><bdi dir="ltr">${ch.items.length}</bdi></span><span class="srch-acc-chev ico-slot-xs" aria-hidden="true">${Ico("chevronDown")}</span></span></button><div class="srch-acc-body"><div class="srch-acc-inner" data-srch-inner="${chKey}">${chOpen ? renderCappedList(chKey, ch.items, (m) => renderPracticeLeafLegacy(bNode, ch, m)) : ""}</div></div></div>`;
  }).join("");
}

export function renderSearchResultsHtml(rawQuery, filter = "", opts = {}) {
  const trimmed = rawQuery.trim();
  if (!trimmed) return "";
  lastAccPayloads.clear();
  const res = runFullSearch(trimmed, opts);
  const activeTab = resolveActiveTab(res.counts, filter);
  const tabsHtml = `<div class="srch-filter-row" role="tablist">${SEARCH_TABS.map((t) => `<button type="button" role="tab" aria-selected="${activeTab === t.key}" class="srch-ftab ${activeTab === t.key ? "active" : ""}" data-srch-filter="${t.key}"><span dir="ltr">${t.label}</span><span class="srch-ftab-cnt"><bdi dir="ltr">${res.counts[t.key]}</bdi></span></button>`).join("")}</div>`;
  const suggestHtml = res.suggestions.length ? `<div class="srch-suggest-row">${res.suggestions.map((term) => `<button type="button" class="srch-chip" data-srch-suggestion="${escapeHtml(term)}">${escapeHtml(term)}</button>`).join("")}</div>` : "";
  const headHtml = `<div class="srch-panel-head">${tabsHtml}${suggestHtml}</div>`;
  const activeTree = res.trees[activeTab] || [];
  if (!activeTree.length) return `${headHtml}<div class="srch-scroll-body"><div class="srch-empty-guide"><div class="srch-empty-title">نتیجه‌ای پیدا نشد.</div></div></div>`;
  const treeHtml = activeTree.map((node) => {
    const key = `${activeTab}:${activeTab === "practice" ? "b" : "c"}:${node.id}`;
    const open = openTreeKeys.has(key) || (activeTree.length === 1 && !openTreeKeys.has(`!${key}`));
    lastAccPayloads.set(key, { kind: activeTab === "quiz" ? "quiz-course" : (activeTab === "practice" ? "practice-book" : "course"), modeKey: activeTab, cNode: node, bNode: node });
    const inner = open ? (activeTab === "quiz" ? renderQuizChaptersLegacy(node, openTreeKeys) : (activeTab === "practice" ? renderPracticeChaptersLegacy(node, openTreeKeys) : renderCourseChaptersLegacy(node, activeTab, openTreeKeys))) : "";
    return `<div class="srch-acc-course ${open ? "is-open" : ""}" data-srch-acc="${key}"><button type="button" class="srch-acc-course-head" data-srch-toggle="${key}"><span class="srch-acc-course-start"><img class="srch-item-art" src="${node.art || SECTION_ART.psychiatry}" alt="" width="28" height="28" /><span class="srch-acc-course-title">${escapeHtml(node.title)}</span></span><span class="srch-acc-end"><span class="srch-acc-count"><bdi dir="ltr">${node.count}</bdi></span><span class="srch-acc-chev ico-slot-xs" aria-hidden="true">${Ico("chevronDown")}</span></span></button><div class="srch-acc-body"><div class="srch-acc-inner srch-acc-chapters" data-srch-inner="${key}">${inner}</div></div></div>`;
  }).join("");
  return `${headHtml}<div class="srch-scroll-body"><div class="srch-tree-wrap">${treeHtml}</div></div>`;
}
