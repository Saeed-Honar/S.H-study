/* Markdown: chunker, viewport slide splitter, tables, callouts & 4-card quiz explanations */
import type { Question, SummaryTable } from "../types";
import { OPT_KEYS_FA } from "./constants";
import { state } from "./store";
import { escapeHtml } from "./utils";

function protectTextForSentenceSplit(text: string): string {
  return text
    .replace(/(\*\*[a-z0-9]{1,3})\./gi, "$1\u0001")
    .replace(
      /\b(e\.g|i\.e|vs|Fig|Figs|et al|Dr|Mr|Mrs|Prof|approx|ca|No|Ch|St|Inc|Ltd|U\.S)\./gi,
      (m) => m.replace(/\./g, "\u0001")
    )
    .replace(/(\d)\.(\d)/g, "$1\u0001$2")
    .replace(/\b([A-Z])\.([A-Z])\./g, "$1\u0001$2\u0001")
    .replace(/\(([^)]{1,180})\)/g, (m) => m.replace(/\./g, "\u0001"));
}

function splitIntoInfoChunks(plainText: string): string[] {
  const trimmed = plainText.trim();
  if (!trimmed) return [];
  const safe = protectTextForSentenceSplit(trimmed);
  const rawSentences = safe
    .split(/(?<=[.!?؟])\s+/)
    .map((s) => s.replace(/\u0001/g, ".").trim())
    .filter(Boolean);

  const refined: string[] = [];
  for (const sent of rawSentences) {
    const wc = sent.split(/\s+/).length;
    if (wc > 36 && (sent.includes(";") || sent.includes("؛"))) {
      const parts = sent
        .split(/[;؛]\s+/)
        .map((x, idx, arr) => (idx < arr.length - 1 ? `${x}؛` : x))
        .filter(Boolean);
      refined.push(...parts);
    } else if (wc > 44 && /,\s+(?:whereas|however|although|therefore)\s+/i.test(sent)) {
      refined.push(...sent.split(/,\s+(?=(?:whereas|however|although|therefore)\s+)/i).filter(Boolean));
    } else {
      refined.push(sent);
    }
  }

  const chunks: string[] = [];
  let buf = "";
  for (const piece of refined) {
    const pWords = piece.split(/\s+/).length;
    const bWords = buf ? buf.split(/\s+/).length : 0;
    const hasUnclosedMd =
      Boolean(buf) &&
      ((buf.match(/\*\*/g) || []).length % 2 === 1 || (buf.match(/`/g) || []).length % 2 === 1);
    if (!buf) buf = piece;
    else if (hasUnclosedMd || ((bWords < 10 || pWords < 9) && bWords + pWords <= 32)) {
      buf = `${buf} ${piece}`;
    } else {
      chunks.push(buf);
      buf = piece;
    }
  }
  if (buf) chunks.push(buf);
  return chunks.length ? chunks : [trimmed];
}

function renderChunkedInline(rawText: string, chunkBaseId: string, enableChunks: boolean): string {
  if (!enableChunks || /^!\[[^\]]*\]\([^)]+\)$/.test(rawText.trim())) return formatInline(rawText);
  return splitIntoInfoChunks(rawText)
    .map((chunkText, cIdx) => {
      const cid = `${chunkBaseId}_c${cIdx + 1}`;
      const isSaved = Boolean(state.profile?.savedChunks?.[cid]);
      const plainPreview = chunkText.replace(/<\/?[^>]+>/g, "").replace(/\*\*|_|`/g, "");
      return `<span class="info-chunk ${isSaved ? "saved" : ""}" data-chunk-id="${cid}" data-chunk-text="${escapeHtml(plainPreview)}">${formatInline(chunkText)}</span>`;
    })
    .join(" ");
}

export function stripDecorativeChapterBanner(md: string, isFirstMicro: boolean): string {
  if (!md || !isFirstMicro) return md || "";
  return md.replace(/^!\[[^\]]*\]\(images\/ch_\d+\/image_001\.webp\)\s*\n*/m, "");
}

function isImageOnlyMarkdown(text: string): boolean {
  const cleaned = String(text || "")
    .replace(/!\[[^\]]*\]\([^)]+\)/g, "")
    .replace(/---/g, "")
    .trim();
  return cleaned.length === 0 && /!\[[^\]]*\]\([^)]+\)/.test(String(text || ""));
}

