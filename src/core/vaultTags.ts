import type { SavedQuestion, VaultTagKey } from "../types";
import type { ChunkRun } from "./vaultRuns";
import { OPT_KEYS_FA } from "./constants";
import { isNativeApp, saveOrShareTextFile } from "./native";
import { cleanTitle, enDigitsToFa } from "./utils";

export interface VaultTagDef {
  key: VaultTagKey;
  label: string;
  hue: number;
}

export const VAULT_TAGS: readonly VaultTagDef[] = [
  { key: "memorize", label: "حفظی", hue: 262 },
  { key: "dose", label: "دوز دارو", hue: 172 },
  { key: "trap", label: "تله امتحانی", hue: 22 },
  { key: "gold", label: "نکته طلایی", hue: 78 }
] as const;

export const VAULT_TAG_MAP = new Map<VaultTagKey, VaultTagDef>(VAULT_TAGS.map((t) => [t.key, t]));

export function getRunTags(run: ChunkRun): VaultTagKey[] {
  const seen = new Set<VaultTagKey>();
  const out: VaultTagKey[] = [];
  for (const item of run.items) {
    for (const t of item.tags || []) {
      if (VAULT_TAG_MAP.has(t) && !seen.has(t)) {
        seen.add(t);
        out.push(t);
      }
    }
  }
  return out;
}

