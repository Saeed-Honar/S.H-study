import { beforeEach, describe, expect, it, vi } from "vitest";
import { hashPassword, randomSaltHex, verifyPassword } from "../src/core/crypto";
import { buildDiagnosticReport, clearClientErrors, isChunkLoadError, readClientErrors, recordClientError } from "../src/core/errorLog";
import { formatInline, sanitizeMarkdownUrl } from "../src/core/markdown";
import { defaultProfile, writeProfileMirror } from "../src/core/storage";
import { state, syncMeta } from "../src/core/store";
import * as sync from "../src/core/sync";
import { applyAppUpdate } from "../src/core/updater";

describe("Phase 1 — markdown URL sanitization", () => {
  it("blocks javascript:, data:, vbscript:, and protocol-relative URLs", () => {
    expect(sanitizeMarkdownUrl("javascript:alert(1)", "link")).toBe("");
    expect(sanitizeMarkdownUrl("JaVaScRiPt:alert(1)", "link")).toBe("");
    expect(sanitizeMarkdownUrl("&#106;avascript:alert(1)", "link")).toBe("");
    expect(sanitizeMarkdownUrl("data:text/html,<script>alert(1)</script>", "link")).toBe("");
    expect(sanitizeMarkdownUrl("data:image/svg+xml,<svg onload=alert(1)>", "img")).toBe("");
    expect(sanitizeMarkdownUrl("vbscript:msgbox(1)", "img")).toBe("");
    expect(sanitizeMarkdownUrl("//evil.example/x.js", "img")).toBe("");
    expect(sanitizeMarkdownUrl("mailto:test@example.com", "img")).toBe("");
  });

  it("allows safe relative, http, https, and mailto (links only) URLs with noreferrer", () => {
    const linkHtml = formatInline("[Site](https://example.com/a?x=1) and [Mail](mailto:a@b.com)");
    expect(linkHtml).toContain('href="https://example.com/a?x=1"');
    expect(linkHtml).toContain('rel="noopener noreferrer"');
    expect(linkHtml).toContain('href="mailto:a@b.com"');

    const badLinkHtml = formatInline("[Click](javascript:alert(1))");
    expect(badLinkHtml).not.toContain("<a ");
    expect(badLinkHtml).toContain("Click");

    const badImgHtml = formatInline("![Chart](javascript:alert(1))");
    expect(badImgHtml).not.toContain("<img ");
    expect(badImgHtml).toContain("Chart");

    const okImgHtml = formatInline("![ECG](images/ch_001/ecg.webp)");
    expect(okImgHtml).toContain('src="images/ch_001/ecg.webp"');
  });
});

describe("Phase 1 — PBKDF2 offline hash & legacy verification", () => {
  it("hashes passwords with PBKDF2-SHA256 and verifies correctly", async () => {
    const salt = randomSaltHex();
    const hash = await hashPassword("clinical-pass-123", salt);
    expect(hash.startsWith("pbkdf2$100000$")).toBe(true);
    expect(await verifyPassword("clinical-pass-123", salt, hash)).toBe(true);
    expect(await verifyPassword("wrong-pass", salt, hash)).toBe(false);
  });

  it("still verifies legacy un-iterated SHA-256 hashes for migration compatibility", async () => {
    const salt = "0123456789abcdef0123456789abcdef";
    const raw = new TextEncoder().encode(`${salt}:oldpass`);
    const buf = await crypto.subtle.digest("SHA-256", raw);
    const legacyHash = Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, "0")).join("");
    expect(await verifyPassword("oldpass", salt, legacyHash)).toBe(true);
    expect(await verifyPassword("nope", salt, legacyHash)).toBe(false);
  });
});

describe("Phase 1 — errorLog ring buffer & chunk error detection", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("detects dynamic import chunk load errors", () => {
    expect(isChunkLoadError(new TypeError("Failed to fetch dynamically imported module: ./QuizView.js"))).toBe(true);
    expect(isChunkLoadError(new Error("ChunkLoadError: Loading chunk 12 failed"))).toBe(true);
    expect(isChunkLoadError(new Error("Regular bug"))).toBe(false);
  });

  it("caps stored errors at 20 and redacts secrets", () => {
    for (let i = 0; i < 25; i += 1) {
      recordClientError("test", `err-${i} Bearer secret.jwt.token sb_publishable_abc123`);
    }
    const entries = readClientErrors();
    expect(entries.length).toBe(20);
    expect(entries[0].message).toContain("err-5");
    expect(entries[19].message).toContain("err-24");
    expect(entries[19].message).not.toContain("secret.jwt.token");
    expect(entries[19].message).not.toContain("sb_publishable_abc123");

    const report = JSON.parse(buildDiagnosticReport({ view: "hub" })) as { view: string; errors: unknown[] };
    expect(report.view).toBe("hub");
    expect(report.errors.length).toBe(20);

    clearClientErrors();
    expect(readClientErrors().length).toBe(0);
  });
});