function countProseWords(text: string): number {
  return String(text || "")
    .replace(/!\[[^\]]*\]\([^)]+\)/g, "")
    .split(/\s+/)
    .filter(Boolean).length;
}

export function splitMarkdownIntoSlides(md: string): string[] {
  if (!md) return [""];
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const blocks: Array<{ text: string; heavy: boolean; isImage: boolean }> = [];
  let i = 0;

  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed === "---") {
      i += 1;
      continue;
    }

    if (/^#{1,4}\s+/.test(trimmed)) {
      const hLine = lines[i];
      i += 1;
      while (i < lines.length && !lines[i].trim()) i += 1;
      const nextLines = [hLine, ""];
      if (i < lines.length) {
        if (lines[i].trim().startsWith("|")) {
          while (i < lines.length && lines[i].trim().startsWith("|")) {
            nextLines.push(lines[i]);
            i += 1;
          }
        } else if (lines[i].trim().startsWith(">")) {
          while (i < lines.length && lines[i].trim().startsWith(">")) {
            nextLines.push(lines[i]);
            i += 1;
          }
        } else {
          while (i < lines.length && lines[i].trim() && lines[i].trim() !== "---") {
            nextLines.push(lines[i]);
            i += 1;
          }
        }
      }
      const blkText = nextLines.join("\n");
      blocks.push({ text: blkText, heavy: /\|/.test(blkText), isImage: false });
      continue;
    }

    if (trimmed.startsWith("|") && i + 1 < lines.length && /^\|[\s:|-]+\|/.test(lines[i + 1].trim())) {
      const tLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        tLines.push(lines[i]);
        i += 1;
      }
      blocks.push({ text: tLines.join("\n"), heavy: true, isImage: false });
      continue;
    }

    if (trimmed.startsWith(">")) {
      const qLines: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        qLines.push(lines[i]);
        i += 1;
      }
      blocks.push({ text: qLines.join("\n"), heavy: true, isImage: false });
      continue;
    }

    if (/^!\[[^\]]*\]\([^)]+\)$/.test(trimmed)) {
      blocks.push({ text: trimmed, heavy: false, isImage: true });
      i += 1;
      continue;
    }

    const bLines: string[] = [];
    const isList = /^([-*+]|\d+\.)\s+/.test(trimmed);
    while (i < lines.length && lines[i].trim() && lines[i].trim() !== "---") {
      if (!isList && /^([-*+]|\d+\.|#{1,4}\s+|!\[|\||>)/.test(lines[i].trim()) && bLines.length > 0) {
        break;
      }
      bLines.push(lines[i]);
      i += 1;
    }
    blocks.push({ text: bLines.join("\n"), heavy: false, isImage: false });
  }

  if (!blocks.length) return [md];

  const sz = parseFloat(state.bookSize) || 16.5;
  const sizeScale = sz >= 18.5 ? 0.78 : sz <= 15 ? 1.12 : 1;
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;
  const maxWords = Math.round((vw <= 640 ? 46 : 94) * sizeScale);
  const slides: string[] = [];
  let buf: string[] = [];
  let bufWords = 0;

  for (const blk of blocks) {
    const wc = countProseWords(blk.text);
    const bufIsImgOnly = buf.length > 0 && bufWords === 0 && isImageOnlyMarkdown(buf.join("\n\n"));

    if (blk.isImage) {
      buf.push(blk.text);
      continue;
    }
    if (bufIsImgOnly) {
      buf.push(blk.text);
      bufWords += wc;
      continue;
    }
    if (blk.heavy && buf.length > 0 && bufWords > 22) {
      slides.push(buf.join("\n\n"));
      buf = [blk.text];
      bufWords = wc;
    } else if (buf.length > 0 && bufWords + wc > maxWords) {
      slides.push(buf.join("\n\n"));
      buf = [blk.text];
      bufWords = wc;
    } else {
      buf.push(blk.text);
      bufWords += wc;
    }
  }
  if (buf.length) slides.push(buf.join("\n\n"));

  const merged: string[] = [];
  for (const s of slides) {
    if (isImageOnlyMarkdown(s) && merged.length > 0) {
      merged[merged.length - 1] += `\n\n${s}`;
    } else {
      merged.push(s);
    }
  }
  while (merged.length > 1 && isImageOnlyMarkdown(merged[0])) {
    merged[1] = `${merged[0]}\n\n${merged[1]}`;
    merged.shift();
  }

  return merged.length ? merged : [md];
}

