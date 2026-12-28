/* Markdown: chunker, viewport slide splitter, tables, callouts & quiz explanations */
import { OPT_KEYS_FA } from "./constants.js";
import { state } from "./state.js";
import { cleanTitle, escapeHtml } from "./utils.js";

/* Smart Double-Click Information Chunker */
function protectTextForSentenceSplit(text) {
  return text
    .replace(/(\*\*[a-z0-9]{1,3})\./gi, "$1\u0001")
    .replace(/\b(e\.g|i\.e|vs|Fig|Figs|et al|Dr|Mr|Mrs|Prof|approx|ca|No|Ch|St|Inc|Ltd|U\.S)\./gi, (m) => m.replace(/\./g, "\u0001"))
    .replace(/(\d)\.(\d)/g, "$1\u0001$2")
    .replace(/\b([A-Z])\.([A-Z])\./g, "$1\u0001$2\u0001")
    .replace(/\(([^)]{1,180})\)/g, (m) => m.replace(/\./g, "\u0001"));
}

function splitIntoInfoChunks(plainText) {
  const trimmed = plainText.trim();
  if (!trimmed) return [];
  const safe = protectTextForSentenceSplit(trimmed);
  const rawSentences = safe
    .split(/(?<=[.!?؟])\s+/)
    .map((s) => s.replace(/\u0001/g, ".").trim())
    .filter(Boolean);

  const refined = [];
  for (const sent of rawSentences) {
    const wc = sent.split(/\s+/).length;
    if (wc > 36 && (sent.includes(";") || sent.includes("؛"))) {
      const parts = sent.split(/[;؛]\s+/).map((x, idx, arr) => (idx < arr.length - 1 ? `${x}؛` : x)).filter(Boolean);
      refined.push(...parts);
    } else if (wc > 44 && /,\s+(?:whereas|however|although|therefore)\s+/i.test(sent)) {
      refined.push(...sent.split(/,\s+(?=(?:whereas|however|although|therefore)\s+)/i).filter(Boolean));
    } else {
      refined.push(sent);
    }
  }

  const chunks = [];
  let buf = "";
  for (const piece of refined) {
    const pWords = piece.split(/\s+/).length;
    const bWords = buf ? buf.split(/\s+/).length : 0;
    const hasUnclosedMd = buf && (
      ((buf.match(/\*\*/g) || []).length % 2 === 1) ||
      ((buf.match(/`/g) || []).length % 2 === 1)
    );
    if (!buf) buf = piece;
    else if (hasUnclosedMd || ((bWords < 10 || pWords < 9) && bWords + pWords <= 32)) buf = `${buf} ${piece}`;
    else { chunks.push(buf); buf = piece; }
  }
  if (buf) chunks.push(buf);
  return chunks.length ? chunks : [trimmed];
}

function renderChunkedInline(rawText, chunkBaseId, enableChunks) {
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



/* Viewport-Fit Slide Splitter: tighter mobile cap so normal slides never scroll on phones */
export function stripDecorativeChapterBanner(md, isFirstMicro) {
  if (!md || !isFirstMicro) return md || "";
  return md.replace(/^!\[[^\]]*\]\(images\/ch_\d+\/image_001\.webp\)\s*\n*/m, "");
}

function isImageOnlyMarkdown(text) {
  const cleaned = String(text || "")
    .replace(/!\[[^\]]*\]\([^)]+\)/g, "")
    .replace(/---/g, "")
    .trim();
  return cleaned.length === 0 && /!\[[^\]]*\]\([^)]+\)/.test(String(text || ""));
}

function countProseWords(text) {
  return String(text || "")
    .replace(/!\[[^\]]*\]\([^)]+\)/g, "")
    .split(/\s+/)
    .filter(Boolean).length;
}

export function splitMarkdownIntoSlides(md) {
  if (!md) return [""];
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const blocks = [];
  let i = 0;

  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed === "---") { i++; continue; }

    if (/^#{1,4}\s+/.test(trimmed)) {
      const hLine = lines[i];
      i++;
      while (i < lines.length && !lines[i].trim()) i++;
      const nextLines = [hLine, ""];
      if (i < lines.length) {
        if (lines[i].trim().startsWith("|")) {
          while (i < lines.length && lines[i].trim().startsWith("|")) { nextLines.push(lines[i]); i++; }
        } else if (lines[i].trim().startsWith(">")) {
          while (i < lines.length && lines[i].trim().startsWith(">")) { nextLines.push(lines[i]); i++; }
        } else {
          while (i < lines.length && lines[i].trim() && lines[i].trim() !== "---") { nextLines.push(lines[i]); i++; }
        }
      }
      const blkText = nextLines.join("\n");
      blocks.push({ text: blkText, heavy: /\|/.test(blkText), isImage: false });
      continue;
    }

    if (trimmed.startsWith("|") && i + 1 < lines.length && /^\|[\s:|-]+\|/.test(lines[i + 1].trim())) {
      const tLines = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) { tLines.push(lines[i]); i++; }
      blocks.push({ text: tLines.join("\n"), heavy: true, isImage: false });
      continue;
    }

    if (trimmed.startsWith(">")) {
      const qLines = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) { qLines.push(lines[i]); i++; }
      blocks.push({ text: qLines.join("\n"), heavy: true, isImage: false });
      continue;
    }

    if (/^!\[[^\]]*\]\([^)]+\)$/.test(trimmed)) {
      blocks.push({ text: trimmed, heavy: false, isImage: true });
      i++;
      continue;
    }

    const bLines = [];
    const isList = /^([-*+]|\d+\.)\s+/.test(trimmed);
    while (i < lines.length && lines[i].trim() && lines[i].trim() !== "---") {
      if (!isList && /^([-*+]|\d+\.|#{1,4}\s+|!\[|\||>)/.test(lines[i].trim()) && bLines.length > 0) break;
      bLines.push(lines[i]);
      i++;
    }
    blocks.push({ text: bLines.join("\n"), heavy: false, isImage: false });
  }

  if (!blocks.length) return [md];

  const sz = parseFloat(state.bookSize) || 16.5;
  const sizeScale = sz >= 18.5 ? 0.78 : (sz <= 15 ? 1.12 : 1);
  const maxWords = Math.round((window.innerWidth <= 640 ? 46 : 94) * sizeScale);
  const slides = [];
  let buf = [];
  let bufWords = 0;

  for (const blk of blocks) {
    const wc = countProseWords(blk.text);
    const bufIsImgOnly = buf.length > 0 && bufWords === 0 && isImageOnlyMarkdown(buf.join("\n\n"));

    if (blk.isImage) {
      // Keep an image paired with the surrounding explanation rather than forcing an orphan slide
      buf.push(blk.text);
      continue;
    }

    if (bufIsImgOnly) {
      // Leading image(s): attach directly to the first prose/table block that explains them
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

  // Hard invariant: never leave an image-only slide when any text slide exists
  const merged = [];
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



/* Markdown & Callouts Renderer */
export function formatInline(text) {
  const tokens = [];
  const safe = String(text || "").replace(/<\/?(?:sup|sub|u|mark)\b[^>]*>/gi, (m) => {
    const idx = tokens.length;
    tokens.push(m.toLowerCase().replace(/\s+[^>]+/, ""));
    return `@@TAG${idx}@@`;
  });

  let out = escapeHtml(safe);
  out = out.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, alt, url) => {
    const cleanUrl = url.replace(/"/g, "%22");
    const cap = String(alt || "").trim();
    const showCap = cap && !/^image_\d+|fig_\d+/i.test(cap);
    return `<figure class="figure-frame"><img src="${cleanUrl}" alt="${cap}" loading="lazy" decoding="async" draggable="false" data-zoom="${cleanUrl}" />${showCap ? `<figcaption class="figure-caption">${cap}</figcaption>` : ""}<div class="figure-zoom-hint">برای بزرگنمایی کلیک کنید</div></figure>`;
  });
  out = out.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2" target="_blank" rel="noopener">$1</a>');
  out = out.replace(/`([^`]+)`/g, (_, codeBody) => {
    const idx = tokens.length;
    tokens.push(`<code>${codeBody}</code>`);
    return `@@TAG${idx}@@`;
  });
  out = out.replace(/\*\*\*([^*]+)\*\*\*/g, "<strong><em>$1</em></strong>");
  out = out.replace(/\*\*((?:[^*]|\*(?!\*))+?)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/(^|[\s(])_([^_]+)_([\s.,;:)!?]|$)/g, "$1<em>$2</em>$3");
  out = out.replace(/\*([^*]+)\*/g, "<em>$1</em>");
  out = out.replace(/@@TAG(\d+)@@/g, (_, idx) => tokens[Number(idx)] || "");
  return out;
}

const CALLOUT_LABELS = {
  INTUITION: { title: "بینش بالینی", cls: "callout-intuition" },
  PEARL: { title: "نکته تشخیصی", cls: "callout-pearl" },
  STEPS: { title: "مراحل کلیدی", cls: "callout-steps" },
  CASE: { title: "سناریوی بالینی", cls: "callout-case" },
  GOLD: { title: "نکته امتحانی", cls: "callout-gold" },
  HARRISON: { title: "نظر به‌روز Harrison 22e", cls: "callout-harrison" },
  SUMMARY: { title: "جمع‌بندی", cls: "callout-intuition" }
};

export function renderMarkdown(md, chunkPrefix = "", enableChunks = false) {
  if (!md) return "";
  const lines = md.replace(/\r\n/g, "\n").split("\n");
  const html = [];
  let i = 0;
  let blockCounter = 0;

  while (i < lines.length) {
    const trimmed = lines[i].trim();
    if (!trimmed) { i++; continue; }
    if (trimmed === "---") { html.push('<hr style="border:none;border-top:1px solid var(--border);margin:10px 0;">'); i++; continue; }

    const hMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (hMatch) {
      const lvl = Math.min(4, Math.max(2, hMatch[1].length));
      html.push(`<h${lvl}>${formatInline(hMatch[2])}</h${lvl}>`);
      i++;
      continue;
    }

    if (trimmed.startsWith("|") && i + 1 < lines.length && /^\|[\s:|-]+\|/.test(lines[i + 1].trim())) {
      const headers = trimmed.split("|").slice(1, -1).map((c) => c.trim());
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        rows.push(lines[i].trim().split("|").slice(1, -1).map((c) => c.trim()));
        i++;
      }
      let tbl = '<div class="table-wrap"><table><thead><tr>';
      for (const h of headers) tbl += `<th>${formatInline(h)}</th>`;
      tbl += "</tr></thead><tbody>";
      for (const r of rows) {
        tbl += "<tr>";
        for (let c = 0; c < headers.length; c++) tbl += `<td>${formatInline(r[c] || "")}</td>`;
        tbl += "</tr>";
      }
      tbl += "</tbody></table></div>";
      html.push(tbl);
      continue;
    }

    if (/^[-*+]\s+/.test(trimmed)) {
      html.push("<ul>");
      while (i < lines.length && /^[-*+]\s+/.test(lines[i].trim())) {
        blockCounter++;
        html.push(`<li>${renderChunkedInline(lines[i].trim().replace(/^[-*+]\s+/, ""), `${chunkPrefix}_b${blockCounter}`, enableChunks)}</li>`);
        i++;
      }
      html.push("</ul>");
      continue;
    }

    if (/^\d+\.\s+/.test(trimmed)) {
      html.push("<ol>");
      while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
        blockCounter++;
        html.push(`<li>${renderChunkedInline(lines[i].trim().replace(/^\d+\.\s+/, ""), `${chunkPrefix}_b${blockCounter}`, enableChunks)}</li>`);
        i++;
      }
      html.push("</ol>");
      continue;
    }

    if (trimmed.startsWith(">")) {
      const bq = [];
      while (i < lines.length && lines[i].trim().startsWith(">")) {
        bq.push(lines[i].trim().replace(/^>\s?/, ""));
        i++;
      }
      const firstLine = bq[0] || "";
      const calloutMatch = firstLine.match(/^\[!([A-Z]+)\]\s*(.*)$/);
      if (calloutMatch) {
        const kind = calloutMatch[1];
        const info = CALLOUT_LABELS[kind] || { title: kind, cls: "" };
        const customHead = (calloutMatch[2] || "").replace(/[🔎💎🩺📌]/g, "").trim();
        html.push(`<div class="clinical-callout ${info.cls}"><div class="clinical-callout-head">${escapeHtml(customHead || info.title)}</div>${renderMarkdown(bq.slice(1).join("\n"), `${chunkPrefix}_co${++blockCounter}`, enableChunks)}</div>`);
      } else {
        blockCounter++;
        html.push(`<blockquote>${renderChunkedInline(bq.join(" "), `${chunkPrefix}_b${blockCounter}`, enableChunks)}</blockquote>`);
      }
      continue;
    }

    if (/^!\[[^\]]*\]\([^)]+\)$/.test(trimmed)) {
      const figGroup = [];
      while (i < lines.length) {
        const cur = lines[i].trim();
        if (/^!\[[^\]]*\]\([^)]+\)$/.test(cur)) { figGroup.push(cur); i++; }
        else if (!cur && i + 1 < lines.length && /^!\[[^\]]*\]\([^)]+\)$/.test(lines[i + 1].trim())) { i++; }
        else break;
      }
      if (figGroup.length > 1) {
        html.push(`<div class="figure-grid">${figGroup.map((f) => formatInline(f)).join("")}</div>`);
      } else {
        html.push(formatInline(figGroup[0]));
      }
      continue;
    }

    const pLines = [];
    while (
      i < lines.length && lines[i].trim() && lines[i].trim() !== "---" &&
      !/^(#{1,4}\s+|[-*+]\s+|\d+\.\s+|>\s?|!\[[^\]]*\]\([^)]+\)$)/.test(lines[i].trim()) &&
      !(lines[i].trim().startsWith("|") && i + 1 < lines.length && /^\|[\s:|-]+\|/.test(lines[i + 1].trim()))
    ) {
      pLines.push(lines[i].trim());
      i++;
    }
    if (pLines.length) {
      blockCounter++;
      html.push(`<p>${renderChunkedInline(pLines.join(" "), `${chunkPrefix}_b${blockCounter}`, enableChunks)}</p>`);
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

const LEGACY_CORE_PREFIX_RE = /^(?:\*\*)?(?:دلیل\s+پاسخ\s+صحیح|پاسخ\s+صحیح|گزینه\s+صحیح|کلید\s+تفکیک\s*(?:و\s*دام\s+امتحانی)?|دام\s+امتحانی|تله\s+امتحانی)\s*:(?:\*\*)?\s*/;
const LEGACY_CORRECT_TAG_RE = /^(?:گزینه\s+)?(?:الف|ب|ج|د)(?:\s*\([^)]{0,120}\))?\s*(?:درست\s+است\.?\s*|صحیح\s+است\.?\s*|[—–-]\s*[^.\n]+\n?)/;

function isolateInlineBidiChains(html) {
  return String(html || "")
    .replace(
      /(?:<strong>)?<code>[^<]+<\/code>(?:\s*[←→]\s*<code>[^<]+<\/code>)+(?:<\/strong>)?/g,
      (m) => `<bdi dir="ltr" class="bidi-chain">${m.replace(/←/g, "→")}</bdi>`
    )
    .replace(
      /<code>([^<]*[←→][^<]*)<\/code>/g,
      (m) => `<bdi dir="ltr" class="bidi-chain">${m}</bdi>`
    );
}

function renderExpInline(text, chunkKey) {
  const rendered = chunkKey ? renderChunkedInline(text, chunkKey, true) : formatInline(text);
  return isolateInlineBidiChains(rendered);
}

function renderSummaryTableHtml(tblObj) {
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
    for (let c = 0; c < headers.length; c++) {
      out += `<td>${isolateInlineBidiChains(formatInline(String(r[c] ?? "")))}</td>`;
    }
    out += "</tr>";
  }
  out += "</tbody></table></div></div>";
  return out;
}

