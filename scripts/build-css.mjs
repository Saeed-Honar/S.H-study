import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";

const ROOT = process.cwd();
const SRC = path.join(ROOT, "styles.css");
const OUT = path.join(ROOT, "styles.min.css");

/**
 * Deterministic zero-dependency CSS minifier.
 * Preserves quoted strings, calc()/min()/max()/clamp() +/- whitespace, and media query syntax.
 */
function minifyCss(css) {
  const tokens = [];
  let i = 0;
  const n = css.length;
  let out = "";

  while (i < n) {
    const ch = css[i];
    // Preserve single/double quoted strings verbatim
    if (ch === '"' || ch === "'") {
      const q = ch;
      let j = i + 1;
      while (j < n) {
        if (css[j] === "\\") { j += 2; continue; }
        if (css[j] === q) { j += 1; break; }
        j += 1;
      }
      const idx = tokens.push(css.slice(i, j)) - 1;
      out += `\u0000STR${idx}\u0000`;
      i = j;
      continue;
    }
    // Strip /* ... */ comments
    if (ch === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      if (end === -1) break;
      i = end + 2;
      continue;
    }
    out += ch;
    i += 1;
  }

  // Collapse whitespace
  out = out.replace(/\s+/g, " ");
  // Trim safe structural delimiters ONLY (never + or - so calc(a - b) stays valid!)
  out = out.replace(/\s*([{};,>~])\s*/g, "$1");
  // Trim spaces around ':' only when safe (keeps "and (" / pseudo-selectors intact)
  out = out.replace(/:\s+/g, ":");
  // Remove trailing semicolon before '}'
  out = out.replace(/;}/g, "}");
  // Restore quoted strings verbatim
  out = out.replace(/\u0000STR(\d+)\u0000/g, (_, idx) => tokens[Number(idx)]);
  return out.trim() + "\n";
}

const raw = fs.readFileSync(SRC, "utf8");
const min = minifyCss(raw);

// Sanity-check brace balance before writing
let depth = 0;
for (let i = 0; i < min.length; i += 1) {
  if (min[i] === "{") depth += 1;
  else if (min[i] === "}") depth -= 1;
  if (depth < 0) throw new Error("Minified CSS has extra closing brace!");
}
if (depth !== 0) throw new Error(`Minified CSS unbalanced braces (depth=${depth})`);

fs.writeFileSync(OUT, min, "utf8");
const rawGz = zlib.gzipSync(raw).length;
const minGz = zlib.gzipSync(min).length;
console.log(
  `styles.css (${(raw.length / 1024).toFixed(1)}KB raw / ${(rawGz / 1024).toFixed(1)}KB gz) -> ` +
  `styles.min.css (${(min.length / 1024).toFixed(1)}KB raw / ${(minGz / 1024).toFixed(1)}KB gz) ` +
  `[-${((rawGz - minGz) / 1024).toFixed(1)}KB gz / -${(100 * (rawGz - minGz) / rawGz).toFixed(1)}%]`
);
