import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { hashPassword, randomSaltHex } from "../src/core/crypto";
import { LOCAL_GUEST_CODE, LOCAL_GUEST_DISPLAY_NAME, isLocalGuest } from "../src/core/constants";
import { formatInline, renderRichExplanation } from "../src/core/markdown";
import { getNativePlatform, isNativeApp, openExternalUrl, saveOrShareTextFile } from "../src/core/native";
import {
  BACKUP_MAX_BYTES,
  defaultProfile,
  deleteLocalProfile,
  loadLocalProfile,
  sanitizeImportedProfile,
  saveLocalOnly
} from "../src/core/storage";
import { hooks, state, syncMeta } from "../src/core/store";
import { isRealStudyActive } from "../src/core/studyTimer";
import {
  OFFLINE_RETRY_DELAYS_SEC,
  cancelAutoRetry,
  getAutoRetryAttempt,
  hasGuestStudyData,
  isAutoRetryExhausted,
  isNetworkUnreachableError,
  isValidEmail,
  mergeGuestIntoAccount,
  mergeProfiles,
  pullAndMerge,
  startOfflineRetryCycle,
  supabaseAuthSignIn,
  supabaseAuthSignUp,
  supabaseAuthVerifyEmailOtp,
  usernameToAuthEmail
} from "../src/core/sync";
import { LoginView, evaluatePasswordRules, validateRegistrationPassword } from "../src/views/LoginView";
import { handleWorkerRequest } from "../worker/index";
import { modalState } from "../src/core/store";
import {
  UPDATE_MIRROR_PREFER_KEY,
  UPDATE_MIRROR_URL_KEY,
  buildMirrorCandidateUrls,
  computeOtaDelta,
  getOtaMirrors,
  isApkVersionLower,
  isMajorVersionBump,
  normalizeMirrorBaseUrl,
  parseGitHubReleaseToApkManifest,
  parseSemver
} from "../src/core/updater";

