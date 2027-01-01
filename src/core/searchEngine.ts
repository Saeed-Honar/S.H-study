/* O(1)-Scaling Sharded Search Engine: 2-char-prefix inverted index + lazy doc chunks */

export type SearchTabKey = "comp" | "micro" | "quiz" | "practice";

export const SEARCH_TABS: Array<{ key: SearchTabKey; label: string }> = [
  { key: "comp", label: "Deep" },
  { key: "micro", label: "Flash" },
  { key: "quiz", label: "Quiz" },
  { key: "practice", label: "M.D" }
];

const STOP_WORDS = new Set([
  "در", "از", "به", "با", "که", "را", "این", "آن", "های", "ها", "است", "بود", "شود", "می", "برای", "تا", "بر", "یا", "هم", "اگر", "اما", "ولی", "پس", "چون", "چه", "کل", "یک", "دو", "سه",
  "the", "and", "for", "with", "that", "this", "from", "are", "was", "were", "have", "has", "not", "but", "can", "into", "more", "than", "when", "who"
]);

export type SearchRangeTuple = [string, number, number, number?];

export interface SearchMeta {
  v: number;
  numShards?: number;
  qChunkSize?: number;
  chapters: Record<string, Array<[string, number, string]>>;
  ranges: {
    comp?: SearchRangeTuple[];
    micro?: SearchRangeTuple[];
    quiz?: SearchRangeTuple[];
    practice?: SearchRangeTuple[];
  };
}

interface SearchShard {
  t?: Record<string, number[]>;
  b?: Record<string, number[]>;
}

export interface SearchHitGroup {
  id: string;
  start: number;
  end: number;
  chunkSize: number;
  ids: number[];
}

export interface ShardedSearchResult {
  query: string;
  total: number;
  counts: Record<SearchTabKey, number>;
  groups: Record<SearchTabKey, SearchHitGroup[]>;
  titleHitSet: Set<number>;
  suggestions: string[];
}

export interface SearchLessonLeaf {
  lessonId: string;
  lessonIdx: number;
  title: string;
  isTitleHit: boolean;
}

export interface SearchLessonChapterGroup {
  unitId: string;
  num: number;
  title: string;
  items: SearchLessonLeaf[];
}

export interface SearchQuizSubtopic {
  id: string;
  title: string;
  index: number;
  items: Array<{
    unitId: string;
    lessonId: string;
    qId: string;
    stem: string;
    examLabel: string;
  }>;
}

export interface SearchQuizChapterGroup {
  unitId: string;
  num: number;
  title: string;
  count: number;
  subtopics: SearchQuizSubtopic[];
}

export interface SearchBookChapterGroup {
  id: string;
  num: number;
  title: string;
  partId: string;
  items: Array<{ mid: string; microIndex: number; title: string }>;
}

let searchMeta: SearchMeta | null = null;
let metaPromise: Promise<SearchMeta | null> | null = null;
let shardRetryAfter = 0;
const shardCache = new Map<number, SearchShard | null>();
const shardInFlight = new Map<number, Promise<SearchShard | null>>();
const docChunkCache = new Map<string, unknown>();
const docChunkInFlight = new Map<string, Promise<unknown>>();

let dlPrev2 = new Uint16Array(64);
let dlPrev1 = new Uint16Array(64);
let dlCurr = new Uint16Array(64);

