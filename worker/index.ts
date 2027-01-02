/* Scrub Cloudflare Worker — Layer 2 Content Protection Gate + Security Headers
 *
 * Protects /data/*, /images/courses/*, /offline-bundles/*, and /offline-manifest.json
 * behind verified Supabase Auth sessions (HttpOnly HMAC-signed cookie or Bearer JWT)
 * and optional server-side subscription verification (public.subscriptions).
 *
 * Fail-closed design (SEC-5): when GATE_ENFORCE === "true" and GATE_SECRET is unset,
 * protected routes return 503 instead of falling back to a default key.
 */

export interface AssetsBinding {
  fetch(request: Request | string): Promise<Response>;
}

export interface WorkerEnv {
  ASSETS: AssetsBinding;
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  GATE_SECRET?: string;
  GATE_ENFORCE?: string;
  REQUIRE_SUBSCRIPTION?: string;
  ALLOW_OFFLINE_BUNDLES?: string;
}

const COOKIE_NAME = "scrub_gate";
const GATE_TTL_SEC = 12 * 3600; // 12 hours
const MIN_SECRET_LEN = 32;

const PROTECTED_PREFIXES = ["/data/", "/images/", "/offline-bundles/"];
const PROTECTED_EXACT = new Set(["/offline-manifest.json"]);

const SECURITY_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "Cross-Origin-Opener-Policy": "same-origin",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=()",
  "Content-Security-Policy":
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self'; connect-src 'self' https:; worker-src 'self'; manifest-src 'self'; frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'"
};

function normalizeGatePath(rawPathname: string): string | null {
  let decoded = rawPathname;
  try {
    decoded = decodeURIComponent(rawPathname);
  } catch {
    return null;
  }
  if (decoded.includes("\0") || decoded.includes("\\")) return null;
  const parts = decoded.split("/");
  const resolved: string[] = [];
  for (const seg of parts) {
    if (!seg || seg === ".") continue;
    if (seg === "..") {
      resolved.pop();
      continue;
    }
    resolved.push(seg);
  }
  return `/${resolved.join("/")}`.toLowerCase();
}

function isProtectedPath(normalizedLowerPath: string): boolean {
  if (PROTECTED_EXACT.has(normalizedLowerPath)) return true;
  return PROTECTED_PREFIXES.some((p) => normalizedLowerPath.startsWith(p));
}

function isSameOriginPost(request: Request, url: URL): boolean {
  const secFetchSite = (request.headers.get("Sec-Fetch-Site") || "").toLowerCase();
  if (secFetchSite === "cross-site") return false;
  const origin = request.headers.get("Origin");
  if (!origin) return true;
  return origin === url.origin;
}

function bytesToBase64Url(bytes: Uint8Array): string {
  let bin = "";
  for (let i = 0; i < bytes.length; i += 1) bin += String.fromCharCode(bytes[i]);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function base64UrlToBytes(input: string): Uint8Array | null {
  try {
    const padded = input.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (input.length % 4)) % 4);
    const bin = atob(padded);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

function timingSafeEqualBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function hmacSha256(secret: string, message: string): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    enc.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(message));
  return new Uint8Array(sig);
}

export async function signGateToken(
  secret: string,
  payload: { sub: string; exp: number; plan: string }
): Promise<string> {
  const body = bytesToBase64Url(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = bytesToBase64Url(await hmacSha256(secret, body));
  return `${body}.${sig}`;
}

export async function verifyGateToken(
  secret: string,
  token: string,
  nowSec = Math.floor(Date.now() / 1000)
): Promise<{ sub: string; exp: number; plan: string } | null> {
  if (!secret || secret.length < MIN_SECRET_LEN || !token) return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [body, sigPart] = parts;
  const actualSig = base64UrlToBytes(sigPart);
  if (!actualSig) return null;
  const expectedSig = await hmacSha256(secret, body);
  if (!timingSafeEqualBytes(actualSig, expectedSig)) return null;
  const decoded = base64UrlToBytes(body);
  if (!decoded) return null;
  try {
    const parsed = JSON.parse(new TextDecoder().decode(decoded)) as {
      sub?: string;
      exp?: number;
      plan?: string;
    };
    if (!parsed.sub || typeof parsed.exp !== "number" || parsed.exp <= nowSec) return null;
    return { sub: parsed.sub, exp: parsed.exp, plan: parsed.plan || "free" };
  } catch {
    return null;
  }
}

function readCookie(cookieHeader: string | null, name: string): string {
  if (!cookieHeader) return "";
  for (const part of cookieHeader.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    if (part.slice(0, idx).trim() === name) return part.slice(idx + 1).trim();
  }
  return "";
}

function jsonResponse(body: unknown, status: number, extraHeaders: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      ...SECURITY_HEADERS,
      ...extraHeaders
    }
  });
}

function withSecurityHeaders(resp: Response, isPrivateAsset: boolean): Response {
  const headers = new Headers(resp.headers);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) {
    headers.set(k, v);
  }
  if (isPrivateAsset) {
    headers.set("Cache-Control", "private, no-store");
    headers.set("Vary", "Cookie, Authorization");
  }
  return new Response(resp.body, {
    status: resp.status,
    statusText: resp.statusText,
    headers
  });
}

