/* Elite MD — Bespoke Clinical Characters, Amorphous Roadmap Nodes & Graduated Water Cylinders */
(() => {
  "use strict";

  const ICONS = {
    search: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="11" cy="11" r="6.8" fill="currentColor" fill-opacity="0.12" stroke="currentColor" stroke-width="2"/><path d="m16.2 16.2 4.3 4.3" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/><circle cx="9.4" cy="9.4" r="1.4" fill="currentColor" fill-opacity="0.45"/></svg>`,

    hub: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3.5 10.5 12 3.5l8.5 7V19.5a1.5 1.5 0 0 1-1.5 1.5H5a1.5 1.5 0 0 1-1.5-1.5v-9Z" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M9.5 21v-5.5a2.5 2.5 0 0 1 5 0V21" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><circle cx="12" cy="9.5" r="1.35" fill="currentColor"/></svg>`,

    roadmap: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M7 5.5C13 5.5 11 12 17 12C11 12 13 18.5 7 18.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M4.2 5.2c1-1.6 3.9-1.5 4.9.1s-.1 3.7-2 4.1c-1.9.4-3.9-2.6-2.9-4.2Z" fill="currentColor" fill-opacity="0.28" stroke="currentColor" stroke-width="1.6"/><path d="M14.5 11.4c1.2-1.7 4-1.3 4.8.4.8 1.7-.4 3.6-2.3 3.7-1.9.1-3.7-2.4-2.5-4.1Z" fill="currentColor" fill-opacity="0.45" stroke="currentColor" stroke-width="1.6"/><path d="M4.5 17.8c1-1.5 3.6-1.4 4.5.2.9 1.6-.3 3.4-2.1 3.5-1.8.1-3.4-2.2-2.4-3.7Z" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="1.6"/></svg>`,

    saved: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6 4.2A1.7 1.7 0 0 1 7.7 2.5h8.6A1.7 1.7 0 0 1 18 4.2v16.6l-6-3.7-6 3.7V4.2Z" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M9.5 8h5M9.5 11.5h3.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`,

    settings: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="7.5" stroke="currentColor" stroke-width="1.6" stroke-dasharray="3.2 2.4"/><circle cx="12" cy="12" r="3.4" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="1.9"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M18.7 5.3l-1.6 1.6M6.9 17.1l-1.6 1.6" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>`,

    install: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="3.5" fill="currentColor" fill-opacity="0.12" stroke="currentColor" stroke-width="1.9"/><path d="M12 7.5v7m0 0-3-3m3 3 3-3M8.5 17.5h7" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>`,

    flame: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12.6 2.8c.4 3.4-2.2 5-2.2 7.5 0 1.4.9 2.4 2 2.4 1.6 0 2.5-1.5 2.1-3.8 2.4 1.8 3.9 4.4 3.9 7.1a6.4 6.4 0 1 1-12.8 0c0-3.3 2.1-6.5 7-13.2Z" fill="#f59e0b" fill-opacity="0.28" stroke="#f5b841" stroke-width="1.8" stroke-linejoin="round"/><path d="M12 18.8a2.7 2.7 0 0 0 2.6-2.7c0-1.4-1.2-2.6-2.6-3.7-1.4 1.1-2.6 2.3-2.6 3.7a2.7 2.7 0 0 0 2.6 2.7Z" fill="#fbbf24"/></svg>`,

    crystal: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><polygon points="12,2.4 20,7.2 20,16.8 12,21.6 4,16.8 4,7.2" fill="rgba(245,184,65,0.22)" stroke="#f5b841" stroke-width="1.8" stroke-linejoin="round"/><polygon points="12,6.2 16.6,9 16.6,15 12,17.8 7.4,15 7.4,9" fill="#f5b841" fill-opacity="0.45"/><circle cx="12" cy="12" r="2" fill="#fffbeb"/></svg>`,

    timer: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="13" r="7.5" fill="currentColor" fill-opacity="0.12" stroke="currentColor" stroke-width="1.9"/><path d="M9.5 3.2h5M12 3.2v2.3M12 13l3.2-2.8" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/><circle cx="12" cy="13" r="1.2" fill="currentColor"/></svg>`,

    note: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4.5 19.5h4.2L19 9.2a2.1 2.1 0 0 0-3-3L5.7 16.5l-1.2 3Z" fill="currentColor" fill-opacity="0.16" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M13.6 8.6l3 3M13 19.5h6.5" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>`,

    refs: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H19a1 1 0 0 1 1 1v14.5H6.5A2.5 2.5 0 0 0 4 21V5.5Z" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round"/><path d="M4 18.5A2.5 2.5 0 0 1 6.5 16H20v4a1 1 0 0 1-1 1H6.5A2.5 2.5 0 0 1 4 18.5Z" stroke="currentColor" stroke-width="1.9"/><path d="M8.5 7.5h7M8.5 11h4.5" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>`,

    stethoscope: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6.5 4v5.5a4.5 4.5 0 0 0 9 0V4" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M5 4h3M14 4h3M11 14v2.5a4.5 4.5 0 0 0 9 0v-2" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><circle cx="20" cy="12.5" r="2.1" fill="currentColor" fill-opacity="0.25" stroke="currentColor" stroke-width="1.8"/></svg>`,

    pulseDoc: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="4" y="3" width="16" height="18" rx="3" fill="currentColor" fill-opacity="0.12" stroke="currentColor" stroke-width="1.8"/><path d="M7 13h2.2l1.3-3.2 2.1 6.1 1.6-3.9 1.1 1H17" stroke="var(--amber)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`,

    syncCloud: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M7 17.5h9.5a4 4 0 0 0 .8-7.9A5.5 5.5 0 0 0 6.5 8.5a4.2 4.2 0 0 0 .5 9Z" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M9.5 12.5 12 10l2.5 2.5M12 10v5.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`,

    signOut: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/><path d="M14 8l4 4-4 4M8.5 12H18" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>`,

    palette: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3a9 9 0 1 0 0 18c1.4 0 2.2-.8 2.2-1.8 0-.6-.3-1.1-.6-1.5-.3-.4-.5-.8-.5-1.3 0-1 .8-1.7 1.9-1.7h2a4 4 0 0 0 4-4C21 6.7 16.9 3 12 3Z" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.8"/><circle cx="8" cy="10.5" r="1.2" fill="currentColor"/><circle cx="11.5" cy="7.5" r="1.2" fill="currentColor"/><circle cx="15.8" cy="9" r="1.2" fill="currentColor"/></svg>`,

    archive: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="4.5" rx="1.5" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.8"/><path d="M5.5 9v9.5a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5V9" stroke="currentColor" stroke-width="1.8"/><path d="M10 13h4" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/></svg>`,

    trash: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4.5 7h15M9.5 4h5a1 1 0 0 1 1 1v2h-7V5a1 1 0 0 1 1-1Z" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M6.8 7l.9 12a1.5 1.5 0 0 0 1.5 1.5h5.6a1.5 1.5 0 0 0 1.5-1.5l.9-12" fill="currentColor" fill-opacity="0.12" stroke="currentColor" stroke-width="1.8"/></svg>`,

    compass: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="currentColor" fill-opacity="0.12" stroke="currentColor" stroke-width="1.8"/><polygon points="15.5,8.5 13.5,13.5 8.5,15.5 10.5,10.5" fill="var(--amber)" stroke="currentColor" stroke-width="1.4" stroke-linejoin="round"/></svg>`,

    emptySavedScene: `<svg viewBox="0 0 180 120" fill="none" aria-hidden="true"><rect x="26" y="18" width="128" height="84" rx="16" fill="var(--bg-elev)" stroke="var(--border)" stroke-width="1.8"/><path d="M44 42h52M44 58h92M44 74h68" stroke="var(--border)" stroke-width="4" stroke-linecap="round"/><rect x="42" y="53" width="60" height="10" rx="5" fill="var(--amber-soft)" stroke="var(--amber)" stroke-width="1.4"/><polygon points="134,14 148,14 148,46 141,40 134,46" fill="var(--indigo)" stroke="var(--text-bright)" stroke-width="1.5" stroke-linejoin="round"/><circle cx="141" cy="86" r="14" fill="var(--indigo-soft)" stroke="var(--indigo)" stroke-width="1.5"/><path d="M135 86h3l1.8-4 2.4 7.5 1.8-3.5h2" stroke="var(--amber)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`,

    loginHeroEmblem: `<svg viewBox="0 0 120 120" fill="none" aria-hidden="true"><circle cx="60" cy="60" r="54" stroke="url(#lhOrb)" stroke-width="1.5" stroke-dasharray="4 6"/><polygon points="60,8 105,34 105,86 60,112 15,86 15,34" fill="var(--bg-elev)" stroke="var(--turquoise)" stroke-opacity="0.45" stroke-width="1.6"/><defs><linearGradient id="lhOrb" x1="0" y1="0" x2="120" y2="120" gradientUnits="userSpaceOnUse"><stop stop-color="#2dd4bf"/><stop offset="1" stop-color="#f5b841"/></linearGradient></defs></svg>`,

    highlightsVault: `<svg viewBox="0 0 64 64" fill="none" aria-hidden="true"><defs><linearGradient id="hvBg" x1="6" y1="6" x2="58" y2="58" gradientUnits="userSpaceOnUse"><stop stop-color="#134e4a"/><stop offset="1" stop-color="#0f2544"/></linearGradient><linearGradient id="hvGold" x1="16" y1="10" x2="48" y2="54" gradientUnits="userSpaceOnUse"><stop stop-color="#fde68a"/><stop offset="0.5" stop-color="#f5b841"/><stop offset="1" stop-color="#d97706"/></linearGradient></defs><path d="M32,4 C48,4 58,13 59,29 C60,46 50,59 32,60 C15,61 4,49 5,32 C6,15 16,4 32,4 Z" fill="url(#hvBg)" stroke="url(#hvGold)" stroke-width="2"/><path d="M21 15h22a2.5 2.5 0 0 1 2.5 2.5v30L32 40l-13.5 7.5v-30A2.5 2.5 0 0 1 21 15Z" fill="rgba(45,212,191,0.22)" stroke="#2dd4bf" stroke-width="2" stroke-linejoin="round"/><path d="M26 24h12M26 30h8" stroke="#fde68a" stroke-width="2.2" stroke-linecap="round"/><polygon points="44,12 46,16.5 50.5,18.5 46,20.5 44,25 42,20.5 37.5,18.5 42,16.5" fill="#fbbf24"/></svg>`
  };

  /* 6 distinct fluid amorphous organic shapes (never circle, never divided!) */
  const AMORPHOUS_PATHS = [
    "M50,6 C71,4 92,16 94,39 C96,62 84,88 61,93 C38,98 11,86 7,61 C3,36 24,8 50,6 Z",
    "M46,7 C70,5 88,20 93,43 C98,66 79,91 54,94 C29,97 10,80 7,54 C4,28 22,9 46,7 Z",
    "M54,6 C78,10 95,28 93,52 C91,76 74,95 49,94 C24,93 6,74 7,49 C8,24 30,2 54,6 Z",
    "M49,5 C75,6 91,25 94,48 C97,71 78,94 52,94 C26,94 8,77 6,51 C4,25 23,4 49,5 Z",
    "M52,7 C73,4 94,21 94,45 C94,69 78,93 53,94 C28,95 9,79 7,53 C5,27 31,10 52,7 Z",
    "M47,6 C72,3 93,22 93,46 C93,70 74,94 50,94 C26,94 6,75 6,49 C6,23 22,9 47,6 Z"
  ];

  const PART_ACCENTS = {
    part_01: "#2dd4bf",
    part_02: "#f5b841",
    part_03: "#38bdf8",
    part_04: "#fb7185",
    part_05: "#a78bfa",
    part_06: "#22d3ee",
    part_07: "#0ea5e9",
    part_08: "#f43f5e",
    part_09: "#fb923c",
    part_10: "#34d399",
    part_11: "#fbbf24",
    part_12: "#c084fc",
    part_13: "#818cf8",
    part_14: "#ef4444",
    part_15: "#14b8a6"
  };

  /**
   * Renders an undivided flowing Amorphous SVG frame wrapping the chapter's system artwork.
   */
  function buildAmorphousNodeHtml(seedIdx, imgSrc, accentColor, stateCls, uid) {
    const d = AMORPHOUS_PATHS[seedIdx % AMORPHOUS_PATHS.length];
    const clipId = `amoClip_${uid}`;
    const strokeCol = stateCls === "done"
      ? "#34d399"
      : (stateCls === "current" ? "#f5b841" : (stateCls === "started" ? accentColor : "var(--border)"));
    const fillCol = stateCls === "current"
      ? "rgba(245, 184, 65, 0.16)"
      : (stateCls === "done" ? "rgba(52, 211, 153, 0.14)" : "var(--bg-elev)");
    const sw = stateCls === "current" || stateCls === "done" ? "3" : "2.2";

    return `
      <svg class="amorphous-svg" viewBox="0 0 100 100" aria-hidden="true">
        <defs>
          <clipPath id="${clipId}">
            <path d="${d}" />
          </clipPath>
        </defs>
        <path d="${d}" fill="${fillCol}" stroke="${strokeCol}" stroke-width="${sw}" />
        <image href="${imgSrc}" x="14" y="14" width="72" height="72" preserveAspectRatio="xMidYMid slice" clip-path="url(#${clipId})" opacity="${stateCls === "untouched" ? "0.74" : "0.98"}" />
        <path d="${d}" fill="none" stroke="${strokeCol}" stroke-width="${sw}" />
      </svg>
    `;
  }

  /**
   * Renders a Graduated Laboratory/Clinical Water-Filled Cylinder Gauge.
   * Water rises smoothly inside the cylinder with tick graduations matching totalUnits.
   */
  function buildWaterCylinderHtml(totalUnits, doneUnits, isCurr, fullDone, accentColor, uid) {
    const safeTotal = Math.max(1, totalUnits || 1);
    const ratio = Math.max(0, Math.min(1, (doneUnits || 0) / safeTotal));
    const tubeTop = 8;
    const tubeHeight = 62;
    const tubeBottom = tubeTop + tubeHeight; // 70
    const waterH = ratio * tubeHeight;
    const waterY = tubeBottom - waterH;
    const gradId = `cylWater_${uid}`;
    const clipId = `cylClip_${uid}`;

    const topCol = fullDone ? "#34d399" : (isCurr ? "#fbbf24" : (accentColor || "#2dd4bf"));
    const botCol = fullDone ? "#059669" : (isCurr ? "#d97706" : "#0e7490");

    // Graduation ticks corresponding strictly to number of parts/units
    const ticks = [];
    for (let k = 1; k < safeTotal; k++) {
      const ty = tubeBottom - (k / safeTotal) * tubeHeight;
      const isMajor = safeTotal <= 6 || k % 2 === 0;
      const tickX1 = isMajor ? 22 : 25;
      ticks.push(`<line x1="${tickX1}" y1="${ty.toFixed(1)}" x2="31" y2="${ty.toFixed(1)}" stroke="rgba(226, 238, 255, 0.55)" stroke-width="${isMajor ? 1.2 : 0.9}" stroke-linecap="round" />`);
    }

    return `
      <div class="water-cyl-wrap" title="${doneUnits} از ${safeTotal} پارت تکمیل‌شده">
        <svg class="water-cyl-svg" viewBox="0 0 44 82" aria-hidden="true">
          <defs>
            <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="${topCol}" stop-opacity="0.92"/>
              <stop offset="100%" stop-color="${botCol}" stop-opacity="0.96"/>
            </linearGradient>
            <clipPath id="${clipId}">
              <rect x="11" y="${tubeTop}" width="22" height="${tubeHeight}" rx="6" />
            </clipPath>
          </defs>
          <!-- Cylinder Glass Back & Rim -->
          <rect x="10" y="${tubeTop - 2}" width="24" height="4" rx="2" fill="var(--card)" stroke="var(--border)" stroke-width="1.2" />
          <rect x="11" y="${tubeTop}" width="22" height="${tubeHeight}" rx="6" fill="rgba(12, 24, 44, 0.55)" stroke="var(--border)" stroke-width="1.4" />
          <!-- Liquid Water Fill + Curved Meniscus -->
          <g clip-path="url(#${clipId})">
            ${ratio > 0 ? `
              <rect x="10" y="${waterY.toFixed(1)}" width="24" height="${(waterH + 4).toFixed(1)}" fill="url(#${gradId})" />
              <path d="M11,${waterY.toFixed(1)} Q22,${(waterY + 2.4).toFixed(1)} 33,${waterY.toFixed(1)}" fill="none" stroke="#ffffff" stroke-opacity="0.65" stroke-width="1.3" />
            ` : ""}
          </g>
          <!-- Graduation Ticks (exact unit count divisions) -->
          ${ticks.join("")}
          <!-- Left Glass Specular Streak -->
          <line x1="14.5" y1="${tubeTop + 4}" x2="14.5" y2="${tubeBottom - 4}" stroke="#ffffff" stroke-opacity="0.22" stroke-width="1.5" stroke-linecap="round" />
          <!-- Cylinder Base Stand -->
          <rect x="7" y="${tubeBottom + 1}" width="30" height="4.5" rx="2.2" fill="var(--card)" stroke="var(--border)" stroke-width="1.2" />
        </svg>
        <div class="cyl-count-tag">${doneUnits}/${safeTotal}</div>
      </div>
    `;
  }

  function getMasteryRank(doneCount, totalCount) {
    const pct = totalCount ? (doneCount / totalCount) * 100 : 0;
    if (pct >= 80) return { title: "استاد معاینه بالینی", color: "#34d399" };
    if (pct >= 45) return { title: "رزیدنت ارشد بالینی", color: "#f5b841" };
    if (pct >= 15) return { title: "اینترن بخش تشخیص", color: "#2dd4bf" };
    return { title: "کارورز بالینی", color: "#98afd1" };
  }

  window.SH_ICONS = {
    get: (name) => ICONS[name] || "",
    getPartAccent: (partId) => PART_ACCENTS[partId] || "#2dd4bf",
    buildAmorphousNodeHtml,
    buildWaterCylinderHtml,
    getMasteryRank
  };
})();