function decodeBasicEntities(str: string): string {
  return str
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#x([0-9a-f]+);?/gi, (_, hex: string) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#(\d+);?/g, (_, dec: string) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : "";
    });
}

export function sanitizeMarkdownUrl(rawEscapedUrl: string, kind: "link" | "img"): string {
  const decoded = decodeBasicEntities(String(rawEscapedUrl || ""))
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]+/g, "")
    .trim();
  if (!decoded) return "";
  if (decoded.startsWith("//")) return "";
  const schemeMatch = decoded.match(/^([a-z][a-z0-9+.-]*):/i);
  if (schemeMatch) {
    const scheme = schemeMatch[1].toLowerCase();
    const allowed = kind === "img" ? scheme === "http" || scheme === "https" : scheme === "http" || scheme === "https" || scheme === "mailto";
    if (!allowed) return "";
  }
  return rawEscapedUrl
    .trim()
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f]+/g, "")
    .replace(/"/g, "%22")
    .replace(/'/g, "%27");
}

export function formatInline(text: string): string {
  const tokens: string[] = [];
  const safe = String(text || "").replace(/<\/?(?:sup|sub|u|mark)\b[^>]*>/gi, (m) => {
    const idx = tokens.length;
    tokens.push(m.toLowerCase().replace(/\s+[^>]+/, ""));
    return `@@TAG${idx}@@`;
  });

  let out = escapeHtml(safe);
  out = out.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, alt: string, url: string) => {
    const cleanUrl = sanitizeMarkdownUrl(url, "img");
    const cap = String(alt || "").trim();
    if (!cleanUrl) return cap;
    const showCap = Boolean(cap && !/^image_\d+|fig_\d+/i.test(cap));
    return `<figure class="figure-frame"><img src="${cleanUrl}" alt="${cap}" loading="lazy" decoding="async" draggable="false" data-zoom="${cleanUrl}" />${showCap ? `<figcaption class="figure-caption">${cap}</figcaption>` : ""}<div class="figure-zoom-hint">برای بزرگنمایی کلیک کنید</div></figure>`;
  });
  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label: string, url: string) => {
    const cleanUrl = sanitizeMarkdownUrl(url, "link");
    if (!cleanUrl) return label;
    return `<a href="${cleanUrl}" target="_blank" rel="noopener noreferrer">${label}</a>`;
  });
  out = out.replace(/\$\$([^$]+)\$\$/g, (_, expr: string) => {
    const idx = tokens.length;
    tokens.push(`<bdi dir="ltr" class="md-formula">${expr.trim()}</bdi>`);
    return `@@TAG${idx}@@`;
  });
  out = out.replace(/`([^`]+)`/g, (_, codeBody: string) => {
    const idx = tokens.length;
    tokens.push(`<code>${codeBody}</code>`);
    return `@@TAG${idx}@@`;
  });
  out = out.replace(/\*\*\*([^*]+)\*\*\*/g, "<strong><em>$1</em></strong>");
  out = out.replace(/\*\*((?:[^*]|\*(?!\*))+?)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/(^|[\s(])_([^_]+)_([\s.,;:)!?]|$)/g, "$1<em>$2</em>$3");
  out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  out = out.replace(/@@TAG(\d+)@@/g, (_, idx: string) => tokens[Number(idx)] || "");
  return out;
}

const CALLOUT_LABELS: Record<string, { title: string; cls: string }> = {
  INTUITION: { title: "بینش بالینی", cls: "callout-intuition" },
  PEARL: { title: "نکته تشخیصی", cls: "callout-pearl" },
  STEPS: { title: "مراحل کلیدی", cls: "callout-steps" },
  CASE: { title: "سناریوی بالینی", cls: "callout-case" },
  GOLD: { title: "نکته امتحانی", cls: "callout-gold" },
  HARRISON: { title: "نظر به‌روز Harrison 22e", cls: "callout-harrison" },
  SUMMARY: { title: "جمع‌بندی", cls: "callout-intuition" }
};

export function renderMarkdown(md: string, chunkPrefix = "", enableChunks = false): string {
  if (!md) return "";
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const html: string[] = [];
  let i = 0;
  let blockCounter = 0;

  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed) {
      i += 1;
      continue;
    }
    if (trimmed === "---") {
      html.push('<hr style="border:none;border-top:1px solid var(--border);margin:10px 0;">');
      i += 1;
      continue;
    }

    if (/^:::details(?:\s+(.+))?$/.test(trimmed)) {
      const m = trimmed.match(/^:::details(?:\s+(.+))?$/);
      const summaryText = (m?.[1] || "جزئیات بیشتر").trim();
      const innerLines: string[] = [];
      i += 1;
      while (i < lines.length && lines[i].trim() !== ":::") {
        innerLines.push(lines[i]);
        i += 1;
      }
      if (i < lines.length && lines[i].trim() === ":::") i += 1;
      blockCounter += 1;
      html.push(
        `<details class="md-collapsible"><summary>${escapeHtml(summaryText)}</summary><div class="md-collapsible-body">${renderMarkdown(innerLines.join("\n"), `${chunkPrefix}_dt${blockCounter}`, enableChunks)}</div></details>`
      );
      continue;
    }

    if (/^\$\$[\s\S]*\$\$$/.test(trimmed)) {
      const expr = trimmed.slice(2, -2).trim();
      html.push(`<div class="md-formula-block" dir="ltr"><code>${escapeHtml(expr)}</code></div>`);
      i += 1;
      continue;
    }

    const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      const lvl = Math.min(4, Math.max(2, hMatch[1].length));
      html.push(`<h${lvl} dir="auto">${formatInline(hMatch[2])}</h${lvl}>`);
      i += 1;
      continue;
    }

    if (trimmed.startsWith("|") && i + 1 < lines.length && /^\|[\s:|-]+\|/.test(lines[i + 1].trim())) {
      const headers = trimmed.split("|").slice(1, -1).map((c) => c.trim());
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        rows.push(lines[i].trim().split("|").slice(1, -1).map((c) => c.trim()));
        i += 1;
      }
      blockCounter += 1;
      const stripMd = (s: string) =>
        String(s || "")
          .replace(/<\/?[^>]+>/g, "")
          .replace(/\*\*|__|`|~~/g, "")
          .trim();
      const tblId = `${chunkPrefix}_t${blockCounter}`;
      let tbl = '<div class="table-wrap"><table><thead><tr>';
      for (const h of headers) tbl += `<th>${formatInline(h)}</th>`;
      if (enableChunks) tbl += '<th class="tbl-pin-head" aria-label="ذخیره ردیف"></th>';
      tbl += "</tr></thead><tbody>";
      rows.forEach((r, rIdx) => {
        const rowCid = `${tblId}_r${rIdx + 1}`;
        const rowSaved = enableChunks && Boolean(state.profile?.savedChunks?.[rowCid]);
        const rowLabel = stripMd(r[0] || "");
        const rowSummary = headers
          .map((h, ci) => {
            const val = stripMd(r[ci] || "");
            const hd = stripMd(h);
            return val ? (hd ? `${hd}: ${val}` : val) : "";
          })
          .filter(Boolean)
          .join(" | ");
        tbl += `<tr class="${rowSaved ? "tbl-row-saved" : ""}">`;
        for (let c = 0; c < headers.length; c += 1) {
          const rawCell = r[c] || "";
          if (enableChunks && stripMd(rawCell)) {
            const cellCid = `${rowCid}_c${c + 1}`;
            const cellSaved = Boolean(state.profile?.savedChunks?.[cellCid]);
            const hd = stripMd(headers[c]);
            const cleanCell = stripMd(rawCell);
            const ctxPreview =
              c > 0 && rowLabel
                ? `${rowLabel} — ${hd ? `${hd}: ` : ""}${cleanCell}`
                : hd
                  ? `${hd}: ${cleanCell}`
                  : cleanCell;
            tbl += `<td class="info-chunk table-chunk ${cellSaved ? "saved" : ""}" data-chunk-id="${cellCid}" data-chunk-text="${escapeHtml(ctxPreview)}">${formatInline(rawCell)}</td>`;
          } else {
            tbl += `<td>${formatInline(rawCell)}</td>`;
          }
        }
        if (enableChunks) {
          tbl += `<td class="tbl-pin-cell"><button type="button" class="tbl-row-save-btn ${rowSaved ? "saved" : ""}" data-row-chunk-id="${rowCid}" data-row-chunk-text="${escapeHtml(rowSummary)}" aria-label="${rowSaved ? "حذف ردیف از Bank" : "ذخیره کل ردیف در Bank"}" title="${rowSaved ? "ذخیره شده در Bank" : "ذخیره کل ردیف"}"><svg viewBox="0 0 24 24" width="14" height="14" fill="${rowSaved ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m19 21-7-4-7 4V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"/></svg></button></td>`;
        }
        tbl += "</tr>";
      });
      tbl += "</tbody></table></div>";
      html.push(tbl);
      continue;
    }

    if (/^[-*+]\s+/.test(trimmed)) {
      html.push("<ul>");
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        blockCounter += 1;
        html.push(
          `<li>${renderChunkedInline(lines[i].trim().replace(/^[-*+]\s+/, ""), `${chunkPrefix}_b${blockCounter}`, enableChunks)}</li>`
        );
        i += 1;
      }
      html.push("</ul>");
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      html.push("<ol>");
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        blockCounter += 1;
        html.push(
          `<li>${renderChunkedInline(lines[i].trim().replace(/^\d+\.\s+/, ""), `${chunkPrefix}_b${blockCounter}`, enableChunks)}</li>`
        );
        i += 1;
      }
      html.push("</ol>");
      continue;
    }

    if (trimmed.startsWith(">")) {
      const bq: string[] = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        bq.push(lines[i].trim().replace(/^>\s?/, ""));
        i += 1;
      }
      const firstLine = bq[0] || "";
      const calloutMatch = firstLine.match(/^\[!([A-Z]+)\]\s*(.*)$/);
      if (calloutMatch) {
        const kind = calloutMatch[1];
        const info = CALLOUT_LABELS[kind] || { title: kind, cls: "" };
        const customHead = (calloutMatch[2] || "").replace(/[🔎💎🩺📌]/g, "").trim();
        html.push(
          `<div class="clinical-callout ${info.cls}"><div class="clinical-callout-head">${escapeHtml(customHead || info.title)}</div>${renderMarkdown(bq.slice(1).join("\n"), `${chunkPrefix}_co${++blockCounter}`, enableChunks)}</div>`
        );
      } else {
        blockCounter += 1;
        html.push(`<blockquote>${renderChunkedInline(bq.join(" "), `${chunkPrefix}_b${blockCounter}`, enableChunks)}</blockquote>`);
      }
      continue;
    }

    if (/^!\[[^\]]*\]\([^)]+\)$/.test(trimmed)) {
      const figGroup: string[] = [];
      while (i < lines.length) {
        const cur = lines[i].trim();
        if (/^!\[[^\]]*\]\([^)]+\)$/.test(cur)) {
          figGroup.push(cur);
          i += 1;
        } else if (!cur && i + 1 < lines.length && /^!\[[^\]]*\]\([^)]+\)$/.test(lines[i + 1].trim())) {
          i += 1;
        } else break;
      }
      if (figGroup.length > 1) {
        html.push(`<div class="figure-grid">${figGroup.map((f) => formatInline(f)).join("")}</div>`);
      } else {
        html.push(formatInline(figGroup[0]));
      }
      continue;
    }

    const pLines: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      lines[i].trim() !== "---" &&
      !/^(#{1,4}\s+|[-*+]\s+|\d+\.\s+|>\s?|!\[[^\]]*\]\([^)]+\)$)/.test(lines[i].trim()) &&
      !(lines[i].trim().startsWith("|") && i + 1 < lines.length && /^\|[\s:|-]+\|/.test(lines[i + 1].trim()))
    ) {
      pLines.push(lines[i].trim());
      i += 1;
    }
    if (pLines.length) {
      blockCounter += 1;
      const pText = pLines.join(" ");
      html.push(`<p dir="auto">${renderChunkedInline(pText, `${chunkPrefix}_b${blockCounter}`, enableChunks)}</p>`);
    }
  }
  return html.join("\n");
}

