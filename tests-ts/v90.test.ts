import { describe, expect, it } from "vitest";
import { buildChunkRuns, compareRunsInReadingOrder, type ChunkEntry } from "../src/core/vaultRuns";

const noRow = () => null;
const parseRow = (c: ChunkEntry) =>
  c.tableHeaders && c.tableCells ? { headers: c.tableHeaders, cells: c.tableCells } : null;

describe("v90 Bank highlight merging & ordering", () => {
  it("merges consecutive text chunks from the same group into one run", () => {
    const entries: ChunkEntry[] = [
      { id: "m1_full_b1_c2", microId: "m1", text: "دوم.", seq: 1, group: "m1_full", savedAt: 20 },
      { id: "m1_full_b1_c1", microId: "m1", text: "اول.", seq: 0, group: "m1_full", savedAt: 10 },
      { id: "m1_full_b1_c4", microId: "m1", text: "چهارم.", seq: 3, group: "m1_full", savedAt: 30 }
    ];
    const runs = buildChunkRuns(entries, noRow);
    expect(runs).toHaveLength(2);
    const merged = runs.find((r) => r.ids.length === 2)!;
    expect(merged.ids).toEqual(["m1_full_b1_c1", "m1_full_b1_c2"]);
    expect(merged.text).toBe("اول. دوم.");
    expect(merged.savedAt).toBe(20);
  });

  it("merges consecutive table rows only when headers match", () => {
    const entries: ChunkEntry[] = [
      {
        id: "m1_full_t1_r1",
        microId: "m1",
        text: "A: 1",
        tableHeaders: ["A", "B"],
        tableCells: ["1", "2"],
        savedAt: 10
      },
      {
        id: "m1_full_t1_r2",
        microId: "m1",
        text: "A: 3",
        tableHeaders: ["A", "B"],
        tableCells: ["3", "4"],
        savedAt: 20
      },
      {
        id: "m1_full_t1_r3",
        microId: "m1",
        text: "X: 5",
        tableHeaders: ["X", "Y"],
        tableCells: ["5", "6"],
        savedAt: 30
      }
    ];
    const runs = buildChunkRuns(entries, parseRow);
    expect(runs).toHaveLength(2);
    const tableRun = runs.find((r) => r.ids.length === 2)!;
    expect(tableRun.table?.rows).toHaveLength(2);
  });

  it("merges consecutive quiz-explanation highlights via qexp fallback regex", () => {
    const entries: ChunkEntry[] = [
      { id: "qexp_q1_c0_c1", qId: "q1", text: "جمله اول.", savedAt: 1 },
      { id: "qexp_q1_c0_c2", qId: "q1", text: "جمله دوم.", savedAt: 2 }
    ];
    const runs = buildChunkRuns(entries, noRow);
    expect(runs).toHaveLength(1);
    expect(runs[0].text).toBe("جمله اول. جمله دوم.");
  });

  it("orders runs by chapter number, topic index, then chunk position", () => {
    const entries: ChunkEntry[] = [
      { id: "a", unitId: "ch_010", microIndex: 0, microTitle: "ده", text: "ch10", savedAt: 1 },
      { id: "b", unitId: "ch_002", microIndex: 2, microTitle: "دوم", text: "ch2-m2", savedAt: 2 },
      { id: "c", unitId: "ch_002", microIndex: 0, microTitle: "اول", text: "ch2-m0", savedAt: 3 }
    ];
    const runs = buildChunkRuns(entries, noRow).sort(compareRunsInReadingOrder);
    expect(runs.map((r) => r.first.id)).toEqual(["c", "b", "a"]);
  });
});
