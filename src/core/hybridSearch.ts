/* Hybrid client-side search: MiniSearch (fuzzy + prefix + field boosts) + FlexSearch (fast token index) */
import { Index as FlexIndex } from "flexsearch";
import MiniSearch from "minisearch";
import { AVAILABLE_COURSES, PRACTICE_RESOURCES } from "./constants";
import { state } from "./store";
import { cleanTitle } from "./utils";

export type HybridDocKind = "course" | "chapter" | "book" | "book_chapter";

export interface HybridSearchDoc {
  id: string;
  kind: HybridDocKind;
  title: string;
  subtitle: string;
  tags: string;
  courseId?: string;
  unitId?: string;
  bookId?: string;
  chapterId?: string;
  num?: number;
}

export interface HybridSearchHit extends HybridSearchDoc {
  score: number;
  source: "minisearch" | "flexsearch" | "hybrid";
}

function normalizeFa(str: unknown): string {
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

let cachedSignature = "";
let miniInstance: MiniSearch<HybridSearchDoc> | null = null;
let flexInstance: FlexIndex | null = null;
let docMap = new Map<string, HybridSearchDoc>();

function collectCatalogDocs(): { docs: HybridSearchDoc[]; sig: string } {
  const docs: HybridSearchDoc[] = [];
  let countSig = 0;

  for (const c of AVAILABLE_COURSES) {
    docs.push({
      id: `c:${c.id}`,
      kind: "course",
      title: c.titleFa,
      subtitle: c.titleEn,
      tags: `${c.id} ${c.titleFa} ${c.titleEn} درس`,
      courseId: c.id
    });
    const idx = state.courseIndexCache.get(c.id);
    for (const ch of idx?.chapters || []) {
      countSig += 1;
      docs.push({
        id: `ch:${c.id}:${ch.unit_id}`,
        kind: "chapter",
        title: cleanTitle(ch.title_fa || ch.title || ch.unit_id),
        subtitle: c.titleFa,
        tags: `${c.titleFa} ${c.titleEn} فصل ${ch.number || ""} ${ch.title || ""}`,
        courseId: c.id,
        unitId: ch.unit_id,
        num: ch.number
      });
    }
  }

  for (const b of PRACTICE_RESOURCES) {
    docs.push({
      id: `b:${b.id}`,
      kind: "book",
      title: b.titleFa,
      subtitle: b.titleEn,
      tags: `${b.id} ${b.titleFa} ${b.titleEn} M.D کتاب`,
      bookId: b.id
    });
    const bIdx = b.id === "mcgee" ? state.index : state.bookIndexCache.get(b.id);
    for (const part of bIdx?.parts || []) {
      for (const ch of part.chapters || []) {
        countSig += 1;
        docs.push({
          id: `bch:${b.id}:${ch.id}`,
          kind: "book_chapter",
          title: cleanTitle(ch.title_fa || ch.title || ch.id),
          subtitle: b.titleFa,
          tags: `${b.titleFa} ${cleanTitle(part.title_fa || part.title)} فصل ${ch.number}`,
          bookId: b.id,
          chapterId: ch.id,
          num: ch.number
        });
      }
    }
  }

  return { docs, sig: `${docs.length}:${countSig}` };
}

function ensureHybridIndexes(): void {
  const { docs, sig } = collectCatalogDocs();
  if (miniInstance && flexInstance && sig === cachedSignature) return;

  const mini = new MiniSearch<HybridSearchDoc>({
    fields: ["title", "subtitle", "tags"],
    storeFields: ["id", "kind", "title", "subtitle", "tags", "courseId", "unitId", "bookId", "chapterId", "num"],
    processTerm: (term) => normalizeFa(term),
    searchOptions: {
      boost: { title: 3, tags: 1.8, subtitle: 1.4 },
      prefix: true,
      fuzzy: 0.2
    }
  });
  mini.addAll(docs);

  const flex = new FlexIndex({
    tokenize: "forward",
    cache: 100
  });
  const map = new Map<string, HybridSearchDoc>();
  docs.forEach((d) => {
    map.set(d.id, d);
    flex.add(d.id, normalizeFa(`${d.title} ${d.subtitle} ${d.tags}`));
  });

  miniInstance = mini;
  flexInstance = flex;
  docMap = map;
  cachedSignature = sig;
}

export function resetHybridSearchCache(): void {
  cachedSignature = "";
  miniInstance = null;
  flexInstance = null;
  docMap.clear();
}

export function runHybridQuickSearch(rawQuery: string, limit = 8): HybridSearchHit[] {
  const norm = normalizeFa(rawQuery);
  if (norm.length < 2) return [];
  ensureHybridIndexes();
  if (!miniInstance || !flexInstance) return [];

  const merged = new Map<string, HybridSearchHit>();

  // 1) MiniSearch fuzzy + prefix + boosted ranking
  for (const hit of miniInstance.search(norm, { prefix: true, fuzzy: 0.2 })) {
    const doc = docMap.get(String(hit.id));
    if (!doc) continue;
    merged.set(doc.id, {
      ...doc,
      score: Number(hit.score) || 1,
      source: "minisearch"
    });
  }

  // 2) FlexSearch fast forward-token match
  const flexIds = flexInstance.search(norm, { limit: limit * 2 });
  for (const fid of flexIds) {
    const key = String(fid);
    const doc = docMap.get(key);
    if (!doc) continue;
    const prev = merged.get(key);
    if (prev) {
      prev.score += 1.5;
      prev.source = "hybrid";
    } else {
      merged.set(key, { ...doc, score: 1.5, source: "flexsearch" });
    }
  }

  return [...merged.values()]
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}