const LEGACY_OPT_DROP_HEADINGS = [
  /^(?:\*\*|__)?\s*بررسی\s+(?:تک[‌\s]*تک\s+)?گزینه[‌\s]*های\s+غلط\s*:?\s*(?:\*\*|__)?\s*:?\s*$/,
  /^(?:\*\*|__)?\s*بررسی\s+گزینه[‌\s]*ها\s*:?\s*(?:\*\*|__)?\s*:?\s*$/,
  /^(?:\*\*|__)?\s*کلید\s+تفکیک\s*(?:و\s*دام\s+امتحانی)?\s*:?\s*(?:\*\*|__)?\s*:?\s*$/,
  /^(?:\*\*|__)?\s*دام\s+امتحانی\s*:?\s*(?:\*\*|__)?\s*:?\s*$/,
  /^(?:\*\*|__)?\s*تله\s+امتحانی\s*:?\s*(?:\*\*|__)?\s*:?\s*$/
];

const LEGACY_CORE_PREFIX_RE =
  /^(?:\*\*)?(?:دلیل\s+پاسخ\s+صحیح|پاسخ\s+صحیح|گزینه\s+صحیح|کلید\s+تفکیک\s*(?:و\s*دام\s+امتحانی)?|دام\s+امتحانی|تله\s+امتحانی)\s*:(?:\*\*)?\s*/;
