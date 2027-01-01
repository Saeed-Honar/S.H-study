import fs from "node:fs";
import crypto from "node:crypto";
import zlib from "node:zlib";

// Deterministic ZIP-entry-aware binary delta patcher (SPATCH01 format, gzipped).
// Copies unchanged raw ZIP entries byte-for-byte from oldApk -> newApk, emitting only changed
// entries, Central Directory, and APK Signing Block as compressed ADD blocks.
const MAGIC = Buffer.from("SPATCH01", "ascii");
const OP_END = 0x00;
const OP_COPY = 0x01;
const OP_ADD = 0x02;
const LOCAL_SIG = 0x04034b50;
const DD_SIG = 0x08074b50;
const CD_SIG = 0x02014b50;
const SIGNING_BLOCK_MAGIC = "APK Sig Block 42";

function sha256Buf(buf) {
  return crypto.createHash("sha256").update(buf).digest();
}

function findSigningBlockStart(buf) {
  // Locate EOCD (last 65557 bytes)
  const searchStart = Math.max(0, buf.length - 65557);
  let eocdOffset = -1;
  for (let i = buf.length - 22; i >= searchStart; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }
  if (eocdOffset < 0) return buf.length;
  const cdOffset = buf.readUInt32LE(eocdOffset + 16);
  if (cdOffset >= 24 && buf.subarray(cdOffset - 16, cdOffset).toString("ascii") === SIGNING_BLOCK_MAGIC) {
    const blockSize = Number(buf.readBigUInt64LE(cdOffset - 24));
    const start = cdOffset - blockSize - 8;
    if (start >= 0) return start;
  }
  return cdOffset;
}

function parseZipLocalEntries(buf) {
  const limit = findSigningBlockStart(buf);
  const entries = [];
  let pos = 0;
  while (pos + 30 <= limit) {
    const sig = buf.readUInt32LE(pos);
    if (sig !== LOCAL_SIG) break;
    const flags = buf.readUInt16LE(pos + 6);
    const method = buf.readUInt16LE(pos + 8);
    let crc = buf.readUInt32LE(pos + 14);
    let compSize = buf.readUInt32LE(pos + 18);
    let uncompSize = buf.readUInt32LE(pos + 22);
    const nameLen = buf.readUInt16LE(pos + 26);
    const extraLen = buf.readUInt16LE(pos + 28);
    const name = buf.subarray(pos + 30, pos + 30 + nameLen).toString("utf8");
    const dataStart = pos + 30 + nameLen + extraLen;
    let end = dataStart + compSize;

    // Handle streaming data descriptor (rare in APKs, included for completeness)
    if ((flags & 0x08) !== 0 && compSize === 0) {
      let scan = dataStart;
      let found = -1;
      while (scan + 16 <= limit) {
        if (buf.readUInt32LE(scan) === DD_SIG) {
          const maybeComp = buf.readUInt32LE(scan + 8);
          if (scan - dataStart === maybeComp) {
            crc = buf.readUInt32LE(scan + 4);
            compSize = maybeComp;
            uncompSize = buf.readUInt32LE(scan + 12);
            found = scan + 16;
            break;
          }
        }
        scan++;
      }
      if (found < 0) break;
      end = found;
    } else if ((flags & 0x08) !== 0) {
      if (end + 16 <= limit && buf.readUInt32LE(end) === DD_SIG) end += 16;
      else if (end + 12 <= limit) end += 12;
    }

    if (end > limit || end <= pos) break;
    entries.push({ start: pos, end, len: end - pos, name, method, crc, compSize, uncompSize });
    pos = end;
  }
  return entries;
}