describe("Phase 1 — slim localStorage profile mirror", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it("keeps small mirror and drops oversized mirror when IndexedDB succeeded", () => {
    const small = defaultProfile("saeed");
    expect(writeProfileMirror("saeed", small, true)).toBe(true);
    expect(localStorage.getItem("mcgee_profile_saeed")).not.toBeNull();

    const large = defaultProfile("saeed");
    large.notes = { big: "آ".repeat(270_000) };
    expect(writeProfileMirror("saeed", large, true)).toBe(false);
    expect(localStorage.getItem("mcgee_profile_saeed")).toBeNull();
  });
});

describe("Phase 1 — sync.ts v77 edge cases & mergeProfiles", () => {
  beforeEach(() => {
    localStorage.clear();
    sync.cancelAutoRetry();
    syncMeta.state = "local";
    syncMeta.needsReauth = false;
    syncMeta.lastError = "";
    syncMeta.pushDirty = false;
    syncMeta.retryInSec = 0;
    syncMeta.isOffline = false;
    syncMeta.lastKnownRemoteUpdatedAt = "";
    state.isAuthenticated = true;
    state.profile = defaultProfile("saeed");
    (window as unknown as { SH_SUPABASE_CONFIG?: { url: string; anonKey: string } }).SH_SUPABASE_CONFIG = {
      url: "https://example.supabase.co",
      anonKey: "sb_publishable_test"
    };
    vi.restoreAllMocks();
  });

  it("sets needsReauth and stops retry loop on 401 upsert", async () => {
    localStorage.setItem(
      "elitemd_sb_session_v1",
      JSON.stringify({
        access_token: "tok-ok",
        refresh_token: "ref-ok",
        expires_at: Date.now() + 3600_000,
        user_id: "uid-1",
        email: "saeed@scrub.local"
      })
    );
    vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("Unauthorized", { status: 401 }));

    await sync.pushProfileNow(false);

    expect(syncMeta.needsReauth).toBe(true);
    expect(syncMeta.lastError).toBe("auth_401");
    expect(syncMeta.retryInSec).toBe(0);
    expect(syncMeta.pushDirty).toBe(true);
  });

  it("coalesces concurrent expired-token refreshes into one HTTP call", async () => {
    localStorage.setItem(
      "elitemd_sb_session_v1",
      JSON.stringify({
        access_token: "expired",
        refresh_token: "ref-1",
        expires_at: Date.now() - 10_000,
        user_id: "uid-1",
        email: "saeed@scrub.local"
      })
    );
    let refreshCalls = 0;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes("/auth/v1/token?grant_type=refresh_token")) {
        refreshCalls += 1;
        await new Promise((r) => setTimeout(r, 20));
        return new Response(
          JSON.stringify({
            access_token: "fresh-tok",
            refresh_token: "ref-2",
            expires_in: 3600,
            user: { id: "uid-1", email: "saeed@scrub.local" }
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("[]", { status: 200, headers: { "Content-Type": "application/json" } });
    });

    await Promise.all([sync.supabaseFetchProfile("saeed"), sync.supabaseFetchProfile("saeed")]);
    expect(refreshCalls).toBe(1);
  });

  it("disables keepalive when UTF-8 payload exceeds 48KB (multi-byte Persian text)", async () => {
    localStorage.setItem(
      "elitemd_sb_session_v1",
      JSON.stringify({
        access_token: "tok-ok",
        refresh_token: "ref-ok",
        expires_at: Date.now() + 3600_000,
        user_id: "uid-1",
        email: "saeed@scrub.local"
      })
    );
    const p = defaultProfile("saeed");
    // 26,000 Persian chars => ~26k JS length (<48k), but ~52k UTF-8 bytes (>48k)
    p.notes = { n1: "س".repeat(26_000) };

    let capturedKeepalive: boolean | undefined;
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_input, init) => {
      capturedKeepalive = init?.keepalive;
      return new Response(null, { status: 204 });
    });

    await sync.supabaseUpsertProfile(p, true);
    expect(capturedKeepalive).toBeFalsy();
  });

  it("rejects payloads over 2MB UTF-8 without starting auto-retry loop", async () => {
    localStorage.setItem(
      "elitemd_sb_session_v1",
      JSON.stringify({
        access_token: "tok-ok",
        refresh_token: "ref-ok",
        expires_at: Date.now() + 3600_000,
        user_id: "uid-1",
        email: "saeed@scrub.local"
      })
    );
    const huge = defaultProfile("saeed");
    huge.notes = { huge: "ا".repeat(1_050_000) }; // >2MB UTF-8
    state.profile = huge;
    const fetchSpy = vi.spyOn(globalThis, "fetch");

    await sync.pushProfileNow(false);

    expect(fetchSpy).not.toHaveBeenCalled();
    expect(syncMeta.lastError).toBe("payload_too_large");
    expect(syncMeta.retryInSec).toBe(0);
  });

  it("merges resetEpoch, quizProgress rounds, deletedQuestions, and dailyLog maxima", () => {
    const local = {
      ...defaultProfile("ali"),
      resetEpoch: 2,
      updatedAt: "2026-01-01T10:00:00.000Z",
      savedQuestions: {
        q1: { q_id: "q1", savedAt: 100, courseId: "cardiology", stem: "s", options: ["a", "b", "c", "d"], correct_index: 0 }
      },
      deletedQuestions: { q2: 500 },
      quizAnswers: {
        q1: { selectedIndex: 0, correct: false, correctEver: false, answeredAt: 100 }
      },
      quizProgress: {
        cardio: { lastIndex: 4, round: 1, seenIds: ["q1", "q2"], updatedAt: 100 }
      },
      dailyLog: {
        "2026-01-01": { puzzles: 20, minutes: 30, questions: 2, lessons: 1 }
      }
    };
    const oldRemote = {
      ...defaultProfile("ali"),
      resetEpoch: 1,
      completed: { stale: true }
    };
    const epochWin = sync.mergeProfiles(local, oldRemote);
    expect(epochWin.resetEpoch).toBe(2);
    expect(epochWin.completed.stale).toBeUndefined();

    const sameEpochRemote = {
      ...defaultProfile("ali"),
      resetEpoch: 2,
      updatedAt: "2026-01-01T12:00:00.000Z",
      savedQuestions: {
        q2: { q_id: "q2", savedAt: 200, courseId: "cardiology", stem: "old", options: ["a", "b", "c", "d"], correct_index: 1 }
      },
      quizAnswers: {
        q1: { selectedIndex: 2, correct: true, correctEver: true, answeredAt: 300 }
      },
      quizProgress: {
        cardio: { lastIndex: 9, round: 2, seenIds: ["q3"], updatedAt: 400 }
      },
      dailyLog: {
        "2026-01-01": { puzzles: 50, minutes: 15, questions: 5, lessons: 0 }
      }
    };
    const merged = sync.mergeProfiles(local, sameEpochRemote);
    expect(merged.savedQuestions.q2).toBeUndefined();
    expect(merged.quizAnswers.q1.selectedIndex).toBe(2);
    expect(merged.quizAnswers.q1.correctEver).toBe(true);
    expect(merged.quizProgress.cardio.round).toBe(2);
    expect(merged.quizProgress.cardio.seenIds).toEqual(["q3"]);
    expect(merged.dailyLog["2026-01-01"]).toEqual({ puzzles: 50, minutes: 30, questions: 5, lessons: 1 });
  });
});

describe("Phase 1 — updater defers cache deletion to SW activate", () => {
  it("does not wipe caches directly inside applyAppUpdate", async () => {
    const deleteSpy = vi.fn().mockResolvedValue(true);
    const keysSpy = vi.fn().mockResolvedValue(["mcgee-v76", "scrub-offline-pack-v1"]);
    const prevCaches = globalThis.caches;
    Object.defineProperty(globalThis, "caches", {
      configurable: true,
      value: { keys: keysSpy, delete: deleteSpy }
    });
    const prevLoc = window.location;
    const replaceSpy = vi.fn();
    Object.defineProperty(window, "location", {
      configurable: true,
      value: { ...prevLoc, href: "https://example.com/S.H-study/", replace: replaceSpy }
    });
    state.isAuthenticated = false;
    state.profile = null;
    try {
      await applyAppUpdate();
      expect(deleteSpy).not.toHaveBeenCalled();
      expect(replaceSpy).toHaveBeenCalledTimes(1);
    } finally {
      Object.defineProperty(globalThis, "caches", { configurable: true, value: prevCaches });
      Object.defineProperty(window, "location", { configurable: true, value: prevLoc });
    }
  });
});
