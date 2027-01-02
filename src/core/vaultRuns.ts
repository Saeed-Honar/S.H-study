/* Bank helpers: merge neighbouring highlights into one card and order them course > chapter > topic. */
import type { SavedChunk } from "../types";

export type ChunkEntry = SavedChunk & { id: string };

export interface ChunkRun {
  key: string;
  ids: string[];
  items: ChunkEntry[];
  first: ChunkEntry;
  text: string;
  table: { headers: string[]; rows: string[][] } | null;
  savedAt: number;
}

interface ChunkPos {
  group: string;
  seq: number;
  kind: "row" | "text";
}

export function isChunkTableRow(c: SavedChunk): boolean {
  return (
    (Array.isArray(c.tableHeaders) && c.tableHeaders.length > 0) || /_t\d+_r\d+$/.test(String(c.id || ""))
  );
}

/** Position of a highlight inside its source content, or null when it cannot be derived. */
export function getChunkPos(c: ChunkEntry): ChunkPos | null {
  const kind: ChunkPos["kind"] = isChunkTableRow(c) ? "row" : "text";
  if (typeof c.seq === "number" && c.group) return { group: c.group, seq: c.seq, kind };
  let m = c.id.match(/^(.*_t\d+)_r(\d+)$/);
  if (m) return { group: m[1], seq: Number(m[2]), kind: "row" };
  m = c.id.match(/^(.*_b\d+)_c(\d+)$/);
  if (m) return { group: m[1], seq: Number(m[2]), kind: "text" };
  m = c.id.match(/^(qexp_.+_[co]\d+)_c(\d+)$/);
  if (m) return { group: m[1], seq: Number(m[2]), kind: "text" };
  return null;
}

function sameHeaders(a?: string[], b?: string[]): boolean {
  if (!a || !b || a.length !== b.length) return false;
  return a.every((h, i) => h === b[i]);
}

export function buildChunkRuns(
  entries: ChunkEntry[],
  parseRow: (c: ChunkEntry) => { headers: string[]; cells: string[] } | null
): ChunkRun[] {
  const byGroup = new Map<string, Array<{ e: ChunkEntry; pos: ChunkPos }>>();
  const singles: ChunkEntry[] = [];
  for (const e of entries) {
    const pos = getChunkPos(e);
    if (!pos) {
      singles.push(e);
      continue;
    }
    const gk = `${e.microId || ""}|${pos.group}`;
    const list = byGroup.get(gk);
    if (list) list.push({ e, pos });
    else byGroup.set(gk, [{ e, pos }]);
  }

  const runs: ChunkRun[] = [];
  const makeRun = (items: ChunkEntry[]): ChunkRun => {
    const first = items[0];
    const rows = items.map((it) => parseRow(it));
    const allTable = rows.every(Boolean) && rows.length > 0;
    return {
      key: items.map((i) => i.id).join("+"),
      ids: items.map((i) => i.id),
      items,
      first,
      text: items.map((i) => String(i.text || "").trim()).join(" "),
      table: allTable
        ? { headers: rows[0]!.headers, rows: rows.map((r) => r!.cells) }
        : null,
      savedAt: Math.max(...items.map((i) => i.savedAt || 0))
    };
  };

  for (const list of byGroup.values()) {
    list.sort((a, b) => a.pos.seq - b.pos.seq);
    let cur: Array<{ e: ChunkEntry; pos: ChunkPos }> = [];
    const flush = () => {
      if (cur.length) runs.push(makeRun(cur.map((x) => x.e)));
      cur = [];
    };
    for (const it of list) {
      const prev = cur[cur.length - 1];
      const joins =
        prev &&
        it.pos.seq === prev.pos.seq + 1 &&
        it.pos.kind === prev.pos.kind &&
        (it.pos.kind === "text" || sameHeaders(prev.e.tableHeaders, it.e.tableHeaders));
      if (!joins) flush();
      cur.push(it);
    }
    flush();
  }
  for (const e of singles) runs.push(makeRun([e]));
  return runs;
}

export function chapterNumberOf(c: SavedChunk): number {
  const src = String(c.unitId || c.chapterId || "");
  const m = src.match(/(\d+)(?!.*\d)/);
  return m ? Number(m[1]) : Number.MAX_SAFE_INTEGER;
}

export function compareRunsInReadingOrder(a: ChunkRun, b: ChunkRun): number {
  const ca = chapterNumberOf(a.first);
  const cb = chapterNumberOf(b.first);
  if (ca !== cb) return ca - cb;
  const chT = (a.first.chapterTitle || "").localeCompare(b.first.chapterTitle || "", "fa");
  if (chT !== 0) return chT;
  const ma = a.first.microIndex ?? 0;
  const mb = b.first.microIndex ?? 0;
  if (ma !== mb) return ma - mb;
  const mt = (a.first.microTitle || "").localeCompare(b.first.microTitle || "", "fa");
  if (mt !== 0) return mt;
  const sa = a.first.fullMode ? -1 : a.first.slideIdx ?? 0;
  const sb = b.first.fullMode ? -1 : b.first.slideIdx ?? 0;
  if (sa !== sb) return sa - sb;
  const pa = getChunkPos(a.first);
  const pb = getChunkPos(b.first);
  if (pa && pb && pa.group === pb.group) return pa.seq - pb.seq;
  return (a.first.savedAt || 0) - (b.first.savedAt || 0);
}