const LEGACY_CORRECT_TAG_RE =
  /^(?:گزینه\s+)?(?:الف|ب|ج|د)(?:\s*\([^)]{0,120}\))?\s*(?:درست\s+است\.?\s*|صحیح\s+است\.?\s*|[—–-]\s*[^.\n]+\n?)/;

function isolateInlineBidiChains(html: string): string {
  return String(html || "")
    .replace(
      /(?:<strong>)?<code>[^<]+<\/code>(?:\s*[←→]\s*<code>[^<]+<\/code>)+(?:<\/strong>)?/g,
      (m) => `<bdi dir="ltr" class="bidi-chain">${m.replace(/←/g, "→")}</bdi>`
    )
    .replace(/<code>([^<]*[←→][^<]*)<\/code>/g, (m) => `<bdi dir="ltr" class="bidi-chain">${m}</bdi>`);
}

function renderExpInline(text: string, chunkKey: string): string {
  const rendered = chunkKey ? renderChunkedInline(text, chunkKey, true) : formatInline(text);
  return isolateInlineBidiChains(rendered);
}

function renderSummaryTableHtml(tblObj: SummaryTable | null | undefined): string {
  if (!tblObj || typeof tblObj !== "object") return "";
  const headers = Array.isArray(tblObj.headers) ? tblObj.headers : [];
  const rows = Array.isArray(tblObj.rows) ? tblObj.rows : [];
  if (!headers.length || !rows.length) return "";
  const title = tblObj.title ? String(tblObj.title).trim() : "";
  let out = '<div class="quiz-exp-summary">';
  if (title) out += `<div class="quiz-exp-summary-title">${isolateInlineBidiChains(formatInline(title))}</div>`;
  out += '<div class="table-wrap quiz-exp-summary-table"><table><thead><tr>';
  for (const h of headers) out += `<th>${isolateInlineBidiChains(formatInline(String(h ?? "")))}</th>`;
  out += "</tr></thead><tbody>";
  for (const r of rows) {
    if (!Array.isArray(r)) continue;
    out += "<tr>";
    for (let c = 0; c < headers.length; c += 1) {
      out += `<td>${isolateInlineBidiChains(formatInline(String(r[c] ?? "")))}</td>`;
    }
    out += "</tr>";
  }
  out += "</tbody></table></div></div>";
  return out;
}

