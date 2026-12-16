/* S.H Study — Bespoke Clinical Vector Characters, Duotone Icons & Station Pods */
(() => {
  "use strict";

  const ICONS = {
    search: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="11" cy="11" r="6.8" fill="currentColor" fill-opacity="0.12" stroke="currentColor" stroke-width="2"/><path d="m16.2 16.2 4.3 4.3" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="9.4" cy="9.4" r="1.4" fill="currentColor" fill-opacity="0.45"/></svg>`,

    hub: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3.5 10.5 12 3.5l8.5 7V19.5a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5v-9Z" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M9.5 21v-5.5a2.5 2.5 0 0 1 5 0V21" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><circle cx="12" cy="9.5" r="1.35" fill="currentColor"/></svg>`,

    roadmap: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6.5 6.5C11 6.5 11 12 16 12C11.5 12 11.5 17.5 7 17.5" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-dasharray="2.5 2.5"/><polygon points="6.5,3 9.5,4.8 9.5,8.2 6.5,10 3.5,8.2 3.5,4.8" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><polygon points="17.5,8.5 20.5,10.3 20.5,13.7 17.5,15.5 14.5,13.7 14.5,10.3" fill="currentColor" fill-opacity="0.35" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><polygon points="7,14 10,15.8 10,19.2 7,21 4,19.2 4,15.8" fill="currentColor" fill-opacity="0.12" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>`,

    saved: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 4.2A1.7 1.7 0 0 1 7.7 2.5h8.6A1.7 1.7 0 0 1 18 4.2v16.6l-6-3.7-6 3.7V4.2Z" fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M9.5 8h5M9.5 11.5h3.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`,

    settings: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="7.5" stroke="currentColor" stroke-width="1.6" stroke-dasharray="3.2 2.4"/><circle cx="12" cy="12" r="3.4" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="1.9"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>`,

    install: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="3.5" fill="currentColor" fill-opacity="0.12" stroke="currentColor" stroke-width="1.9"/><path d="M12 7.5v7m0 0-3-3m3 3 3-3M8.5 17.5h7" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>`,

    flame: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12.6 2.8c.4 3.4-2.2 5-2.2 7.5 0 1.4.9 2.4 2 2.4 1.6 0 2.5-1.5 2.1-3.8 2.4 1.8 3.9 4.4 3.9 7.1a6.4 6.4 0 1 1-12.8 0c0-3.3 2.1-6.5 7-13.2Z" fill="#f59e0b" fill-opacity="0.28" stroke="#f5b841" stroke-width="1.8" stroke-linejoin="round"/><path d="M12 18.8a2.7 2.7 0 0 0 2.6-2.7c0-1.4-1.2-2.6-2.6-3.7-1.4 1.1-2.6 2.3-2.6 3.7a2.7 2.7 0 0 0 2.6 2.7Z" fill="#fbbf24"/></svg>`,

    crystal: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><polygon points="12,2.4 20,7.2 20,16.8 12,21.6 4,16.8 4,7.2" fill="rgba(245,184,65,0.22)" stroke="#f5b841" stroke-width="1.8" stroke-linejoin="round"/><polygon points="12,6.2 16.6,9 16.6,15 12,17.8 7.4,15 7.4,9" fill="#f5b841" fill-opacity="0.45"/><circle cx="12" cy="12" r="2" fill="#fffbeb"/></svg>`,

    timer: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="13" r="7.5" fill="currentColor" fill-opacity="0.12" stroke="currentColor" stroke-width="1.9"/><path d="M9.5 3.2h5M12 3.2v2.3M12 13l3.2-2.8" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="13" r="1.2" fill="currentColor"/></svg>`,

    note: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4.5 19.5h4.2L19 9.2a2.1 2.1 0 0 0-3-3L5.7 16.5l-1.2 3Z" fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M13.6 8.6l3 3M13 19.5h6.5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>`,

    refs: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H19a1 1 0 0 1 1 1v14.5H6.5A2.5 2.5 0 0 0 4 21V5.5Z" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M4 18.5A2.5 2.5 0 0 1 6.5 16H20v4a1 1 0 0 1-1 1H6.5A2.5 2.5 0 0 1 4 18.5Z" stroke="currentColor" stroke-width="1.9"/><path d="M8.5 7.5h7M8.5 11h4.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>`,

    pearl: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><polygon points="12,2.5 14.8,8.5 21,9.4 16.5,13.8 17.6,20 12,17 6.4,20 7.5,13.8 3,9.4 9.2,8.5" fill="rgba(245,184,65,0.22)" stroke="var(--amber)" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="12" r="2.2" fill="var(--amber)"/></svg>`,

    stethoscope: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6.5 4v5.5a4.5 4.5 0 0 0 9 0V4" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M5 4h3M14 4h3M11 14v2.5a4.5 4.5 0 0 0 9 0v-2" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><circle cx="20" cy="12.5" r="2.1" fill="currentColor" fill-opacity="0.25" stroke="currentColor" stroke-width="1.8"/></svg>`,

    pulseDoc: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="3" fill="currentColor" fill-opacity="0.12" stroke="currentColor" stroke-width="1.8"/><path d="M7 13h2.2l1.3-3.2 2.1 6.1 1.6-3.9 1.1 1H17" stroke="var(--amber)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`,

    syncCloud: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M7 17.5h9.5a4 4 0 0 0 .8-7.9A5.5 5.5 0 0 0 6.5 8.5a4.2 4.2 0 0 0 .5 9Z" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9.5 12.5 12 10l2.5 2.5M12 10v5.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`,

    signOut: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M14 8l4 4-4 4M8.5 12H18" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>`,

    palette: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18c1.4 0 2.2-.8 2.2-1.8 0-.6-.3-1.1-.6-1.5-.3-.4-.5-.8-.5-1.3 0-1 .8-1.7 1.9-1.7h2a4 4 0 0 0 4-4C21 6.7 16.9 3 12 3Z" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.8"/><circle cx="8" cy="10.5" r="1.2" fill="currentColor"/><circle cx="11.5" cy="7.5" r="1.2" fill="currentColor"/><circle cx="15.8" cy="9" r="1.2" fill="currentColor"/></svg>`,

    archive: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="4.5" rx="1.5" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.8"/><path d="M5.5 9v9.5a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5V9" stroke="currentColor" stroke-width="1.8"/><path d="M10 13h4" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>`,

    trash: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4.5 7h15M9.5 4h5a1 1 0 0 1 1 1v2h-7V5a1 1 0 0 1 1-1Z" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M6.8 7l.9 12a1.5 1.5 0 0 0 1.5 1.5h5.6a1.5 1.5 0 0 0 1.5-1.5l.9-12" fill="currentColor" fill-opacity="0.12" stroke="currentColor" stroke-width="1.8"/></svg>`,

    sealBadge: `<svg viewBox="0 0 28 28" fill="none" aria-hidden="true"><polygon points="14,1.5 18.2,4.1 23,3.8 24.1,8.5 27,12.4 24.4,16.6 24.7,21.4 20,22.5 16.1,25.5 12,23 7.2,23.3 6.1,18.6 3.1,14.7 5.7,10.5 5.4,5.7 10.1,4.6" fill="var(--indigo)" stroke="#eef0ff" stroke-width="1.3"/><path d="M9.6 14.3 12.6 17.2 18.6 11" stroke="#fff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,

    beaconDiamond: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><polygon points="12,2 21,12 12,22 3,12" fill="var(--amber)" fill-opacity="0.25" stroke="var(--amber)" stroke-width="1.9" stroke-linejoin="round"/><polygon points="12,6.5 17.5,12 12,17.5 6.5,12" fill="var(--amber)"/></svg>`,

    emptySavedScene: `<svg viewBox="0 0 180 120" fill="none" aria-hidden="true"><rect x="26" y="18" width="128" height="84" rx="16" fill="var(--bg-elev)" stroke="var(--border)" stroke-width="1.8"/><path d="M44 42h52M44 58h92M44 74h68" stroke="var(--border)" stroke-width="4" stroke-linecap="round"/><rect x="42" y="53" width="60" height="10" rx="5" fill="var(--amber-soft)" stroke="var(--amber)" stroke-width="1.4"/><polygon points="134,14 148,14 148,46 141,40 134,46" fill="var(--indigo)" stroke="var(--text-bright)" stroke-width="1.5" stroke-linejoin="round"/><circle cx="141" cy="86" r="14" fill="var(--indigo-soft)" stroke="var(--indigo)" stroke-width="1.5"/><path d="M135 86h3l1.8-4 2.4 7.5 1.8-3.5h2" stroke="var(--amber)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`,

    hubRoadmapScene: `<svg viewBox="0 0 120 76" fill="none" aria-hidden="true"><path d="M18 58C38 58 40 20 62 20C82 20 84 54 102 54" stroke="var(--indigo)" stroke-width="3" stroke-linecap="round" stroke-dasharray="5 5"/><polygon points="22,45 31,50 31,61 22,66 13,61 13,50" fill="var(--indigo)" stroke="#c7ccff" stroke-width="1.5"/><polygon points="62,8 73,14 73,26 62,32 51,26 51,14" fill="var(--amber)" stroke="#fde68a" stroke-width="1.6"/><polygon points="99,42 108,47 108,57 99,62 90,57 90,47" fill="var(--card)" stroke="var(--border)" stroke-width="1.6"/><circle cx="62" cy="20" r="3" fill="#181308"/></svg>`,

    hubSavedScene: `<svg viewBox="0 0 120 76" fill="none" aria-hidden="true"><rect x="14" y="14" width="64" height="48" rx="10" fill="var(--bg-elev)" stroke="var(--border)" stroke-width="1.6"/><path d="M25 28h38M25 39h42M25 50h26" stroke="var(--border)" stroke-width="3" stroke-linecap="round"/><rect x="23" y="34" width="38" height="10" rx="4" fill="var(--amber-soft)" stroke="var(--amber)" stroke-width="1.4"/><polygon points="88,10 106,10 106,56 97,49 88,56" fill="var(--indigo-soft)" stroke="var(--indigo)" stroke-width="1.7" stroke-linejoin="round"/><path d="M93 25h8M93 32h6" stroke="var(--amber)" stroke-width="2" stroke-linecap="round"/></svg>`,

    loginHeroEmblem: `<svg viewBox="0 0 120 120" fill="none" aria-hidden="true"><circle cx="60" cy="60" r="54" stroke="url(#lhOrb)" stroke-width="1.5" stroke-dasharray="4 6"/><polygon points="60,8 105,34 105,86 60,112 15,86 15,34" fill="var(--bg-elev)" stroke="var(--indigo)" stroke-opacity="0.4" stroke-width="1.6"/><defs><linearGradient id="lhOrb" x1="0" y1="0" x2="120" y2="120" gradientUnits="userSpaceOnUse"><stop stop-color="#7c86ff"/><stop offset="1" stop-color="#f5b841"/></linearGradient></defs></svg>`
  };

  /**
   * Builds a bespoke segmented chamber ring around an octagonal clinical pod.
   * Each micro-lesson in the chapter gets its own distinct illuminated chamber pill
   * (or capped 12 telemetry chambers mapped cleanly to chapter unit completion),
   * replacing generic circular rings and checkmarks.
   */
  function buildStationChamberRingSvg(totalUnits, completedIndices, isCurr, fullDone) {
    const segCount = Math.max(1, Math.min(totalUnits || 1, 14));
    const cx = 44;
    const cy = 44;
    const r = 39;
    const startDegBase = 135; // Horseshoe sweep over top (7:30 -> 12:00 -> 4:30), keeping 6 o'clock dock open
    const sweepDeg = 270;
    const gapDeg = segCount > 8 ? 5 : 7;
    const segSpan = (sweepDeg - gapDeg * (segCount - 1)) / segCount;

    const polar = (deg, rad) => {
      const a = (deg * Math.PI) / 180;
      return [cx + rad * Math.cos(a), cy + rad * Math.sin(a)];
    };

    const arcs = [];
    for (let i = 0; i < segCount; i++) {
      // Determine whether this chamber represents completed state
      let filled = false;
      if (fullDone) {
        filled = true;
      } else if (totalUnits <= 14) {
        filled = Boolean(completedIndices[i]);
      } else {
        const doneTotal = completedIndices.filter(Boolean).length;
        filled = i < Math.round((doneTotal / totalUnits) * segCount);
      }

      const a1 = startDegBase + i * (segSpan + gapDeg);
      const a2 = a1 + segSpan;
      const [x1, y1] = polar(a1, r);
      const [x2, y2] = polar(a2, r);
      const largeArc = segSpan > 180 ? 1 : 0;

      const color = filled
        ? (fullDone ? "#34d399" : (isCurr ? "#f5b841" : "#7c86ff"))
        : "rgba(124, 134, 255, 0.16)";
      const width = filled ? 4.4 : 3.4;

      arcs.push(
        `<path d="M ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}" fill="none" stroke="${color}" stroke-width="${width}" stroke-linecap="round" />`
      );
    }

    return `<svg class="pod-chamber-svg" viewBox="0 0 88 88" aria-hidden="true">${arcs.join("")}</svg>`;
  }

  /**
   * Computes clinician mastery tier emblem for Hub Companion badge.
   */
  function getMasteryRank(doneCount, totalCount) {
    const pct = totalCount ? (doneCount / totalCount) * 100 : 0;
    if (pct >= 80) return { title: "استاد معاینه بالینی", tier: "Attending", color: "#34d399" };
    if (pct >= 45) return { title: "رزیدنت ارشد بالینی", tier: "Senior Resident", color: "#f5b841" };
    if (pct >= 15) return { title: "اینترن بخش تشخیص", tier: "Clinical Clerk", color: "#7c86ff" };
    return { title: "کارورز تازه‌نفس بالینی", tier: "Foundation", color: "#8f98b2" };
  }

  window.SH_ICONS = {
    get: (name) => ICONS[name] || "",
    buildStationChamberRingSvg,
    getMasteryRank
  };
})();