function escapeHtml(s: unknown): string {
  return String(s ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildPrintableHtml(opts: {
  title: string;
  subtitle: string;
  lessonRuns: ChunkRun[];
  mdRuns: ChunkRun[];
  questions: SavedQuestion[];
  getGroupTitle: (run: ChunkRun) => string;
}): string {
  const renderRunSection = (heading: string, runs: ChunkRun[]) => {
    if (!runs.length) return "";
    let lastGroup = "";
    let lastChapter = "";
    const parts: string[] = [`<h2>${escapeHtml(heading)}</h2>`];
    for (const run of runs) {
      const grp = opts.getGroupTitle(run);
      const ch = cleanTitle(run.first.chapterTitle || "");
      const topic = cleanTitle(run.first.microTitle || "");
      const subHead = cleanTitle(run.first.heading || "");
      const tags = getRunTags(run)
        .map((tk) => VAULT_TAG_MAP.get(tk)?.label)
        .filter(Boolean) as string[];
      if (grp && grp !== lastGroup) {
        parts.push(`<h3>${escapeHtml(grp)}</h3>`);
        lastGroup = grp;
        lastChapter = "";
      }
      if (ch && ch !== lastChapter) {
        parts.push(`<div class="ch-sub">${escapeHtml(ch)}</div>`);
        lastChapter = ch;
      }
      const meta = [topic, subHead].filter(Boolean).join(" · ");
      const tagHtml = tags.length
        ? `<span class="tags">${tags.map((t) => `<span class="tag">${escapeHtml(t)}</span>`).join("")}</span>`
        : "";
      let bodyHtml = "";
      if (run.table) {
        const headCells = run.table.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join("");
        const bodyRows = run.table.rows
          .map((row) => `<tr>${row.map((cell) => `<td>${escapeHtml(cell)}</td>`).join("")}</tr>`)
          .join("");
        bodyHtml = `<table><thead><tr>${headCells}</tr></thead><tbody>${bodyRows}</tbody></table>`;
      } else {
        bodyHtml = `<p>${escapeHtml(run.text)}</p>`;
      }
      parts.push(
        `<article class="entry"><div class="entry-meta"><span>${escapeHtml(meta)}</span>${tagHtml}</div>${bodyHtml}</article>`
      );
    }
    return parts.join("\n");
  };

  const renderQuestions = (qs: SavedQuestion[]) => {
    if (!qs.length) return "";
    const parts: string[] = [`<h2>تست‌های نشان‌شده (${enDigitsToFa(qs.length)})</h2>`];
    qs.forEach((q, idx) => {
      const meta = [q.courseTitle || q.courseId, q.exam_label].filter(Boolean).join(" · ");
      const optsHtml = (q.options || [])
        .map(
          (o, oi) =>
            `<li class="${oi === q.correct_index ? "ok" : ""}"><strong>${escapeHtml(OPT_KEYS_FA[oi] || oi + 1)})</strong> ${escapeHtml(o)}${oi === q.correct_index ? " ✓" : ""}</li>`
        )
        .join("");
      parts.push(
        `<article class="entry"><div class="entry-meta"><span>سؤال ${enDigitsToFa(idx + 1)} · ${escapeHtml(meta)}</span></div><p class="q-stem">${escapeHtml(q.stem)}</p><ul class="q-opts">${optsHtml}</ul></article>`
      );
    });
    return parts.join("\n");
  };

  const sections = [
    renderRunSection(`نکات درسنامه (${enDigitsToFa(opts.lessonRuns.length)})`, opts.lessonRuns),
    renderRunSection(`نکات M.D (${enDigitsToFa(opts.mdRuns.length)})`, opts.mdRuns),
    renderQuestions(opts.questions)
  ]
    .filter(Boolean)
    .join("\n");

  const today = new Intl.DateTimeFormat("fa-IR", { dateStyle: "medium" }).format(new Date());

  return `<!doctype html>
<html lang="fa" dir="rtl">
<head>
<meta charset="utf-8" />
<title>${escapeHtml(opts.title)}</title>
<style>
  @page { size: A4; margin: 16mm 14mm; }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    padding: 18px 22px;
    color: #000;
    background: #fff;
    font-family: "IRANSansX", "Vazirmatn", "Tahoma", system-ui, sans-serif;
    font-size: 13px;
    line-height: 1.75;
    direction: rtl;
  }
  header {
    border-bottom: 1.5px solid #000;
    padding-bottom: 8px;
    margin-bottom: 16px;
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 12px;
  }
  h1 { margin: 0; font-size: 18px; font-weight: 700; }
  .date { font-size: 11.5px; color: #333; }
  h2 { font-size: 15px; font-weight: 700; margin: 18px 0 8px; padding-bottom: 4px; border-bottom: 1px solid #999; page-break-after: avoid; }
  h3 { font-size: 13.5px; font-weight: 700; margin: 14px 0 6px; page-break-after: avoid; }
  .ch-sub { font-size: 12px; font-weight: 600; color: #333; margin: 8px 0 4px; page-break-after: avoid; }
  .entry { margin: 0 0 10px; padding: 6px 0 8px; border-bottom: 1px solid #ddd; break-inside: avoid; }
  .entry-meta { display: flex; justify-content: space-between; align-items: center; gap: 8px; font-size: 11.5px; color: #444; margin-bottom: 4px; }
  .entry p { margin: 0; white-space: pre-line; }
  .q-stem { font-weight: 600; margin-bottom: 6px !important; }
  .q-opts { margin: 4px 0 0; padding: 0 16px 0 0; list-style: none; }
  .q-opts li { margin-bottom: 2px; }
  .q-opts li.ok { font-weight: 700; }
  .tags { display: inline-flex; gap: 4px; flex-wrap: wrap; }
  .tag { border: 1px solid #555; border-radius: 4px; padding: 0 5px; font-size: 10.5px; color: #111; }
  table { width: 100%; border-collapse: collapse; margin-top: 4px; font-size: 12px; }
  th, td { border: 1px solid #666; padding: 5px 7px; text-align: right; vertical-align: top; }
  th { font-weight: 700; background: #fff; }
  @media print { body { padding: 0; } }
</style>
</head>
<body>
  <header>
    <div>
      <h1>${escapeHtml(opts.title)}</h1>
      ${opts.subtitle ? `<div class="date">${escapeHtml(opts.subtitle)}</div>` : ""}
    </div>
    <div class="date">${escapeHtml(today)}</div>
  </header>
  ${sections}
</body>
</html>`;
}

export async function printOrExportVaultPdf(opts: {
  title: string;
  subtitle: string;
  lessonRuns: ChunkRun[];
  mdRuns: ChunkRun[];
  questions: SavedQuestion[];
  getGroupTitle: (run: ChunkRun) => string;
}): Promise<"printed" | "shared" | "downloaded" | "failed"> {
  const html = buildPrintableHtml(opts);

  if (isNativeApp()) {
    const res = await saveOrShareTextFile("scrub-bank-print.html", html, "text/html;charset=utf-8");
    return res === "shared" ? "shared" : res === "downloaded" ? "downloaded" : "failed";
  }

  try {
    const iframe = document.createElement("iframe");
    iframe.style.position = "fixed";
    iframe.style.width = "0";
    iframe.style.height = "0";
    iframe.style.border = "0";
    iframe.style.opacity = "0";
    iframe.style.pointerEvents = "none";
    document.body.appendChild(iframe);
    const doc = iframe.contentDocument;
    const win = iframe.contentWindow;
    if (!doc || !win) {
      iframe.remove();
      return "failed";
    }
    doc.open();
    doc.write(html);
    doc.close();
    await new Promise<void>((resolve) => {
      window.setTimeout(() => {
        try {
          win.focus();
          win.print();
        } catch {
          // ignore
        }
        window.setTimeout(() => {
          iframe.remove();
          resolve();
        }, 600);
      }, 120);
    });
    return "printed";
  } catch {
    return "failed";
  }
}