function parseLegacyOptionRow(rawBody: string): { badge: string; body: string } {
  const body = String(rawBody || "").trim();
  let badge = "•";
  let cleaned = body;

  const radMatch = body.match(/^(?:\*\*)?رد\s+گزینه\s*(الف|ب|ج|د)(?:\s*\*\*)?\s*/);
  const optMatch = !radMatch ? body.match(/^(?:\*\*)?گزینه\s*(الف|ب|ج|د)(?:\s*\*\*)?\s*/) : null;
  const bareMatch =
    !radMatch && !optMatch ? body.match(/^(?:\*\*)?(الف|ب|ج|د)(?=\s*[\(\):—–-]|\*\*)/) : null;
  const m = radMatch || optMatch || bareMatch;
  if (m) {
    badge = m[1];
    cleaned = body.slice(m[0].length).trim();
    cleaned = cleaned.replace(/^\*\*:\s*/, "**").replace(/^[:—–-]+\s*/, "").replace(/^\*\*\s*/, "");
    if (!cleaned.startsWith("(") && body.startsWith("**") && cleaned.includes("**") && !cleaned.startsWith("**")) {
      cleaned = `**${cleaned}`;
    }
    const boldCount = (cleaned.match(/\*\*/g) || []).length;
    if (boldCount % 2 === 1) cleaned = cleaned.replace(/\*\*/, "");
    cleaned = cleaned.trim();
  }
  return { badge, body: cleaned || body };
}