export function normalizeSearchText(str: unknown): string {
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

export function damerauLevenshtein(a: string, b: string, maxDist = 2): number {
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

function prefixShard(tok: string, numShards = 64): number {
  const p = tok.slice(0, 2);
  let h = 2166136261;
  for (let i = 0; i < p.length; i += 1) {
    h = Math.imul(h ^ p.charCodeAt(i), 16777619);
  }
  return (h >>> 0) % numShards;
}

function deltaDecode(arr: number[]): number[] {
  const out = new Array<number>(arr.length);
  let acc = 0;
  for (let i = 0; i < arr.length; i += 1) {
    acc += arr[i];
    out[i] = acc;
  }
  return out;
}

async function fetchJsonCached<T, K>(
  url: string,
  cacheMap: Map<K, T | null>,
  inFlightMap: Map<K, Promise<T | null>>,
  key: K
): Promise<T | null> {
  if (cacheMap.has(key)) return cacheMap.get(key) ?? null;
  if (inFlightMap.has(key)) return inFlightMap.get(key) ?? null;
  const p = (async () => {
    try {
      const resp = await fetch(url);
      if (!resp.ok) return null;
      const data = (await resp.json()) as T;
      cacheMap.set(key, data);
      return data;
    } catch {
      return null;
    } finally {
      inFlightMap.delete(key);
    }
  })();
  inFlightMap.set(key, p);
  return p;
}

export async function ensureSearchMeta(): Promise<SearchMeta | null> {
  if (searchMeta) return searchMeta;
  if (shardRetryAfter > Date.now()) return null;
  if (metaPromise) return metaPromise;
  metaPromise = (async () => {
    try {
      const resp = await fetch("data/search/meta.json");
      if (!resp.ok) {
        shardRetryAfter = Date.now() + 30_000;
        return null;
      }
      const data = (await resp.json()) as SearchMeta;
      if (data && data.v === 2 && data.ranges) {
        searchMeta = data;
        shardRetryAfter = 0;
        return data;
      }
      shardRetryAfter = Date.now() + 30_000;
      return null;
    } catch {
      shardRetryAfter = Date.now() + 30_000;
      return null;
    } finally {
      metaPromise = null;
    }
  })();
  return metaPromise;
}

function getQueryTokens(rawQuery: string): string[] {
  const norm = normalizeSearchText(rawQuery);
  if (!norm) return [];
  const rawTokens = norm.split(" ").filter(Boolean);
  const filtered = rawTokens.filter((t) => t.length >= 2 && !STOP_WORDS.has(t));
  return filtered.length ? filtered : rawTokens.filter((t) => t.length >= 2);
}

function findMatchingDocIdsInShard(shard: SearchShard | null, tok: string) {
  const titleHits = new Set<number>();
  const bodyHits = new Set<number>();
  const prefixTerms: Array<{ term: string; freq: number }> = [];

  const scanMap = (obj: Record<string, number[]> | undefined, outSet: Set<number>, collectPrefix: boolean) => {
    if (!obj) return;
    if (obj[tok]) {
      for (const id of deltaDecode(obj[tok])) outSet.add(id);
    }
    for (const key in obj) {
      if (key === tok) continue;
      if (key.startsWith(tok)) {
        const ids = deltaDecode(obj[key]);
        for (const id of ids) outSet.add(id);
        if (collectPrefix && prefixTerms.length < 16) prefixTerms.push({ term: key, freq: ids.length });
      }
    }
  };

  scanMap(shard?.t, titleHits, true);
  scanMap(shard?.b, bodyHits, prefixTerms.length < 8);
  return { titleHits, bodyHits, prefixTerms };
}

function suggestFuzzyInShard(shard: SearchShard | null, tok: string, max = 5): string[] {
  if (!shard || tok.length < 4) return [];
  const maxDist = tok.length <= 5 ? 1 : 2;
  const out: Array<{ term: string; dist: number; freq: number }> = [];
  const seen = new Set<string>();
  let scanned = 0;
  for (const map of [shard.t, shard.b]) {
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

function intersectSortedArrays(a: number[], b: number[]): number[] {
  const out: number[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      out.push(a[i]);
      i += 1;
      j += 1;
    } else if (a[i] < b[j]) i += 1;
    else j += 1;
  }
  return out;
}

function groupIdsByRange(sortedIds: number[], ranges: SearchRangeTuple[] = []): SearchHitGroup[] {
  const groups: SearchHitGroup[] = [];
  let ri = 0;
  let ii = 0;
  while (ri < ranges.length && ii < sortedIds.length) {
    const r = ranges[ri];
    const start = Number(r[1]);
    const end = Number(r[2]);
    while (ii < sortedIds.length && sortedIds[ii] < start) ii += 1;
    const hitStart = ii;
    while (ii < sortedIds.length && sortedIds[ii] < end) ii += 1;
    if (ii > hitStart) {
      groups.push({
        id: String(r[0]),
        start,
        end,
        chunkSize: Number(r[3] || 0),
        ids: sortedIds.slice(hitStart, ii)
      });
    }
    ri += 1;
  }
  return groups;
}

export async function runShardedSearch(rawQuery: string): Promise<ShardedSearchResult | null> {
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

  const numShards = meta.numShards || 64;
  const shardIds = Array.from(new Set(tokens.map((t) => prefixShard(t, numShards))));
  const shards = await Promise.all(
    shardIds.map((sid) =>
      fetchJsonCached<SearchShard, number>(`data/search/s/${sid}.json`, shardCache, shardInFlight, sid)
    )
  );
  const shardById = new Map<number, SearchShard | null>();
  shardIds.forEach((sid, idx) => shardById.set(sid, shards[idx]));

  const titleHitSet = new Set<number>();
  let intersected: number[] | null = null;
  const suggestionsSet = new Set<string>();

  for (const tok of tokens) {
    const shard = shardById.get(prefixShard(tok, numShards)) ?? null;
    const { titleHits, bodyHits, prefixTerms } = findMatchingDocIdsInShard(shard, tok);
    for (const id of titleHits) titleHitSet.add(id);
    const union = new Set<number>(titleHits);
    for (const id of bodyHits) union.add(id);
    const sorted = Array.from(union).sort((a, b) => a - b);
    if (sorted.length === 0) {
      for (const s of suggestFuzzyInShard(shard, tok, 4)) suggestionsSet.add(s);
    } else if (sorted.length < 3) {
      for (const p of prefixTerms.slice(0, 3)) suggestionsSet.add(p.term);
    }
    intersected = intersected === null ? sorted : intersectSortedArrays(intersected, sorted);
  }

  const matched = intersected || [];
  const compGroups = groupIdsByRange(matched, meta.ranges.comp || []);
  const microGroups = groupIdsByRange(matched, meta.ranges.micro || []);
  const quizGroups = groupIdsByRange(matched, meta.ranges.quiz || []);
  const practiceGroups = groupIdsByRange(matched, meta.ranges.practice || []);

  const sumIds = (gs: SearchHitGroup[]) => gs.reduce((acc, g) => acc + g.ids.length, 0);
  const counts: Record<SearchTabKey, number> = {
    comp: sumIds(compGroups),
    micro: sumIds(microGroups),
    quiz: sumIds(quizGroups),
    practice: sumIds(practiceGroups)
  };
  return {
    query: rawQuery,
    total: counts.comp + counts.micro + counts.quiz + counts.practice,
    counts,
    groups: { comp: compGroups, micro: microGroups, quiz: quizGroups, practice: practiceGroups },
    titleHitSet,
    suggestions: Array.from(suggestionsSet).slice(0, 6)
  };
}

export async function loadLessonGroupChapters(
  tabKey: "comp" | "micro",
  group: SearchHitGroup,
  titleHitSet: Set<number>
): Promise<SearchLessonChapterGroup[]> {
  const meta = searchMeta;
  if (!meta) return [];
  const data = (await fetchJsonCached<{ c?: Array<[number, string, number, string]>; m?: Array<[number, string, number, string]> }, string>(
    `data/search/d/l_${group.id}.json`,
    docChunkCache as Map<string, { c?: Array<[number, string, number, string]>; m?: Array<[number, string, number, string]> } | null>,
    docChunkInFlight as Map<string, Promise<{ c?: Array<[number, string, number, string]>; m?: Array<[number, string, number, string]> } | null>>,
    `l:${group.id}`
  )) || null;
  if (!data) return [];
  const list = tabKey === "micro" ? data.m || [] : data.c || [];
  const chapters = meta.chapters[group.id] || [];
  const chMap = new Map<number, SearchLessonChapterGroup>();
  for (const docId of group.ids) {
    const row = list[docId - group.start];
    if (!row) continue;
    const chMeta = chapters[row[0]];
    if (!chMeta) continue;
    let node = chMap.get(row[0]);
    if (!node) {
      node = { unitId: chMeta[0], num: chMeta[1], title: chMeta[2], items: [] };
      chMap.set(row[0], node);
    }
    node.items.push({
      lessonId: row[1],
      lessonIdx: row[2],
      title: row[3],
      isTitleHit: titleHitSet.has(docId)
    });
  }
  const out = [...chMap.values()].sort((a, b) => a.num - b.num);
  for (const ch of out) {
    ch.items.sort((a, b) => Number(b.isTitleHit) - Number(a.isTitleHit) || a.lessonIdx - b.lessonIdx);
  }
  return out;
}

export async function loadQuizGroupChapters(
  group: SearchHitGroup
): Promise<{ chapters: SearchQuizChapterGroup[]; shown: number; total: number }> {
  const meta = searchMeta;
  if (!meta) return { chapters: [], shown: 0, total: group.ids.length };
  const chunkSize = group.chunkSize || meta.qChunkSize || 250;
  const chaptersMeta = meta.chapters[group.id] || [];
  const neededChunks = Array.from(
    new Set(group.ids.map((id) => Math.floor((id - group.start) / chunkSize)))
  ).slice(0, 3);
  const loadedArr = await Promise.all(
    neededChunks.map((ci) =>
      fetchJsonCached<Array<[number, string, string, string, string, string, number]>, string>(
        `data/search/d/q_${group.id}_${ci}.json`,
        docChunkCache as Map<string, Array<[number, string, string, string, string, string, number]> | null>,
        docChunkInFlight as Map<string, Promise<Array<[number, string, string, string, string, string, number]> | null>>,
        `q:${group.id}:${ci}`
      )
    )
  );
  const chunkByIdx = new Map<number, Array<[number, string, string, string, string, string, number]> | null>();
  neededChunks.forEach((ci, idx) => chunkByIdx.set(ci, loadedArr[idx]));

  const chMap = new Map<number, { unitId: string; num: number; title: string; count: number; subs: Map<string, SearchQuizSubtopic> }>();
  let shown = 0;
  for (const docId of group.ids) {
    const rel = docId - group.start;
    const chunk = chunkByIdx.get(Math.floor(rel / chunkSize));
    if (!chunk) continue;
    const row = chunk[rel % chunkSize];
    if (!row) continue;
    shown += 1;
    const chMeta = chaptersMeta[row[0]];
    if (!chMeta) continue;
    let node = chMap.get(row[0]);
    if (!node) {
      node = { unitId: chMeta[0], num: chMeta[1], title: chMeta[2], count: 0, subs: new Map() };
      chMap.set(row[0], node);
    }
    node.count += 1;
    const sKey = row[1] || `tag:${row[5]}`;
    let sub = node.subs.get(sKey);
    if (!sub) {
      sub = { id: sKey, title: row[5], index: row[6] || 999, items: [] };
      node.subs.set(sKey, sub);
    }
    sub.items.push({ unitId: chMeta[0], lessonId: row[1], qId: row[2], stem: row[3], examLabel: row[4] });
  }

  const out: SearchQuizChapterGroup[] = [...chMap.values()]
    .sort((a, b) => a.num - b.num)
    .map((c) => ({
      unitId: c.unitId,
      num: c.num,
      title: c.title,
      count: c.count,
      subtopics: [...c.subs.values()].sort((a, b) => a.index - b.index || b.items.length - a.items.length)
    }));

  return { chapters: out, shown, total: group.ids.length };
}

export async function loadBookGroupChapters(group: SearchHitGroup): Promise<SearchBookChapterGroup[]> {
  const rows = await fetchJsonCached<Array<[number, string, string, string, string, number, string, string, number, string]>, string>(
    `data/search/d/b_${group.id}.json`,
    docChunkCache as Map<string, Array<[number, string, string, string, string, number, string, string, number, string]> | null>,
    docChunkInFlight as Map<string, Promise<Array<[number, string, string, string, string, number, string, string, number, string]> | null>>,
    `b:${group.id}`
  );
  if (!rows) return [];
  const chMap = new Map<string, SearchBookChapterGroup>();
  for (const docId of group.ids) {
    const r = rows[docId - group.start];
    if (!r) continue;
    const isChapter = r[0] === 1;
    const chId = r[4];
    let node = chMap.get(chId);
    if (!node) {
      node = { id: chId, num: r[5], title: r[6], partId: r[1], items: [] };
      chMap.set(chId, node);
    }
    if (!isChapter) node.items.push({ mid: r[7], microIndex: r[8], title: r[9] });
  }
  const out = [...chMap.values()].sort((a, b) => a.num - b.num);
  for (const ch of out) ch.items.sort((a, b) => a.microIndex - b.microIndex);
  return out;
}