async function verifySupabaseUser(
  env: WorkerEnv,
  accessToken: string
): Promise<{ id: string; emailConfirmed: boolean } | null> {
  const baseUrl = (env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const anonKey = (env.SUPABASE_ANON_KEY || "").trim();
  if (!baseUrl || !anonKey || !accessToken) return null;
  try {
    const resp = await fetch(`${baseUrl}/auth/v1/user`, {
      method: "GET",
      headers: {
        apikey: anonKey,
        Authorization: `Bearer ${accessToken}`
      }
    });
    if (!resp.ok) return null;
    const user = (await resp.json()) as { id?: string; email_confirmed_at?: string | null; confirmed_at?: string | null };
    if (!user?.id) return null;
    return {
      id: user.id,
      emailConfirmed: Boolean(user.email_confirmed_at || user.confirmed_at)
    };
  } catch {
    return null;
  }
}

async function checkActiveSubscription(
  env: WorkerEnv,
  accessToken: string,
  userId: string
): Promise<{ active: boolean; plan: string }> {
  const baseUrl = (env.SUPABASE_URL || "").trim().replace(/\/+$/, "");
  const anonKey = (env.SUPABASE_ANON_KEY || "").trim();
  if (!baseUrl || !anonKey) return { active: false, plan: "free" };
  try {
    const resp = await fetch(
      `${baseUrl}/rest/v1/subscriptions?user_id=eq.${encodeURIComponent(userId)}&select=plan,status,expires_at&limit=1`,
      {
        method: "GET",
        headers: {
          apikey: anonKey,
          Authorization: `Bearer ${accessToken}`
        }
      }
    );
    if (!resp.ok) return { active: false, plan: "free" };
    const rows = (await resp.json()) as Array<{ plan?: string; status?: string; expires_at?: string }>;
    const row = rows?.[0];
    if (!row || row.status !== "active") return { active: false, plan: "free" };
    const expMs = Date.parse(row.expires_at || "");
    if (!Number.isFinite(expMs) || expMs <= Date.now()) return { active: false, plan: "free" };
    return { active: true, plan: row.plan || "pro" };
  } catch {
    return { active: false, plan: "free" };
  }
}

export async function handleWorkerRequest(request: Request, env: WorkerEnv): Promise<Response> {
  const url = new URL(request.url);
  const normPath = normalizeGatePath(url.pathname);
  if (!normPath) {
    return jsonResponse({ error: "invalid_path" }, 400);
  }

  if (normPath === "/api/gate-logout") {
    if (request.method !== "POST") return jsonResponse({ error: "method_not_allowed" }, 405);
    if (!isSameOriginPost(request, url)) return jsonResponse({ error: "forbidden_origin" }, 403);
    return jsonResponse(
      { ok: true },
      200,
      {
        "Set-Cookie": `${COOKIE_NAME}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`
      }
    );
  }

  if (normPath === "/api/gate-session") {
    if (request.method !== "POST") return jsonResponse({ error: "method_not_allowed" }, 405);
    if (!isSameOriginPost(request, url)) return jsonResponse({ error: "forbidden_origin" }, 403);
    const secret = (env.GATE_SECRET || "").trim();
    if (secret.length < MIN_SECRET_LEN) {
      return jsonResponse({ error: "gate_not_configured" }, 503);
    }
    const authHeader = request.headers.get("Authorization") || "";
    const match = authHeader.match(/^Bearer\s+([A-Za-z0-9._-]+)$/i);
    if (!match) return jsonResponse({ error: "missing_bearer_token" }, 401);

    const user = await verifySupabaseUser(env, match[1]);
    if (!user) return jsonResponse({ error: "invalid_session" }, 401);

    let plan = "free";
    if (env.REQUIRE_SUBSCRIPTION === "true") {
      const sub = await checkActiveSubscription(env, match[1], user.id);
      if (!sub.active) return jsonResponse({ error: "subscription_required" }, 403);
      plan = sub.plan;
    }

    const exp = Math.floor(Date.now() / 1000) + GATE_TTL_SEC;
    const token = await signGateToken(secret, { sub: user.id, exp, plan });
    return jsonResponse(
      { ok: true, plan, expiresAt: exp },
      200,
      {
        "Set-Cookie": `${COOKIE_NAME}=${token}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=${GATE_TTL_SEC}`
      }
    );
  }

  const protectedRoute = isProtectedPath(normPath);
  const enforce = env.GATE_ENFORCE === "true";

  if (protectedRoute && enforce) {
    if (normPath.startsWith("/offline-bundles/") && env.ALLOW_OFFLINE_BUNDLES === "false") {
      return jsonResponse({ error: "offline_bundles_disabled" }, 403);
    }
    const secret = (env.GATE_SECRET || "").trim();
    if (secret.length < MIN_SECRET_LEN) {
      return jsonResponse({ error: "gate_misconfigured" }, 503);
    }

    const cookieVal = readCookie(request.headers.get("Cookie"), COOKIE_NAME);
    const cookiePayload = cookieVal ? await verifyGateToken(secret, cookieVal) : null;
    let authorized = Boolean(cookiePayload);

    if (!authorized) {
      const authHeader = request.headers.get("Authorization") || "";
      const match = authHeader.match(/^Bearer\s+([A-Za-z0-9._-]+)$/i);
      if (match) {
        const user = await verifySupabaseUser(env, match[1]);
        if (user) {
          if (env.REQUIRE_SUBSCRIPTION === "true") {
            const sub = await checkActiveSubscription(env, match[1], user.id);
            authorized = sub.active;
          } else {
            authorized = true;
          }
        }
      }
    }

    if (!authorized) {
      return jsonResponse({ error: "authentication_required" }, 401);
    }
  }

  const assetResp = await env.ASSETS.fetch(request);
  return withSecurityHeaders(assetResp, protectedRoute && enforce);
}

export default {
  fetch(request: Request, env: WorkerEnv): Promise<Response> {
    return handleWorkerRequest(request, env);
  }
};