export function renderRichExplanation(
  rawMd: string,
  qObj: Partial<Question> | null = null
): string {
  const qPrefix = qObj?.q_id ? `qexp_${qObj.q_id}` : "";
  const correctIdx =
    qObj && typeof qObj.correct_index === "number" && Number.isInteger(qObj.correct_index) && qObj.correct_index >= 0 && qObj.correct_index < 4
      ? qObj.correct_index
      : -1;
  const correctBadge = correctIdx >= 0 ? OPT_KEYS_FA[correctIdx] : "✓";

  if (
    qObj &&
    typeof qObj.explanation_core === "string" &&
    qObj.explanation_core.trim() &&
    Array.isArray(qObj.option_notes) &&
    qObj.option_notes.length === 4
  ) {
    const coreLines = qObj.explanation_core
      .replace(/\r\n/g, "\n")
      .split("\n")
      .map((l) => l.trim())
      .filter(Boolean);
    const coreTextLines: string[] = [];
    const imgLines: string[] = [];
    for (const ln of coreLines) {
      if (/^!\[[^\]]*\]\([^)]+\)$/.test(ln)) imgLines.push(ln);
      else coreTextLines.push(ln);
    }
    const coreHtml = coreTextLines
      .map((l, i) => renderExpInline(l, qPrefix ? `${qPrefix}_c${i}` : ""))
      .join("<br>");

    const wrongRows: Array<{ badge: string; body: string; idx: number }> = [];
    for (let i = 0; i < 4; i += 1) {
      if (i === correctIdx) continue;
      const note = String(qObj.option_notes[i] || "").trim();
      if (!note) continue;
      wrongRows.push({ badge: OPT_KEYS_FA[i], body: note, idx: i });
    }

    let html = '<div class="exp-options-list exp-four-cards">';
    if (coreHtml) {
      html += `
        <div class="exp-opt-row is-correct">
          <span class="exp-opt-badge is-correct">${escapeHtml(correctBadge)}</span>
          <span class="exp-opt-text">${coreHtml}</span>
        </div>
      `;
    }
    wrongRows.forEach((row) => {
      html += `
        <div class="exp-opt-row is-wrong">
          <span class="exp-opt-badge is-wrong">${escapeHtml(row.badge)}</span>
          <span class="exp-opt-text">${renderExpInline(row.body, qPrefix ? `${qPrefix}_o${row.idx}` : "")}</span>
        </div>
      `;
    });
    html += "</div>";
    if (imgLines.length) {
      html += `<div class="quiz-exp-figures ${imgLines.length > 1 ? "is-multi" : ""}">${imgLines.map((l) => formatInline(l)).join("")}</div>`;
    }
    if (qObj.summary_table) {
      html += renderSummaryTableHtml(qObj.summary_table);
    }
    return html;
  }

  const lines = String(rawMd || "")
    .replace(/\r\n/g, "\n")
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const coreLines: string[] = [];
  const callouts: string[][] = [];
  const imgLines: string[] = [];
  const optRows: Array<{ badge: string; body: string }> = [];
  const tables: SummaryTable[] = [];

  for (let i = 0; i < lines.length; i += 1) {
    const ln = lines[i];
    if (/^!\[[^\]]*\]\([^)]+\)$/.test(ln)) {
      imgLines.push(ln);
    } else if (ln.startsWith("|") && i + 1 < lines.length && /^\|[\s:|-]+\|/.test(lines[i + 1])) {
      const headers = ln.split("|").slice(1, -1).map((c) => c.trim());
      i += 2;
      const rows: string[][] = [];
      while (i < lines.length && lines[i].startsWith("|")) {
        rows.push(lines[i].split("|").slice(1, -1).map((c) => c.trim()));
        i += 1;
      }
      i -= 1;
      if (headers.length && rows.length) tables.push({ headers, rows });
    } else if (ln.startsWith(">")) {
      const bq: string[] = [];
      while (i < lines.length && lines[i].startsWith(">")) {
        bq.push(lines[i].replace(/^>\s?/, ""));
        i += 1;
      }
      i -= 1;
      callouts.push(bq);
    } else if (/^[-*+]\s+/.test(ln)) {
      optRows.push(parseLegacyOptionRow(ln.replace(/^[-*+]\s+/, "")));
    } else {
      if (LEGACY_OPT_DROP_HEADINGS.some((re) => re.test(ln))) continue;
      let cleanLn = ln.replace(LEGACY_CORE_PREFIX_RE, "");
      if (coreLines.length === 0 && cleanLn !== ln) {
        cleanLn = cleanLn.replace(LEGACY_CORRECT_TAG_RE, "").trim();
      }
      if (cleanLn) coreLines.push(cleanLn);
    }
  }

  const letterOrder = new Map<string, number>(OPT_KEYS_FA.map((k, idx) => [k, idx]));
  const filteredOpts = optRows
    .filter((r) => !(correctIdx >= 0 && r.badge === OPT_KEYS_FA[correctIdx]))
    .sort((a, b) => (letterOrder.get(a.badge) ?? 9) - (letterOrder.get(b.badge) ?? 9));

  let html = "";
  if (coreLines.length || filteredOpts.length) {
    html += '<div class="exp-options-list exp-four-cards">';
    if (coreLines.length) {
      html += `
        <div class="exp-opt-row is-correct">
          <span class="exp-opt-badge is-correct">${escapeHtml(correctBadge)}</span>
          <span class="exp-opt-text">${coreLines.map((l, i) => renderExpInline(l, qPrefix ? `${qPrefix}_c${i}` : "")).join("<br>")}</span>
        </div>
      `;
    }
    filteredOpts.forEach((row, i) => {
      html += `
        <div class="exp-opt-row is-wrong">
          <span class="exp-opt-badge is-wrong">${escapeHtml(row.badge)}</span>
          <span class="exp-opt-text">${renderExpInline(row.body, qPrefix ? `${qPrefix}_o${i}` : "")}</span>
        </div>
      `;
    });
    html += "</div>";
  }
  if (callouts.length) {
    html += callouts
      .map((bq, idx) => {
        const firstLine = bq[0] || "";
        const calloutMatch = firstLine.match(/^\[!([A-Z]+)\]\s*(.*)$/);
        if (calloutMatch) {
          const kind = calloutMatch[1];
          const info = CALLOUT_LABELS[kind] || { title: kind, cls: "" };
          const customHead = (calloutMatch[2] || "").replace(/[🔎💎🩺📌]/g, "").trim();
          const bodyLines = bq.slice(1).filter(Boolean);
          const bodyHtml = bodyLines
            .map((l, bi) => renderExpInline(l, qPrefix ? `${qPrefix}_co${idx}_${bi}` : ""))
            .join("<br>");
          return `<div class="clinical-callout ${info.cls}"><div class="clinical-callout-head">${escapeHtml(customHead || info.title)}</div><div class="clinical-callout-body">${bodyHtml}</div></div>`;
        }
        return `<blockquote>${renderExpInline(bq.filter(Boolean).join(" "), qPrefix ? `${qPrefix}_bq${idx}` : "")}</blockquote>`;
      })
      .join("");
  }
  if (imgLines.length) {
    html += `<div class="quiz-exp-figures ${imgLines.length > 1 ? "is-multi" : ""}">${imgLines.map((l) => formatInline(l)).join("")}</div>`;
  }
  if (tables.length) {
    html += tables.map((t) => renderSummaryTableHtml(t)).join("");
  }
  return html || renderMarkdown(rawMd, qPrefix, Boolean(qPrefix));
}