export function buildPatchBuffer(oldBuf, newBuf) {
  const oldSha = sha256Buf(oldBuf);
  const newSha = sha256Buf(newBuf);

  // Map raw entry signatures -> list of matching byte ranges in oldApk
  const oldByKey = new Map();
  for (const e of parseZipLocalEntries(oldBuf)) {
    const key = `${e.name}\0${e.method}\0${e.crc}\0${e.compSize}\0${e.uncompSize}\0${e.len}`;
    let arr = oldByKey.get(key);
    if (!arr) {
      arr = [];
      oldByKey.set(key, arr);
    }
    arr.push(e);
  }

  // Build op list
  const ops = [];
  let copyTotal = 0;
  let addTotal = 0;
  let lastAddStart = 0;

  const flushAdd = (upTo) => {
    if (upTo <= lastAddStart) return;
    ops.push({ type: OP_ADD, start: lastAddStart, len: upTo - lastAddStart });
    addTotal += upTo - lastAddStart;
    lastAddStart = upTo;
  };

  const pushCopy = (oldOffset, len) => {
    const prev = ops[ops.length - 1];
    if (prev && prev.type === OP_COPY && prev.oldOffset + prev.len === oldOffset && prev.len + len <= 0x7fffffff) {
      prev.len += len;
    } else {
      ops.push({ type: OP_COPY, oldOffset, len });
    }
    copyTotal += len;
  };

  const newEntries = parseZipLocalEntries(newBuf);
  for (const e of newEntries) {
    const key = `${e.name}\0${e.method}\0${e.crc}\0${e.compSize}\0${e.uncompSize}\0${e.len}`;
    const cands = oldByKey.get(key);
    let matched = null;
    if (cands) {
      const slice = newBuf.subarray(e.start, e.end);
      for (const c of cands) {
        if (oldBuf.subarray(c.start, c.end).equals(slice)) {
          matched = c;
          break;
        }
      }
    }
    if (matched) {
      flushAdd(e.start);
      pushCopy(matched.start, e.len);
      lastAddStart = e.end;
    }
  }
  flushAdd(newBuf.length);

  // Encode SPATCH01 stream
  const parts = [];
  const header = Buffer.alloc(8 + 8 + 8 + 32 + 32);
  MAGIC.copy(header, 0);
  header.writeBigUInt64BE(BigInt(oldBuf.length), 8);
  header.writeBigUInt64BE(BigInt(newBuf.length), 16);
  oldSha.copy(header, 24);
  newSha.copy(header, 56);
  parts.push(header);

  for (const op of ops) {
    if (op.type === OP_COPY) {
      const rec = Buffer.alloc(1 + 8 + 4);
      rec.writeUInt8(OP_COPY, 0);
      rec.writeBigUInt64BE(BigInt(op.oldOffset), 1);
      rec.writeUInt32BE(op.len, 9);
      parts.push(rec);
    } else {
      const rec = Buffer.alloc(1 + 4);
      rec.writeUInt8(OP_ADD, 0);
      rec.writeUInt32BE(op.len, 1);
      parts.push(rec);
      parts.push(newBuf.subarray(op.start, op.start + op.len));
    }
  }
  parts.push(Buffer.from([OP_END]));

  const rawPatch = Buffer.concat(parts);
  const gzPatch = zlib.gzipSync(rawPatch, { level: 9 });
  return { gzPatch, rawBytes: rawPatch.length, copyTotal, addTotal, oldSha: oldSha.toString("hex"), newSha: newSha.toString("hex") };
}

export function verifyPatchRoundtrip(oldBuf, gzPatchBuf, expectedNewShaHex) {
  const raw = zlib.gunzipSync(gzPatchBuf);
  if (!raw.subarray(0, 8).equals(MAGIC)) throw new Error("Bad magic");
  const expectedOldSize = Number(raw.readBigUInt64BE(8));
  const expectedNewSize = Number(raw.readBigUInt64BE(16));
  const expectedOldSha = raw.subarray(24, 56);
  const expectedNewSha = raw.subarray(56, 88);
  if (expectedOldSize !== oldBuf.length) throw new Error("Old size mismatch");
  if (!sha256Buf(oldBuf).equals(expectedOldSha)) throw new Error("Old sha mismatch");

  const chunks = [];
  let pos = 88;
  let written = 0;
  while (pos < raw.length) {
    const op = raw.readUInt8(pos++);
    if (op === OP_END) break;
    if (op === OP_COPY) {
      const offset = Number(raw.readBigUInt64BE(pos));
      pos += 8;
      const len = raw.readUInt32BE(pos);
      pos += 4;
      chunks.push(oldBuf.subarray(offset, offset + len));
      written += len;
    } else if (op === OP_ADD) {
      const len = raw.readUInt32BE(pos);
      pos += 4;
      chunks.push(raw.subarray(pos, pos + len));
      pos += len;
      written += len;
    } else {
      throw new Error(`Unknown op ${op}`);
    }
  }
  if (written !== expectedNewSize) throw new Error("New size mismatch");
  const out = Buffer.concat(chunks);
  const gotSha = sha256Buf(out);
  if (!gotSha.equals(expectedNewSha)) throw new Error("New sha mismatch");
  if (expectedNewShaHex && gotSha.toString("hex") !== expectedNewShaHex) throw new Error("Manifest sha mismatch");
  return true;
}

// CLI entry: node scripts/build-apk-patch.mjs <old.apk> <new.apk> <out.spatch>
const isDirect = process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, "/").split("/").pop());
if (isDirect && process.argv.length >= 5) {
  const [oldPath, newPath, outPath] = process.argv.slice(2);
  const oldBuf = fs.readFileSync(oldPath);
  const newBuf = fs.readFileSync(newPath);
  const res = buildPatchBuffer(oldBuf, newBuf);
  verifyPatchRoundtrip(oldBuf, res.gzPatch, res.newSha);
  fs.writeFileSync(outPath, res.gzPatch);
  const patchSha = sha256Buf(res.gzPatch).toString("hex");
  const savedPct = ((1 - res.gzPatch.length / newBuf.length) * 100).toFixed(1);
  console.log(
    JSON.stringify({
      ok: true,
      outPath,
      patchSize: res.gzPatch.length,
      patchSha256: patchSha,
      oldSize: oldBuf.length,
      newSize: newBuf.length,
      newSha256: res.newSha,
      copyBytes: res.copyTotal,
      addBytes: res.addTotal,
      savedPct: Number(savedPct)
    })
  );
}