describe("Offline / National Intranet auth fallback & native bridge", () => {
  const origOnLine = navigator.onLine;
  const origFetch = globalThis.fetch;

  beforeEach(() => {
    localStorage.clear();
    window.SH_SUPABASE_CONFIG = { url: "https://example.supabase.co", anonKey: "sb_publishable_test" };
    state.isAuthenticated = false;
    state.userCode = "";
    state.profile = null;
    state.authMode = "login";
    state.authError = "";
    state.authDraftUser = "";
    state.view = "login";
    syncMeta.state = "local";
    syncMeta.lastError = "";
    syncMeta.pushDirty = false;
    syncMeta.needsReauth = false;
    hooks.render = vi.fn();
    hooks.updateChrome = vi.fn();
    Object.defineProperty(navigator, "onLine", { configurable: true, value: true });
    delete (window as { Capacitor?: unknown }).Capacitor;
  });

  afterEach(() => {
    vi.restoreAllMocks();
    globalThis.fetch = origFetch;
    Object.defineProperty(navigator, "onLine", { configurable: true, value: origOnLine });
    delete (window as { Capacitor?: unknown }).Capacitor;
  });

  it("isNetworkUnreachableError detects network and timeout failures accurately", () => {
    const abortErr = new Error("Aborted");
    abortErr.name = "AbortError";
    expect(isNetworkUnreachableError(abortErr)).toBe(true);
    expect(isNetworkUnreachableError(new TypeError("Failed to fetch"))).toBe(true);
    expect(isNetworkUnreachableError(new Error("NetworkError when attempting to fetch resource"))).toBe(true);
    expect(isNetworkUnreachableError(new Error("ERR_NAME_NOT_RESOLVED"))).toBe(true);
    expect(isNetworkUnreachableError(new Error("Invalid credentials"))).toBe(false);
    expect(isNetworkUnreachableError(null)).toBe(false);
  });

  it("supabaseAuthSignIn and supabaseAuthSignUp pass AbortSignal timeout to fetch", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ msg: "Invalid login credentials" }), {
        status: 400,
        headers: { "Content-Type": "application/json" }
      })
    );
    globalThis.fetch = fetchMock as typeof fetch;

    await supabaseAuthSignIn("saeed", "secret12");
    await supabaseAuthSignUp("saeed", "secret12");

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls[0][1]?.signal).toBeDefined();
    expect(fetchMock.mock.calls[1][1]?.signal).toBeDefined();
  });

  it("falls back to local PBKDF2 login when Supabase is unreachable (national intranet)", async () => {
    const p = defaultProfile("saeed_nin");
    const salt = randomSaltHex();
    p.pwSalt = salt;
    p.pwHash = await hashPassword("goodpass", salt);
    await saveLocalOnly(p);

    globalThis.fetch = vi.fn().mockRejectedValue(new TypeError("Failed to fetch")) as typeof fetch;

    render(<LoginView />);
    fireEvent.change(screen.getByLabelText("ایمیل یا نام کاربری"), { target: { value: "saeed_nin" } });
    fireEvent.change(screen.getByLabelText("رمز عبور"), { target: { value: "goodpass" } });
    fireEvent.click(screen.getByRole("button", { name: "ورود" }));

    await waitFor(() => expect(state.isAuthenticated).toBe(true));
    expect(state.userCode).toBe("saeed_nin");
    expect(state.view).toBe("hub");
    expect(syncMeta.state).toBe("local");
  });

  it("rejects wrong password during national-intranet offline login fallback", async () => {
    const p = defaultProfile("saeed_bad");
    const salt = randomSaltHex();
    p.pwSalt = salt;
    p.pwHash = await hashPassword("correctpass", salt);
    await saveLocalOnly(p);

    globalThis.fetch = vi.fn().mockRejectedValue(new TypeError("Failed to fetch")) as typeof fetch;

    render(<LoginView />);
    fireEvent.change(screen.getByLabelText("ایمیل یا نام کاربری"), { target: { value: "saeed_bad" } });
    fireEvent.change(screen.getByLabelText("رمز عبور"), { target: { value: "wrongpass" } });
    fireEvent.click(screen.getByRole("button", { name: "ورود" }));

    await waitFor(() => expect(state.authError).toContain("نادرست"));
    expect(state.isAuthenticated).toBe(false);
  });

  it("creates a local-only account when registering offline with valid email & strong password", async () => {
    globalThis.fetch = vi.fn().mockRejectedValue(new TypeError("Failed to fetch")) as typeof fetch;
    state.authMode = "register";

    render(<LoginView />);
    fireEvent.change(screen.getByLabelText("ایمیل"), { target: { value: "new_offline@gmail.com" } });
    fireEvent.change(screen.getByLabelText("رمز عبور"), { target: { value: "Pass1234" } });
    fireEvent.change(screen.getByLabelText("تکرار رمز عبور"), { target: { value: "Pass1234" } });
    fireEvent.click(screen.getByRole("button", { name: "ساخت حساب و ورود" }));

    await waitFor(() => expect(state.isAuthenticated).toBe(true));
    expect(state.userCode).toBe("new_offline@gmail.com");
    expect(state.profile?.pwHash).toMatch(/^pbkdf2\$100000\$/);
    expect(syncMeta.state).toBe("local");
    expect(syncMeta.pushDirty).toBe(true);
  });

  it("refuses overwriting an existing local account during offline registration", async () => {
    const p = defaultProfile("existing_local@gmail.com");
    const salt = randomSaltHex();
    p.pwSalt = salt;
    p.pwHash = await hashPassword("OrigPass12", salt);
    await saveLocalOnly(p);

    globalThis.fetch = vi.fn().mockRejectedValue(new TypeError("Failed to fetch")) as typeof fetch;
    state.authMode = "register";

    render(<LoginView />);
    fireEvent.change(screen.getByLabelText("ایمیل"), { target: { value: "existing_local@gmail.com" } });
    fireEvent.change(screen.getByLabelText("رمز عبور"), { target: { value: "NewPass12" } });
    fireEvent.change(screen.getByLabelText("تکرار رمز عبور"), { target: { value: "NewPass12" } });
    fireEvent.click(screen.getByRole("button", { name: "ساخت حساب و ورود" }));

    await waitFor(() => expect(state.authError).toContain("قبلاً"));
    expect(state.isAuthenticated).toBe(false);
  });

  it("detects web vs native Capacitor environment and downloads cleanly on web", async () => {
    expect(isNativeApp()).toBe(false);
    expect(getNativePlatform()).toBe("web");

    (window as { Capacitor?: unknown }).Capacitor = {
      isNativePlatform: () => true,
      getPlatform: () => "android"
    };
    expect(isNativeApp()).toBe(true);
    expect(getNativePlatform()).toBe("android");

    delete (window as { Capacitor?: unknown }).Capacitor;
    const origCreate = URL.createObjectURL;
    const origRevoke = URL.revokeObjectURL;
    URL.createObjectURL = vi.fn(() => "blob:test-url");
    URL.revokeObjectURL = vi.fn();
    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});

    const res = await saveOrShareTextFile("test.json", '{"ok":true}', "application/json");
    expect(res).toBe("downloaded");
    expect(clickSpy).toHaveBeenCalledTimes(1);

    URL.createObjectURL = origCreate;
    URL.revokeObjectURL = origRevoke;
  });

  it("skips Service Worker registration when running inside Capacitor native shell", async () => {
    vi.resetModules();
    (window as { Capacitor?: unknown }).Capacitor = {
      isNativePlatform: () => true,
      getPlatform: () => "android"
    };
    const registerMock = vi.fn().mockResolvedValue({});
    Object.defineProperty(navigator, "serviceWorker", {
      configurable: true,
      value: { register: registerMock }
    });
    globalThis.fetch = vi.fn().mockRejectedValue(new TypeError("Failed to fetch")) as typeof fetch;

    const { initAppUpdater } = await import("../src/core/updater");
    initAppUpdater();

    expect(registerMock).not.toHaveBeenCalled();
  });

  it("strips attributes strictly in formatInline including slash-separated XSS payloads", () => {
    const out = formatInline('<sup/onclick=alert(1)>2</sup> and <mark onclick="x()">hi</mark>');
    expect(out).not.toContain("onclick");
    expect(out).toContain("<sup>2</sup>");
    expect(out).toContain("<mark>hi</mark>");
  });

  it("mergeProfiles prevents bookmark resurrection and keeps newer savedChunks/seenIds", () => {
    const localP = defaultProfile("saeed");
    localP.updatedAt = "2027-01-01T10:00:00.000Z";
    localP.bookmarks = { q_1: true };
    localP.deletedBookmarks = {};
    localP.savedChunks = {
      c_1: {
        id: "c_1",
        text: "newer local",
        chapterId: "ch_001",
        chapterTitle: "Ch 1",
        microId: "m_1",
        microTitle: "M 1",
        slideIdx: 0,
        savedAt: 5000
      }
    };
    localP.quizProgress = {
      cardio: { lastIndex: 5, round: 1, seenIds: ["q_1", "q_2"], updatedAt: 9000 }
    };

    const remoteP = defaultProfile("saeed");
    remoteP.updatedAt = "2027-01-01T12:00:00.000Z";
    remoteP.bookmarks = { q_1: true };
    remoteP.deletedBookmarks = { q_1: Date.parse("2027-01-01T11:00:00.000Z") };
    // Simulate older device having bookmark before delete, while local updatedAt is older than delete
    const olderWithBm = defaultProfile("saeed");
    olderWithBm.updatedAt = "2027-01-01T09:00:00.000Z";
    olderWithBm.bookmarks = { q_1: true };
    olderWithBm.deletedBookmarks = {};
    const deleter = defaultProfile("saeed");
    deleter.updatedAt = "2027-01-01T10:30:00.000Z";
    deleter.deletedBookmarks = { q_1: Date.parse("2027-01-01T10:20:00.000Z") };
    deleter.updatedAt = "2027-01-01T12:00:00.000Z";
    const resBm = mergeProfiles(olderWithBm, deleter);
    expect(resBm.bookmarks.q_1).toBeUndefined();

    remoteP.savedChunks = {
      c_1: {
        id: "c_1",
        text: "older remote",
        chapterId: "ch_001",
        chapterTitle: "Ch 1",
        microId: "m_1",
        microTitle: "M 1",
        slideIdx: 0,
        savedAt: 2000
      }
    };
    remoteP.quizProgress = {
      cardio: { lastIndex: 2, round: 1, seenIds: ["q_3"], updatedAt: 4000 }
    };

    const merged = mergeProfiles(localP, remoteP);
    expect(merged.savedChunks.c_1.text).toBe("newer local");
    expect(merged.quizProgress.cardio.seenIds).toEqual(expect.arrayContaining(["q_1", "q_2", "q_3"]));
    expect(merged.quizProgress.cardio.lastIndex).toBe(5);
  });

  it("supports local guest entry and skips Supabase calls completely", async () => {
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as typeof fetch;

    render(<LoginView />);
    fireEvent.click(screen.getByRole("button", { name: "ورود محلی (بدون حساب)" }));

    await waitFor(() => expect(state.isAuthenticated).toBe(true));
    expect(isLocalGuest(state.userCode)).toBe(true);
    expect(state.userCode).toBe(LOCAL_GUEST_CODE);
    expect(state.profile?.displayName).toBe(LOCAL_GUEST_DISPLAY_NAME);
    expect(syncMeta.state).toBe("local");

    const pulled = await pullAndMerge(true, true);
    expect(pulled).toBe(false);
    // Only local course_index.json assets may be fetched — zero requests to Supabase
    expect(fetchMock.mock.calls.some((c) => String(c[0]).includes("supabase"))).toBe(false);

    await deleteLocalProfile(LOCAL_GUEST_CODE);
  });

  it("merges local guest study data into main account on login and cleans up guest bucket", async () => {
    const guest = defaultProfile(LOCAL_GUEST_CODE);
    guest.displayName = LOCAL_GUEST_DISPLAY_NAME;
    guest.completed = { lesson_local_1: 1000 };
    guest.notes = { lesson_local_1: "نکته محلی" };
    guest.totalMinutes = 25;
    guest.streak = { count: 2, lastDate: "2027-01-01" };
    expect(hasGuestStudyData(guest)).toBe(true);
    await saveLocalOnly(guest);

    const main = defaultProfile("saeed_main");
    main.displayName = "سعید";
    main.completed = { lesson_main_1: 500 };
    const salt = randomSaltHex();
    main.pwSalt = salt;
    main.pwHash = await hashPassword("mainpass12", salt);
    main.streak = { count: 5, lastDate: "2027-01-01" };
    await saveLocalOnly(main);

    const unitMerged = mergeGuestIntoAccount(main, guest);
    expect(unitMerged.code).toBe("saeed_main");
    expect(unitMerged.displayName).toBe("سعید");
    expect(unitMerged.pwHash).toBe(main.pwHash);
    expect(unitMerged.streak.count).toBe(5);
    expect(unitMerged.completed.lesson_local_1).toBe(1000);
    expect(unitMerged.completed.lesson_main_1).toBe(500);

    // Offline login into main account auto-merges pending local guest data and clears guest bucket
    Object.defineProperty(navigator, "onLine", { configurable: true, value: false });
    render(<LoginView />);
    await waitFor(() => expect(screen.getByText(/آماده ادغام/)).toBeTruthy());
    fireEvent.change(screen.getByLabelText("ایمیل یا نام کاربری"), { target: { value: "saeed_main" } });
    fireEvent.change(screen.getByLabelText("رمز عبور"), { target: { value: "mainpass12" } });
    fireEvent.click(screen.getByRole("button", { name: "ورود" }));

    await waitFor(() => expect(state.isAuthenticated).toBe(true));
    expect(state.userCode).toBe("saeed_main");
    expect(state.profile?.displayName).toBe("سعید");
    expect(state.profile?.completed.lesson_local_1).toBe(1000);
    expect(state.profile?.notes.lesson_local_1).toBe("نکته محلی");
    expect(syncMeta.pushDirty).toBe(true);

    const leftoverGuest = await loadLocalProfile(LOCAL_GUEST_CODE);
    expect(hasGuestStudyData(leftoverGuest)).toBe(false);
  });

  it("isRealStudyActive stays false on exam_desc group picker before picking a group", () => {
    state.isAuthenticated = true;
    state.profile = defaultProfile("saeed");
    state.view = "quiz";
    state.selectedQuizCourseId = "cardiology";
    state.quizMode = "exam_desc";
    state.quizExamGroup = null;
    expect(isRealStudyActive()).toBe(false);

    state.quizExamGroup = "residency";
    expect(isRealStudyActive()).toBe(true);
  });

  it("parses SemVer and pops update only on major bumps or lower minApkVersion", () => {
    expect(parseSemver("v1.2.3")).toEqual([1, 2, 3]);
    expect(parseSemver("2.0.0")).toEqual([2, 0, 0]);
    expect(parseSemver("bad")).toBeNull();

    expect(isMajorVersionBump("1.0.1", "1.0.0")).toBe(false);
    expect(isMajorVersionBump("1.9.9", "1.0.0")).toBe(false);
    expect(isMajorVersionBump("2.0.0", "1.0.0")).toBe(true);
    expect(isMajorVersionBump("2.0.0", "1.9.9")).toBe(true);

    expect(isApkVersionLower("1.0.0", "1.0.0")).toBe(false);
    expect(isApkVersionLower("1.1.0", "1.0.5")).toBe(false);
    expect(isApkVersionLower("1.0.0", "1.0.1")).toBe(true);
    expect(isApkVersionLower("1.0.9", "1.1.0")).toBe(true);
  });

  it("computeOtaDelta returns only changed files, puts indexes before code, and prunes stale code paths", () => {
    const h = (c: string) => c.repeat(64);
    const delta = computeOtaDelta(
      {
        files: {
          "index.html": [h("2"), 2000, "c"],
          "assets/unchanged-overlaid.js": [h("3"), 5000, "c"],
          "assets/base-same.js": [h("4"), 8000, "c"],
          "data/courses/cardio/course_index.json": [h("5"), 3000, "d"],
          "data/courses/cardio/chapters/ch_01.json": [h("6"), 10000, "d"],
          "data/courses/cardio/chapters/ch_02.json": [h("7"), 9000, "d"]
        }
      },
      {
        "index.html": [h("1"), 1900, "c"],
        "assets/unchanged-overlaid.js": [h("0"), 4900, "c"],
        "assets/base-same.js": [h("4"), 8000, "c"],
        "data/courses/cardio/course_index.json": [h("8"), 2900, "d"],
        "data/courses/cardio/chapters/ch_01.json": [h("6"), 10000, "d"]
      },
      {
        "assets/unchanged-overlaid.js": h("3"),
        "assets/dead-old.js": h("f")
      },
      {}
    );

    expect(delta.codeCount).toBe(1);
    expect(delta.contentCount).toBe(2);
    expect(delta.totalBytes).toBe(2000 + 3000 + 9000);
    expect(delta.keepCodePaths).toEqual(["assets/unchanged-overlaid.js"]);
    // Regular content first, index last among content, code very last
    expect(delta.files.map((f) => f.path)).toEqual([
      "data/courses/cardio/chapters/ch_02.json",
      "data/courses/cardio/course_index.json",
      "index.html"
    ]);
  });

  it("silently applies small native OTA deltas without popup, defers large ones, and pops only on v2", async () => {
    vi.resetModules();
    sessionStorage.clear();
    modalState.updateAvailableVersion = null;
    const h = (c: string) => c.repeat(64);
    const applyMock = vi.fn().mockResolvedValue({ ok: true, downloaded: 1, codeUpdated: true });
    (window as { Capacitor?: unknown }).Capacitor = {
      isNativePlatform: () => true,
      getPlatform: () => "android",
      Plugins: {
        ScrubOta: {
          getInfo: vi.fn().mockResolvedValue({
            versionName: "1.0.0",
            versionCode: 10000,
            baseApkVersion: "1.0.0",
            baseOtaHash: "basehash1111",
            baseCodeHash: "basecode1111",
            appliedOtaHash: "",
            appliedCodeHash: "",
            appliedWebVersion: "",
            badCodeHash: "",
            hasCodeOverlay: false,
            hasContentOverlay: false,
            pendingVerify: false,
            rolledBack: false,
            documentStartSupported: true
          }),
          notifyAppReady: vi.fn().mockResolvedValue({ ok: true }),
          getLocalHashes: vi.fn().mockResolvedValue({
            baseOtaHash: "basehash1111",
            baseCodeHash: "basecode1111",
            baseApkVersion: "1.0.0",
            baseFiles: { "index.html": [h("1"), 1900, "c"] },
            codeHashes: {},
            contentHashes: {}
          }),
          applyDelta: applyMock,
          reloadApp: vi.fn().mockResolvedValue({ ok: true }),
          clearOverlay: vi.fn().mockResolvedValue({ ok: true })
        }
      }
    };

    // 1) Small delta (<= 2 MB) on same major 1.0.0 -> silent apply, NO popup
    globalThis.fetch = vi.fn().mockImplementation(async (url: string) => {
      if (String(url).includes("version.json")) {
        return new Response(
          JSON.stringify({ version: "v86", apkVersion: "1.0.0", minApkVersion: "1.0.0", otaHash: "newhash22222", otaCodeHash: "newcode22222" }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          schema: 1,
          webVersion: "v86",
          apkVersion: "1.0.0",
          minApkVersion: "1.0.0",
          otaHash: "newhash22222",
          otaCodeHash: "newcode22222",
          files: { "index.html": [h("2"), 2000, "c"] }
        }),
        { status: 200 }
      );
    }) as typeof fetch;

    const mod1 = await import("../src/core/updater");
    await mod1.checkForAppUpdate(false);
    expect(applyMock).toHaveBeenCalledTimes(1);
    expect(modalState.updateAvailableVersion).toBeNull();
    expect(mod1.getOtaStatus().phase).toBe("ready_reload");

    // 2) Major bump 1.0.0 -> 2.0.0 -> MUST pop update and NOT call applyDelta
    vi.resetModules();
    applyMock.mockClear();
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ version: "v99", apkVersion: "2.0.0", minApkVersion: "2.0.0", otaHash: "majhash33333" }),
        { status: 200 }
      )
    ) as typeof fetch;
    const mod2 = await import("../src/core/updater");
    const store2 = await import("../src/core/store");
    await mod2.checkForAppUpdate(false);
    expect(applyMock).not.toHaveBeenCalled();
    expect(store2.modalState.updateAvailableVersion).toBe("v2.0.0");
    expect(mod2.getOtaStatus().phase).toBe("major_required");
    store2.modalState.updateAvailableVersion = null;

    // 3) Large delta (> 10 MB) on same major 1.0.0 -> deferred silently (no popup, no auto download)
    vi.resetModules();
    applyMock.mockClear();
    globalThis.fetch = vi.fn().mockImplementation(async (url: string) => {
      if (String(url).includes("version.json")) {
        return new Response(
          JSON.stringify({ version: "v87", apkVersion: "1.0.0", minApkVersion: "1.0.0", otaHash: "bighash44444", otaCodeHash: "basecode1111" }),
          { status: 200 }
        );
      }
      return new Response(
        JSON.stringify({
          schema: 1,
          webVersion: "v87",
          apkVersion: "1.0.0",
          minApkVersion: "1.0.0",
          otaHash: "bighash44444",
          otaCodeHash: "basecode1111",
          files: { "data/courses/surgery/chapters/ch_01.json": [h("9"), 11 * 1024 * 1024, "d"] }
        }),
        { status: 200 }
      );
    }) as typeof fetch;
    const mod3 = await import("../src/core/updater");
    const store3 = await import("../src/core/store");
    await mod3.checkForAppUpdate(false);
    expect(applyMock).not.toHaveBeenCalled();
    expect(store3.modalState.updateAvailableVersion).toBeNull();
    expect(mod3.getOtaStatus().phase).toBe("available");
    expect(mod3.getOtaStatus().pendingBytes).toBe(11 * 1024 * 1024);

    // 4) Same-major APK bump (1.0.0 -> 1.0.4) with matching otaHash: no popup, flags apk_available
    vi.resetModules();
    applyMock.mockClear();
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ version: "v89", apkVersion: "1.0.4", minApkVersion: "1.0.0", otaHash: "basehash1111", otaCodeHash: "basecode1111" }),
        { status: 200 }
      )
    ) as typeof fetch;
    const mod4 = await import("../src/core/updater");
    const store4 = await import("../src/core/store");
    await mod4.checkForAppUpdate(false);
    expect(applyMock).not.toHaveBeenCalled();
    expect(store4.modalState.updateAvailableVersion).toBeNull();
    expect(mod4.getOtaStatus().apkUpdateAvailable).toBe(true);
    expect(mod4.getOtaStatus().remoteApkVersion).toBe("1.0.4");
    expect(mod4.getOtaStatus().phase).toBe("apk_available");
  });

  it("parseGitHubReleaseToApkManifest extracts APK and .spatch SHA-256 digests", () => {
    const apkSha = "a".repeat(64);
    const patchSha = "b".repeat(64);
    const parsed = parseGitHubReleaseToApkManifest({
      tag_name: "v1.0.4",
      assets: [
        {
          name: "Scrub-v1.0.4.apk",
          size: 86000000,
          digest: `sha256:${apkSha}`,
          browser_download_url: "https://github.com/Saeed-Honar/S.H-study/releases/download/v1.0.4/Scrub-v1.0.4.apk"
        },
        {
          name: "Scrub-patch-1.0.3-to-1.0.4.spatch",
          size: 1200000,
          digest: `sha256:${patchSha}`,
          browser_download_url:
            "https://github.com/Saeed-Honar/S.H-study/releases/download/v1.0.4/Scrub-patch-1.0.3-to-1.0.4.spatch"
        }
      ]
    });
    expect(parsed?.version).toBe("1.0.4");
    expect(parsed?.apkSha256).toBe(apkSha);
    expect(parsed?.patches?.["1.0.3"]?.sha256).toBe(patchSha);
    expect(parseGitHubReleaseToApkManifest({ tag_name: "v1.0.4", assets: [] })).toBeNull();
  });

  it("retries offline sync at 1m, 2m, 5m, 15m then stops until next app launch", async () => {
    vi.useFakeTimers();
    try {
      expect(OFFLINE_RETRY_DELAYS_SEC).toEqual([60, 120, 300, 900]);
      localStorage.setItem(
        "elitemd_sb_session_v1",
        JSON.stringify({
          access_token: "test-access-token",
          refresh_token: "test-refresh-token",
          expires_at: Date.now() + 3600 * 1000,
          user_id: "uid-retry",
          email: "retry_user@scrub.local"
        })
      );
      state.isAuthenticated = true;
      state.userCode = "retry_user";
      state.profile = defaultProfile("retry_user");
      syncMeta.isOffline = true;
      syncMeta.state = "local";
      Object.defineProperty(navigator, "onLine", { configurable: true, value: false });

      const fetchMock = vi.fn().mockRejectedValue(new TypeError("Failed to fetch"));
      globalThis.fetch = fetchMock as typeof fetch;

      startOfflineRetryCycle();
      expect(isAutoRetryExhausted()).toBe(false);
      expect(getAutoRetryAttempt()).toBe(1);
      expect(syncMeta.retryInSec).toBe(0);
      expect(hooks.updateChrome).not.toHaveBeenCalled();

      // Step 1: 1 min -> silent probe fails, schedules step 2 (2 min)
      await vi.advanceTimersByTimeAsync(60 * 1000);
      expect(getAutoRetryAttempt()).toBe(2);
      expect(syncMeta.retryInSec).toBe(0);
      expect(hooks.updateChrome).not.toHaveBeenCalled();

      // Step 2: 2 min -> silent probe fails, schedules step 3 (5 min)
      await vi.advanceTimersByTimeAsync(120 * 1000);
      expect(getAutoRetryAttempt()).toBe(3);
      expect(syncMeta.retryInSec).toBe(0);

      // Step 3: 5 min -> silent probe fails, schedules step 4 (15 min)
      await vi.advanceTimersByTimeAsync(300 * 1000);
      expect(getAutoRetryAttempt()).toBe(4);
      expect(syncMeta.retryInSec).toBe(0);

      // Step 4: 15 min -> attempts exhausted, stop permanently without UI flicker
      await vi.advanceTimersByTimeAsync(900 * 1000);
      expect(isAutoRetryExhausted()).toBe(true);
      expect(syncMeta.retryInSec).toBe(0);
      expect(hooks.updateChrome).not.toHaveBeenCalled();

      const callsAfterExhaust = fetchMock.mock.calls.length;
      await vi.advanceTimersByTimeAsync(60 * 60 * 1000);
      expect(fetchMock.mock.calls.length).toBe(callsAfterExhaust);

      // Fresh app open resets the cycle
      startOfflineRetryCycle();
      expect(isAutoRetryExhausted()).toBe(false);
      expect(getAutoRetryAttempt()).toBe(1);
      expect(syncMeta.retryInSec).toBe(0);
      cancelAutoRetry(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("normalizes and prioritizes Iranian backup mirror URLs safely", () => {
    expect(normalizeMirrorBaseUrl("https://scrub.arvanstorage.ir/app")).toBe(
      "https://scrub.arvanstorage.ir/app/"
    );
    expect(normalizeMirrorBaseUrl("scrub.iran.liara.space")).toBe(
      "https://scrub.iran.liara.space/"
    );
    expect(normalizeMirrorBaseUrl("http://insecure.ir/scrub")).toBe("");
    expect(normalizeMirrorBaseUrl("https://localhost/scrub")).toBe("");
    expect(normalizeMirrorBaseUrl("https://127.0.0.1/scrub")).toBe("");
    expect(normalizeMirrorBaseUrl("not a url")).toBe("");

    localStorage.setItem(UPDATE_MIRROR_URL_KEY, "https://scrub.arvanstorage.ir/app/");
    localStorage.setItem(UPDATE_MIRROR_PREFER_KEY, "0");
    const defaultOrder = getOtaMirrors();
    expect(defaultOrder[0]).toBe("https://saeed-honar.github.io/S.H-study/");
    expect(defaultOrder[defaultOrder.length - 1]).toBe("https://scrub.arvanstorage.ir/app/");

    const ghFirst = buildMirrorCandidateUrls(
      "https://github.com/Saeed-Honar/S.H-study/releases/download/v2.0.2/Scrub-v2.0.2.apk",
      "Scrub-v2.0.2.apk",
      false
    );
    expect(ghFirst.primary).toContain("github.com");
    expect(ghFirst.fallbacks).toContain("https://scrub.arvanstorage.ir/app/Scrub-v2.0.2.apk");

    localStorage.setItem(UPDATE_MIRROR_PREFER_KEY, "1");
    expect(getOtaMirrors()[0]).toBe("https://scrub.arvanstorage.ir/app/");
    const iranFirst = buildMirrorCandidateUrls(
      "https://github.com/Saeed-Honar/S.H-study/releases/download/v2.0.2/Scrub-v2.0.2.apk",
      "Scrub-v2.0.2.apk",
      true
    );
    expect(iranFirst.primary).toBe("https://scrub.arvanstorage.ir/app/Scrub-v2.0.2.apk");
    expect(iranFirst.fallbacks[0]).toContain("github.com");
  });

  it("hides offline banner in native APK while keeping retry & sync status logic", async () => {
    const appSrc = (await import("node:fs")).readFileSync(
      (await import("node:path")).resolve(process.cwd(), "src/App.tsx"),
      "utf8"
    );
    const hubSrc = (await import("node:fs")).readFileSync(
      (await import("node:path")).resolve(process.cwd(), "src/views/HubView.tsx"),
      "utf8"
    );
    expect(appSrc).toContain("!isNativeApp() && (syncMeta.isOffline || syncMeta.state === \"error\")");
    expect(appSrc).toContain("startOfflineRetryCycle()");
    expect(hubSrc).toContain("!isNativeApp() && (syncMeta.isOffline || syncMeta.state === \"error\")");
  });

  it("escapes data-chunk-id attributes to block stored XSS from tampered q_id", () => {
    const html = renderRichExplanation("", {
      q_id: 'bad" onmouseover="alert(1)',
      correct_index: 0,
      explanation_core: "پاسخ علمی معتبر است.",
      option_notes: ["", "ب غلط", "ج غلط", "د غلط"]
    });
    expect(html).not.toContain('" onmouseover="alert(1)');
    expect(html).toContain("&quot; onmouseover=&quot;alert(1)");
  });

  it("sanitizes imported backup profiles against prototype pollution, unknown fields, and auth overwrite", () => {
    expect(BACKUP_MAX_BYTES).toBe(2 * 1024 * 1024);
    const malicious = JSON.parse(
      '{"code":"attacker","pwHash":"forged","pwSalt":"forged","isAdmin":true,"plan":"pro","displayName":"' +
        "A".repeat(200) +
        '","notes":{"__proto__":{"polluted":true},"ok":"note"},"puzzles":-50}'
    );
    const res = sanitizeImportedProfile(malicious, {
      code: "victim",
      pwHash: "real_hash",
      pwSalt: "real_salt"
    });
    expect(res).not.toBeNull();
    expect(res!.code).toBe("victim");
    expect(res!.pwHash).toBe("real_hash");
    expect(res!.pwSalt).toBe("real_salt");
    expect(res!.displayName.length).toBe(80);
    expect(res!.puzzles).toBe(0);
    expect((res as unknown as Record<string, unknown>).isAdmin).toBeUndefined();
    expect((res as unknown as Record<string, unknown>).plan).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(res!.notes, "__proto__")).toBe(false);
    expect(res!.notes.ok).toBe("note");
    expect(sanitizeImportedProfile(["not-an-object"], { code: "v", pwHash: "", pwSalt: "" })).toBeNull();
  });

  it("enforces email registration, strict password rules (upper+lower+digit >=8), OTP confirm & strict CSP", async () => {
    expect(isValidEmail("student@gmail.com")).toBe(true);
    expect(isValidEmail("bad@scrub.local")).toBe(false);
    expect(isValidEmail("just_username")).toBe(false);
    expect(usernameToAuthEmail("Student@Gmail.com")).toBe("student@gmail.com");
    expect(usernameToAuthEmail("legacy_user")).toBe("legacy_user@scrub.local");

    expect(validateRegistrationPassword("123456", "ali@gmail.com")).not.toBeNull();
    expect(validateRegistrationPassword("alllower1", "ali@gmail.com")).not.toBeNull();
    expect(validateRegistrationPassword("ALLUPPER1", "ali@gmail.com")).not.toBeNull();
    expect(validateRegistrationPassword("NoDigitsHere", "ali@gmail.com")).not.toBeNull();
    expect(validateRegistrationPassword("Short1A", "ali@gmail.com")).not.toBeNull();
    expect(validateRegistrationPassword("Doctor12", "doctor12@gmail.com")).not.toBeNull();
    expect(validateRegistrationPassword("MedScrub2027", "doctor@gmail.com")).toBeNull();
    expect(evaluatePasswordRules("MedScrub2027")).toEqual({
      minLen: true,
      hasLower: true,
      hasUpper: true,
      hasDigit: true
    });

    // Email confirmation signup + OTP verification flow
    globalThis.fetch = vi.fn().mockImplementation(async (url: string) => {
      if (String(url).includes("/auth/v1/signup")) {
        return new Response(
          JSON.stringify({ id: "u-new-1", email: "doc@gmail.com", confirmation_sent_at: "2027-01-02T13:00:00Z" }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      if (String(url).includes("/auth/v1/verify")) {
        return new Response(
          JSON.stringify({
            access_token: "verified-jwt",
            refresh_token: "verified-refresh",
            expires_in: 3600,
            user: { id: "u-new-1", email: "doc@gmail.com" }
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        );
      }
      return new Response("{}", { status: 404 });
    }) as typeof fetch;

    const signUpRes = await supabaseAuthSignUp("doc@gmail.com", "MedScrub2027");
    expect(signUpRes.ok).toBe(true);
    expect(signUpRes.needsEmailConfirmation).toBe(true);

    const otpRes = await supabaseAuthVerifyEmailOtp("doc@gmail.com", "654321");
    expect(otpRes.ok).toBe(true);
    expect(otpRes.session?.user_id).toBe("u-new-1");

    // openExternalUrl blocks non-HTTPS schemes
    const openSpy = vi.spyOn(window, "open").mockReturnValue({} as Window);
    openExternalUrl("javascript:alert(1)");
    openExternalUrl("intent://evil");
    openExternalUrl("http://insecure.example.com");
    expect(openSpy).not.toHaveBeenCalled();
    openExternalUrl("https://github.com/Saeed-Honar/S.H-study");
    expect(openSpy).toHaveBeenCalledTimes(1);

    // Mirror URL parser also blocks userinfo, custom ports, and dotless hosts
    expect(normalizeMirrorBaseUrl("https://user:pass@mirror.ir/scrub")).toBe("");
    expect(normalizeMirrorBaseUrl("https://mirror.ir:8443/scrub")).toBe("");
    expect(normalizeMirrorBaseUrl("https://intranet/scrub")).toBe("");

    const fs = await import("node:fs");
    const path = await import("node:path");
    const indexHtml = fs.readFileSync(path.resolve(process.cwd(), "index.html"), "utf8");
    const headers = fs.readFileSync(path.resolve(process.cwd(), "_headers"), "utf8");
    expect(indexHtml).toContain("script-src 'self'");
    expect(indexHtml).toContain('src="boot-theme.js"');
    expect(indexHtml).not.toMatch(/<script>\s*try/);
    expect(headers).toContain("script-src 'self'");
    expect(headers).toContain("Strict-Transport-Security");
  });

  it("Cloudflare Worker gate blocks unauthenticated scraping, fails closed without secret, and honors signed cookies", async () => {
    const mockAssets = {
      fetch: vi.fn(async () => new Response('{"secret":"course"}', { status: 200 }))
    };
    const secret = "a1b2c3d4e5f6g7h8i9j0k1l2m3n4o5p6q7r8s9t0";
    const baseEnv = {
      ASSETS: mockAssets,
      SUPABASE_URL: "https://example.supabase.co",
      SUPABASE_ANON_KEY: "sb_publishable_test",
      GATE_SECRET: secret,
      GATE_ENFORCE: "true",
      REQUIRE_SUBSCRIPTION: "false",
      ALLOW_OFFLINE_BUNDLES: "true"
    };

    // 1) Unauthenticated request to course JSON -> 401 (even with uppercase or percent-encoded path!)
    const rUnauth = await handleWorkerRequest(
      new Request("https://scrub.example.com/data/courses/cardiology/questions.json"),
      baseEnv
    );
    expect(rUnauth.status).toBe(401);

    const rEncodedBypass = await handleWorkerRequest(
      new Request("https://scrub.example.com/%64ata/courses/cardiology/questions.json"),
      baseEnv
    );
    expect(rEncodedBypass.status).toBe(401);

    const rTraversalBypass = await handleWorkerRequest(
      new Request("https://scrub.example.com/assets/../DATA/courses/cardiology/questions.json"),
      baseEnv
    );
    expect(rTraversalBypass.status).toBe(401);

    // 2) Fail-closed when GATE_SECRET is missing (SEC-5)
    const rNoSecret = await handleWorkerRequest(
      new Request("https://scrub.example.com/data/courses/cardiology/questions.json"),
      { ...baseEnv, GATE_SECRET: "" }
    );
    expect(rNoSecret.status).toBe(503);

    // 3) Cross-origin POST to /api/gate-session rejected (403)
    const rCrossOrigin = await handleWorkerRequest(
      new Request("https://scrub.example.com/api/gate-session", {
        method: "POST",
        headers: { Origin: "https://evil.example.com", Authorization: "Bearer tok" }
      }),
      baseEnv
    );
    expect(rCrossOrigin.status).toBe(403);

    // 4) Valid Supabase Bearer token exchanges for HttpOnly Secure SameSite=Lax cookie
    globalThis.fetch = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ id: "uid-123", email_confirmed_at: "2027-01-02T00:00:00Z" }), {
        status: 200,
        headers: { "Content-Type": "application/json" }
      })
    ) as typeof fetch;

    const rSession = await handleWorkerRequest(
      new Request("https://scrub.example.com/api/gate-session", {
        method: "POST",
        headers: { Origin: "https://scrub.example.com", Authorization: "Bearer valid.jwt.token" }
      }),
      baseEnv
    );
    expect(rSession.status).toBe(200);
    const setCookie = rSession.headers.get("Set-Cookie") || "";
    expect(setCookie).toContain("scrub_gate=");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("Secure");
    expect(setCookie).toContain("SameSite=Lax");
    const cookiePair = setCookie.split(";")[0];

    // 5) Valid cookie unlocks protected route with private Cache-Control & security headers
    const rAuthed = await handleWorkerRequest(
      new Request("https://scrub.example.com/data/courses/cardiology/questions.json", {
        headers: { Cookie: cookiePair }
      }),
      baseEnv
    );
    expect(rAuthed.status).toBe(200);
    expect(rAuthed.headers.get("Cache-Control")).toBe("private, no-store");
    expect(rAuthed.headers.get("X-Frame-Options")).toBe("DENY");

    // 6) Tampered cookie rejected with 401
    const rTampered = await handleWorkerRequest(
      new Request("https://scrub.example.com/data/courses/cardiology/questions.json", {
        headers: { Cookie: `${cookiePair}tampered` }
      }),
      baseEnv
    );
    expect(rTampered.status).toBe(401);

    // 7) Offline bundle scraping kill-switch works when ALLOW_OFFLINE_BUNDLES="false"
    const rBundleBlocked = await handleWorkerRequest(
      new Request("https://scrub.example.com/offline-bundles/core-data.scrubpack.gz", {
        headers: { Cookie: cookiePair }
      }),
      { ...baseEnv, ALLOW_OFFLINE_BUNDLES: "false" }
    );
    expect(rBundleBlocked.status).toBe(403);
  });
});