function parseLegacyOptionRow(rawBody) {
  const body = String(rawBody || "").trim();
  let badge = "•";
  let cleaned = body;

  const radMatch = body.match(/^(?:\*\*)?رد\s+گزینه\s*(الف|ب|ج|د)(?:\s*\*\*)?\s*/);
  const optMatch = !radMatch && body.match(/^(?:\*\*)?گزینه\s*(الف|ب|ج|د)(?:\s*\*\*)?\s*/);
  const bareMatch = !radMatch && !optMatch && body.match(/^(?:\*\*)?(الف|ب|ج|د)(?=\s*[\(\):—–-]|\*\*)/);
  const m = radMatch || optMatch || bareMatch;
  if (m) {
    badge = m[1];
    cleaned = body.slice(m[0].length).trim();
    cleaned = cleaned.replace(/^\*\*:\s*/, "**").replace(/^[:—–-]+\s*/, "").replace(/^\*\*\s*/, "");
    if (!cleaned.startsWith("(") && body.startsWith("**") && cleaned.includes("**") && !cleaned.startsWith("**")) {
      cleaned = `**${cleaned}`;
    }
    // Remove unbalanced leading bold markers left after prefix stripping
    const boldCount = (cleaned.match(/\*\*/g) || []).length;
    if (boldCount % 2 === 1) cleaned = cleaned.replace(/\*\*/, "");
    cleaned = cleaned.trim();
  }
  return { badge, body: cleaned || body };
}

