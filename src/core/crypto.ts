/* Crypto: salted SHA-256 helper for cross-device username + password login on Supabase */
function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function randomSaltHex(): string {
  const arr = new Uint8Array(16);
  if (typeof window !== "undefined" && window.crypto && typeof window.crypto.getRandomValues === "function") {
    window.crypto.getRandomValues(arr);
    return bytesToHex(arr);
  }
  throw new Error("Secure random generator unavailable in this browser context.");
}

export async function hashPassword(password: string, saltHex: string): Promise<string> {
  const raw = new TextEncoder().encode(`${saltHex}:${password}`);
  if (typeof crypto !== "undefined" && crypto.subtle) {
    const buf = await crypto.subtle.digest("SHA-256", raw);
    return bytesToHex(new Uint8Array(buf));
  }
  // Fallback for rare non-HTTPS local preview without subtle crypto
  let h = 2166136261;
  for (const b of raw) {
    h ^= b;
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}
