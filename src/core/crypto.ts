/* Crypto: local-only salted PBKDF2-SHA256 helper for offline login cache
 * (legacy unprefixed SHA-256 verification retained strictly for pre-Auth migration / old offline sessions).
 */
const PBKDF2_PREFIX = "pbkdf2";
const PBKDF2_ITERATIONS = 100_000;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

function hexToBytes(hex: string): Uint8Array<ArrayBuffer> {
  const clean = hex.trim();
  const buf = new ArrayBuffer(Math.floor(clean.length / 2));
  const out = new Uint8Array(buf);
  for (let i = 0; i < out.length; i += 1) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
  }
  return out;
}

function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) {
    diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  }
  return diff === 0;
}

export function randomSaltHex(): string {
  const arr = new Uint8Array(16);
  if (typeof globalThis.crypto !== "undefined" && typeof globalThis.crypto.getRandomValues === "function") {
    globalThis.crypto.getRandomValues(arr);
    return bytesToHex(arr);
  }
  throw new Error("Secure random generator unavailable in this browser context.");
}

async function legacySha256Hex(password: string, saltHex: string): Promise<string> {
  const raw = new TextEncoder().encode(`${saltHex}:${password}`);
  const buf = await globalThis.crypto.subtle.digest("SHA-256", raw);
  return bytesToHex(new Uint8Array(buf));
}

async function pbkdf2Hash(password: string, saltHex: string, iterations = PBKDF2_ITERATIONS): Promise<string> {
  const enc = new TextEncoder();
  const keyMaterial = await globalThis.crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const saltBytes = hexToBytes(saltHex);
  const bits = await globalThis.crypto.subtle.deriveBits(
    { name: "PBKDF2", salt: saltBytes, iterations, hash: "SHA-256" },
    keyMaterial,
    256
  );
  return `${PBKDF2_PREFIX}$${iterations}$${bytesToHex(new Uint8Array(bits))}`;
}

export async function hashPassword(password: string, saltHex: string): Promise<string> {
  if (typeof globalThis.crypto !== "undefined" && globalThis.crypto.subtle) {
    return pbkdf2Hash(password, saltHex, PBKDF2_ITERATIONS);
  }
  throw new Error("Web Crypto API unavailable in this browser context.");
}

export async function verifyPassword(password: string, saltHex: string, storedHash: string): Promise<boolean> {
  if (!password || !saltHex || !storedHash) return false;
  if (typeof globalThis.crypto === "undefined" || !globalThis.crypto.subtle) return false;
  if (storedHash.startsWith(`${PBKDF2_PREFIX}$`)) {
    const parts = storedHash.split("$");
    const iters = Number(parts[1]);
    if (parts.length !== 3 || !Number.isFinite(iters) || iters < 10_000 || iters > 1_000_000) return false;
    const derived = await pbkdf2Hash(password, saltHex, iters);
    return timingSafeEqual(derived, storedHash);
  }
  // Legacy un-iterated SHA-256 fallback only for verifying pre-PBKDF2 cached hashes
  const legacy = await legacySha256Hex(password, saltHex);
  return timingSafeEqual(legacy, storedHash);
}