/* Structure quiz explanation into 4 cards: Card 1 green (correct answer) + 3 secondary cards (الف→د wrong options) + optional end-of-subtopic summary table */
export function renderRichExplanation(rawMd, qObj = null) {
  const qPrefix = qObj ? `qexp_${qObj.q_id}` : "";
  const correctIdx = (qObj && Number.isInteger(qObj.correct_index) && qObj.correct_index >= 0 && qObj.correct_index < 4)
    ? qObj.correct_index
    : -1;
  const correctBadge = correctIdx >= 0 ? OPT_KEYS_FA[correctIdx] : "✓";

  // 1) New 4-card structured schema: explanation_core + option_notes[4] + optional summary_table
  if (qObj && typeof qObj.explanation_core === "string" && qObj.explanation_core.trim() && Array.isArray(qObj.option_notes) && qObj.option_notes.length === 4) {
    const coreLines = qObj.explanation_core.replace(/\r\n/g, "\n").split("\n").map((l) => l.trim()).filter(Boolean);
    const coreTextLines = [];
    const imgLines = [];
    for (const ln of coreLines) {
      if (/^!\[[^\]]*\]\([^)]+\)$/.test(ln)) imgLines.push(ln);
      else coreTextLines.push(ln);
    }
    const coreHtml = coreTextLines
      .map((l, i) => renderExpInline(l, qPrefix ? `${qPrefix}_c${i}` : ""))
      .join("<br>");

    const wrongRows = [];
    for (let i = 0; i < 4; i++) {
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
    wrongRows.forEach((row, i) => {
      html += `
        <div class="exp-opt-row is-wrong">
          <span class="exp-opt-badge is-wrong">${escapeHtml(row.badge)}</span>
          <span class="exp-opt-text">${renderExpInline(row.body, qPrefix ? `${qPrefix}_o${row.idx ?? i}` : "")}</span>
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

  // 2) Legacy explanation_fa fallback: render clean 4 cards, real HTML tables, and proper الف/ب/ج/د badges
  const lines = String(rawMd || "").replace(/\r\n/g, "\n").split("\n").map((l) => l.trim()).filter(Boolean);
  const coreLines = [];
  const callouts = [];
  const imgLines = [];
  const optRows = [];
  const tables = [];

  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i];
    if (/^!\[[^\]]*\]\([^)]+\)$/.test(ln)) {
      imgLines.push(ln);
    } else if (ln.startsWith("|") && i + 1 < lines.length && /^\|[\s:|-]+\|/.test(lines[i + 1])) {
      const headers = ln.split("|").slice(1, -1).map((c) => c.trim());
      i += 2;
      const rows = [];
      while (i < lines.length && lines[i].startsWith("|")) {
        rows.push(lines[i].split("|").slice(1, -1).map((c) => c.trim()));
        i++;
      }
      i--;
      if (headers.length && rows.length) tables.push({ headers, rows });
    } else if (ln.startsWith(">")) {
      const bq = [];
      while (i < lines.length && lines[i].startsWith(">")) {
        bq.push(lines[i].replace(/^>\s?/, ""));
        i++;
      }
      i--;
      callouts.push(bq);
    } else if (/^[-*+]\s+/.test(ln)) {
      const rawBody = ln.replace(/^[-*+]\s+/, "");
      optRows.push(parseLegacyOptionRow(rawBody));
    } else {
      if (LEGACY_OPT_DROP_HEADINGS.some((re) => re.test(ln))) continue;
      let cleanLn = ln.replace(LEGACY_CORE_PREFIX_RE, "");
      if (coreLines.length === 0 && cleanLn !== ln) {
        cleanLn = cleanLn.replace(LEGACY_CORRECT_TAG_RE, "").trim();
      }
      if (cleanLn) coreLines.push(cleanLn);
    }
  }

  // Sort wrong-option cards in natural الف -> د order and drop any duplicate card matching the correct letter
  const letterOrder = new Map(OPT_KEYS_FA.map((k, idx) => [k, idx]));
  const filteredOpts = optRows
    .filter((r) => !(correctIdx >= 0 && r.badge === OPT_KEYS_FA[correctIdx]))
    .sort((a, b) => (letterOrder.has(a.badge) ? letterOrder.get(a.badge) : 9) - (letterOrder.has(b.badge) ? letterOrder.get(b.badge) : 9));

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
    html += callouts.map((bq, idx) => {
      const firstLine = bq[0] || "";
      const calloutMatch = firstLine.match(/^\[!([A-Z]+)\]\s*(.*)$/);
      if (calloutMatch) {
        const kind = calloutMatch[1];
        const info = CALLOUT_LABELS[kind] || { title: kind, cls: "" };
        const customHead = (calloutMatch[2] || "").replace(/[🔎💎🩺📌]/g, "").trim();
        const bodyLines = bq.slice(1).filter(Boolean);
        const bodyHtml = bodyLines.map((l, bi) => renderExpInline(l, qPrefix ? `${qPrefix}_co${idx}_${bi}` : "")).join("<br>");
        return `<div class="clinical-callout ${info.cls}"><div class="clinical-callout-head">${escapeHtml(customHead || info.title)}</div><div class="clinical-callout-body">${bodyHtml}</div></div>`;
      }
      const bqText = bq.filter(Boolean).join(" ");
      return `<blockquote>${renderExpInline(bqText, qPrefix ? `${qPrefix}_bq${idx}` : "")}</blockquote>`;
    }).join("");
  }
  if (imgLines.length) {
    html += `<div class="quiz-exp-figures ${imgLines.length > 1 ? "is-multi" : ""}">${imgLines.map((l) => formatInline(l)).join("")}</div>`;
  }
  if (tables.length) {
    html += tables.map((t) => renderSummaryTableHtml(t)).join("");
  }
  return html || renderMarkdown(rawMd, qPrefix, Boolean(qPrefix));
}
