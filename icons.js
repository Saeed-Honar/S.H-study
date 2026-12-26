/* Elite MD: Unified 1.6-Stroke Clinical Icons, Amorphous Nodes & Graduated Water Cylinders */
(() => {
  "use strict";

  const ICONS = {
    search: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="11" cy="11" r="6.8" stroke="currentColor" stroke-width="1.6"/><path d="m16.2 16.2 4.1 4.1" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`,

    hub: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 10.5 12 4l8 6.5V19a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19v-8.5Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9.5 20.5v-5a2.5 2.5 0 0 1 5 0v5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`,

    roadmap: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M7 6c5.5 0 4.5 6 10 6-5.5 0-4.5 6-10 6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="6.2" cy="6" r="2.2" fill="currentColor" fill-opacity="0.18" stroke="currentColor" stroke-width="1.6"/><circle cx="17.8" cy="12" r="2.2" fill="currentColor" fill-opacity="0.28" stroke="currentColor" stroke-width="1.6"/><circle cx="6.2" cy="18" r="2.2" fill="currentColor" fill-opacity="0.12" stroke="currentColor" stroke-width="1.6"/></svg>`,

    saved: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6.5 4.2A1.7 1.7 0 0 1 8.2 2.5h7.6a1.7 1.7 0 0 1 1.7 1.7v16.3L12 16.9l-5.5 3.6V4.2Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9.8 8h4.4M9.8 11.4h3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`,

    bookmark: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6.5 4.2A1.7 1.7 0 0 1 8.2 2.5h7.6a1.7 1.7 0 0 1 1.7 1.7v16.3L12 16.9l-5.5 3.6V4.2Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>`,

    bookmarkFilled: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6.5 4.2A1.7 1.7 0 0 1 8.2 2.5h7.6a1.7 1.7 0 0 1 1.7 1.7v16.3L12 16.9l-5.5 3.6V4.2Z" fill="currentColor" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/></svg>`,

    /* 5-Section Home Hub Icons */
    comprehensive: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4.5 5.5A2.5 2.5 0 0 1 7 3h11.5a1 1 0 0 1 1 1v13H7a2.5 2.5 0 0 0-2.5 2.5v-14Z" fill="currentColor" fill-opacity="0.12" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M4.5 19.5A2.5 2.5 0 0 1 7 17h12.5v3a1 1 0 0 1-1 1H7a2.5 2.5 0 0 1-2.5-1.5Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9 8h6.5M9 11.5h4.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`,

    micro: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="4" y="4" width="16" height="16" rx="3.5" fill="currentColor" fill-opacity="0.12" stroke="currentColor" stroke-width="1.6"/><path d="M8 9h8M8 12.5h5.5M8 16h3.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="16.2" cy="15.7" r="1.4" fill="currentColor"/></svg>`,

    quiz: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3.5" y="4" width="17" height="16" rx="3.5" fill="currentColor" fill-opacity="0.12" stroke="currentColor" stroke-width="1.6"/><path d="m7.5 9.6 1.5 1.5 2.8-2.8M14 9.8h3M7.5 14.8h3.5M14 14.8h3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,

    practice: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6.5 4v5a4.5 4.5 0 0 0 9 0V4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M5 4h3M14 4h3M11 13.5v2.5a4.2 4.2 0 0 0 8.4 0v-2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="19.4" cy="12" r="2" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.6"/></svg>`,

    highlightsVault: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6.2 4A1.8 1.8 0 0 1 8 2.2h8A1.8 1.8 0 0 1 17.8 4v17.2L12 17.4l-5.8 3.8V4Z" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9.2 8h5.6M9.2 11.4h3.4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="15.8" cy="11.4" r="1" fill="currentColor"/></svg>`,

    calendar: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3.5" y="5" width="17" height="15.5" rx="3" stroke="currentColor" stroke-width="1.6"/><path d="M3.5 9.5h17M8 3.5v3M16 3.5v3" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`,

    listOrdered: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M10 6h10M10 12h10M10 18h10" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M4.5 5.5H6v3M4.5 11.5h2l-2 2.5h2M4.5 17.5h1.5v2H4.5" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>`,

    shuffle: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M16 4h4v4M4 19l5.5-5.5M14.5 8.5 20 3.5M16 20h4v-4M4 5l16 15" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,

    checkCircle: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="8.8" stroke="currentColor" stroke-width="1.6"/><path d="m8.2 12.2 2.5 2.5 5.1-5.1" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`,

    xCircle: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="8.8" stroke="currentColor" stroke-width="1.6"/><path d="m9 9 6 6m0-6-6 6" stroke="currentColor" stroke-width="1.7" stroke-linecap="round"/></svg>`,

    settings: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="3.2" stroke="currentColor" stroke-width="1.6"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9c.26.6.77 1.02 1.51 1H21a2 2 0 1 1 0 4h-.09c-.74-.02-1.25.4-1.51 1Z" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/></svg>`,

    install: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="4" y="3.5" width="16" height="17" rx="3" stroke="currentColor" stroke-width="1.6"/><path d="M12 7.5v6.5m0 0-2.8-2.8M12 14l2.8-2.8M8.5 17.2h7" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,

    learning: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H11v16H6.5A2.5 2.5 0 0 0 4 21V5.5Z" fill="currentColor" fill-opacity="0.14" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M20 5.5A2.5 2.5 0 0 0 17.5 3H13v16h4.5A2.5 2.5 0 0 1 20 21V5.5Z" fill="currentColor" fill-opacity="0.08" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M11 5.5c.6-.3 1.4-.3 2 0M11 19c.6-.3 1.4-.3 2 0" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/></svg>`,

    profile: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="9" fill="currentColor" fill-opacity="0.10" stroke="currentColor" stroke-width="1.6"/><circle cx="12" cy="9.4" r="3.1" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.5"/><path d="M6.8 18.2c1.2-2.6 3.1-3.9 5.2-3.9s4 1.3 5.2 3.9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`,

    flame: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12.2 2.4c1.2 2.5 4.9 4.9 5.5 8.8.7 4.4-2.1 7.6-5.7 7.6S5.6 15.6 6.3 11.2c.4-2.4 1.8-4.2 3.3-5.6.2 1.8 1 2.7 1.8 2.8.8-1.8.8-4.2.8-6Z" fill="#a83832" fill-opacity="0.88" stroke="#1b2836" stroke-width="1.4" stroke-linejoin="round"/><path d="M12.1 9.6c1 1.4 2.3 2.7 2.4 4.8.1 1.9-1.1 3.1-2.5 3.1s-2.6-1.2-2.5-3.1c.1-2.1 1.4-3.4 2.6-4.8Z" fill="#e5b85c"/><path d="M7.6 19.6h8.8l-.9 2h-7l-.9-2Z" fill="#1f4d72" stroke="#1b2836" stroke-width="1.2" stroke-linejoin="round"/></svg>`,

    crystal: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><polygon points="12,2 18.6,4.6 22,11.2 19.4,18.2 12.8,22 5.4,19.4 2,12.8 4.6,5.8" fill="#1f4d72" stroke="#1b2836" stroke-width="1.35" stroke-linejoin="round"/><polygon points="12,4.8 16.9,7.1 19.2,12 16.9,16.9 12,19.2 7.1,16.9 4.8,12 7.1,7.1" fill="#c4933b" stroke="#f7f2e4" stroke-width="1"/><circle cx="12" cy="12" r="2.6" fill="#fbfaf7"/></svg>`,

    close: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6.5 6.5l11 11M17.5 6.5l-11 11" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`,

    chevronDown: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m6.5 9.5 5.5 5.5 5.5-5.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`,

    chevronUp: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m6.5 14.5 5.5-5.5 5.5 5.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`,

    chevronLeft: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m14.5 6.5-5.5 5.5 5.5 5.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`,

    chevronRight: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m9.5 6.5 5.5 5.5-5.5 5.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`,

    check: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="m5.5 12.5 4.2 4.2 8.8-9.2" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>`,

    timer: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="13" r="7.4" stroke="currentColor" stroke-width="1.6"/><path d="M9.6 3.2h4.8M12 3.2v2.2M12 13l3-2.6" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,

    note: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4.5 19.5h4L18.8 9.2a2 2 0 0 0-2.9-2.9L5.6 16.6l-1.1 2.9Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M13.6 8.5l2.8 2.8" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`,

    refs: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4.5 5.5A2.5 2.5 0 0 1 7 3h12a1 1 0 0 1 1 1v14H7a2.5 2.5 0 0 0-2.5 2.5v-15Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M4.5 19.5A2.5 2.5 0 0 1 7 17h13v3a1 1 0 0 1-1 1H7a2.5 2.5 0 0 1-2.5-1.5Z" stroke="currentColor" stroke-width="1.6"/></svg>`,

    stethoscope: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M6.5 4v5a4.5 4.5 0 0 0 9 0V4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M5 4h3M14 4h3M11 13.5v2.5a4.2 4.2 0 0 0 8.4 0v-2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><circle cx="19.4" cy="12" r="2" fill="currentColor" fill-opacity="0.2" stroke="currentColor" stroke-width="1.6"/></svg>`,

    pulseDoc: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M3 12.5h4l1.8-4.5 2.8 8 2.2-5.5 1.4 2H21" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/></svg>`,

    yieldChart: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4.5 5v14.5h15" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><rect x="8" y="10.5" width="2.8" height="6.2" rx="1" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.4"/><rect x="12.5" y="6.8" width="2.8" height="9.9" rx="1" fill="currentColor" fill-opacity="0.85" stroke="currentColor" stroke-width="1.4"/><rect x="17" y="12.6" width="2.8" height="4.1" rx="1" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.4"/></svg>`,

    syncCloud: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M7.2 17.5h9.3a3.8 3.8 0 0 0 .7-7.5A5.3 5.3 0 0 0 6.8 8.7a4 4 0 0 0 .4 8.8Z" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"/><path d="M9.6 12.5 12 10.1l2.4 2.4M12 10.1v5.2" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,

    refresh: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3L20 9.4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/><path d="M20 4.5v4.9h-4.9" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,

    download: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 4.2v10.3m0 0-3.6-3.6M12 14.5l3.6-3.6M5 18.8h14" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,

    signOut: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M10 4.5H6a1.8 1.8 0 0 0-1.8 1.8v11.4A1.8 1.8 0 0 0 6 19.5h4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M14.2 8.2 18 12l-3.8 3.8M8.8 12H18" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,

    palette: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M12 3.2a8.8 8.8 0 1 0 0 17.6c1.3 0 2.1-.8 2.1-1.7 0-.6-.3-1-.6-1.4-.3-.4-.5-.8-.5-1.3 0-.9.8-1.6 1.8-1.6h2a3.8 3.8 0 0 0 3.8-3.8C20.6 6.8 16.7 3.2 12 3.2Z" stroke="currentColor" stroke-width="1.6"/><circle cx="8.2" cy="10.4" r="1.1" fill="currentColor"/><circle cx="11.6" cy="7.4" r="1.1" fill="currentColor"/><circle cx="15.6" cy="9" r="1.1" fill="currentColor"/></svg>`,

    archive: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><rect x="3.5" y="4.5" width="17" height="4.2" rx="1.4" stroke="currentColor" stroke-width="1.6"/><path d="M5.5 8.7v9.4a1.5 1.5 0 0 0 1.5 1.5h10a1.5 1.5 0 0 0 1.5-1.5V8.7M10 13h4" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/></svg>`,

    trash: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M4.5 7h15M9.5 4h5a1 1 0 0 1 1 1v2h-7V5a1 1 0 0 1 1-1Z" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"/><path d="M7 7l.8 11.8a1.5 1.5 0 0 0 1.5 1.4h5.4a1.5 1.5 0 0 0 1.5-1.4L17 7" stroke="currentColor" stroke-width="1.6"/></svg>`,

    compass: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><circle cx="12" cy="12" r="8.8" stroke="currentColor" stroke-width="1.6"/><polygon points="15.4,8.6 13.4,13.4 8.6,15.4 10.6,10.6" stroke="currentColor" fill="currentColor" fill-opacity="0.2" stroke-width="1.4" stroke-linejoin="round"/></svg>`,

    arrowLeft: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M19 12H5m0 0 5.5-5.5M5 12l5.5 5.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,

    arrowRight: `<svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M5 12h14m0 0-5.5-5.5M19 12l-5.5 5.5" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"/></svg>`,

    emptySavedScene: `<svg viewBox="0 0 180 112" fill="none" aria-hidden="true"><rect x="28" y="16" width="124" height="80" rx="14" fill="var(--bg-elev)" stroke="var(--border-strong)" stroke-width="1.4"/><path d="M46 40h48M46 56h86M46 72h62" stroke="var(--border-strong)" stroke-width="3.5" stroke-linecap="round"/><rect x="44" y="51" width="56" height="10" rx="5" fill="var(--hl-bg)" stroke="var(--hl-line)" stroke-width="1.2"/><path d="M132 12h14v30l-7-5-7 5V12Z" fill="var(--accent-soft)" stroke="var(--accent)" stroke-width="1.4" stroke-linejoin="round"/></svg>`,

    loginHeroEmblem: `<svg viewBox="0 0 120 120" fill="none" aria-hidden="true"><polygon points="60,8 104,34 104,86 60,112 16,86 16,34" fill="var(--bg-elev)" stroke="var(--border-strong)" stroke-width="1.2"/><polygon points="60,18 96,39 96,81 60,102 24,81 24,39" fill="none" stroke="var(--accent)" stroke-opacity="0.32" stroke-width="1.2" stroke-dasharray="3 5"/></svg>`,

    /* Bespoke Subject & Resource Character Emblems */
    subjectPsychiatry: `<svg viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <path d="M32 6C47 6 57 16 57 31C57 47 46 58 31 58C15 58 6 47 7 32C8 17 17 6 32 6Z" fill="var(--accent-soft)" stroke="var(--accent)" stroke-opacity="0.48" stroke-width="1.6"/>
      <path d="M23 49v-6.5c-4-2.2-6.5-6.6-6.5-11.6C16.5 23.2 22.8 17 30.8 17c7.6 0 13.7 5.7 14 13.1l2.8 4.4c.5.8 0 1.8-.9 2l-2.4.5c-.4 4.8-3.6 8.8-8.1 10.2V49" stroke="var(--text-bright)" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M23.5 30c0-3.2 2.4-5.7 5.4-5.7 1.3 0 2.4.4 3.2 1.1.8-.7 1.9-1.1 3.1-1.1 2.9 0 5.3 2.4 5.3 5.4 0 2.3-1.3 4.3-3.4 5.1-1.1.4-2.2.5-3.4.5h-2.9c-4.1 0-7.3-2.1-7.3-5.3Z" fill="var(--accent-soft)" stroke="var(--accent-text)" stroke-width="1.6" stroke-linejoin="round"/>
      <path d="M26.5 30h2.5l1.3-2.8 2 5.4 1.4-2.6h2.8" stroke="var(--ochre)" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/>
    </svg>`,

    resourceMcGee: `<svg viewBox="0 0 64 64" fill="none" aria-hidden="true">
      <path d="M32 6C47 6 58 17 57 33C56 48 45 58 31 58C15 58 6 47 7 31C8 15 17 6 32 6Z" fill="var(--ok-soft)" stroke="var(--ok)" stroke-opacity="0.44" stroke-width="1.6"/>
      <rect x="17" y="15" width="24" height="32" rx="5" fill="var(--card)" stroke="var(--text-bright)" stroke-width="1.7"/>
      <path d="M22 23h14M22 28.5h10" stroke="var(--text-muted)" stroke-width="1.6" stroke-linecap="round"/>
      <path d="M21 37h3.5l1.8-4 2.4 7 2-5 1.3 2H37" stroke="var(--ok-text)" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M38 22v11.5a6.2 6.2 0 0 0 12.4 0V28" stroke="var(--ochre)" stroke-width="1.8" stroke-linecap="round"/>
      <circle cx="50.4" cy="25.5" r="3" fill="var(--ochre-soft)" stroke="var(--ochre)" stroke-width="1.6"/>
    </svg>`
  };

  /* 6 distinct undivided organic amorphous silhouettes */
  const AMORPHOUS_PATHS = [
    "M50,6 C71,4 92,16 94,39 C96,62 84,88 61,93 C38,98 11,86 7,61 C3,36 24,8 50,6 Z",
    "M46,7 C70,5 88,20 93,43 C98,66 79,91 54,94 C29,97 10,80 7,54 C4,28 22,9 46,7 Z",
    "M54,6 C78,10 95,28 93,52 C91,76 74,95 49,94 C24,93 6,74 7,49 C8,24 30,2 54,6 Z",
    "M49,5 C75,6 91,25 94,48 C97,71 78,94 52,94 C26,94 8,77 6,51 C4,25 23,4 49,5 Z",
    "M52,7 C73,4 94,21 94,45 C94,69 78,93 53,94 C28,95 9,79 7,53 C5,27 31,10 52,7 Z",
    "M47,6 C72,3 93,22 93,46 C93,70 74,94 50,94 C26,94 6,75 6,49 C6,23 22,9 47,6 Z"
  ];

  /* Calm mineral and print-ink tones tied to paper + Logo 05 (#1f4d72), zero neon or purple */
  const PART_ACCENTS = {
    part_01: "oklch(0.45 0.080 242)",
    part_02: "oklch(0.52 0.092 72)",
    part_03: "oklch(0.48 0.068 232)",
    part_04: "oklch(0.50 0.098 28)",
    part_05: "oklch(0.46 0.064 210)",
    part_06: "oklch(0.46 0.072 198)",
    part_07: "oklch(0.44 0.076 238)",
    part_08: "oklch(0.48 0.105 22)",
    part_09: "oklch(0.52 0.095 52)",
    part_10: "oklch(0.46 0.082 158)",
    part_11: "oklch(0.54 0.090 78)",
    part_12: "oklch(0.45 0.070 226)",
    part_13: "oklch(0.47 0.065 248)",
    part_14: "oklch(0.47 0.110 20)",
    part_15: "oklch(0.46 0.068 182)"
  };

  function buildAmorphousNodeHtml(seedIdx, imgSrc, accentColor, stateCls, uid) {
    const d = AMORPHOUS_PATHS[seedIdx % AMORPHOUS_PATHS.length];
    const clipId = `amoClip_${uid}`;
    const strokeCol = stateCls === "done"
      ? "var(--ok)"
      : (stateCls === "current" ? "var(--accent)" : (stateCls === "started" ? accentColor : "var(--border-strong)"));
    const fillCol = stateCls === "current"
      ? "var(--accent-soft)"
      : (stateCls === "done" ? "var(--ok-soft)" : "var(--bg-elev)");
    const sw = stateCls === "current" || stateCls === "done" ? "2.4" : "1.8";

    return `
      <svg class="amorphous-svg" viewBox="0 0 100 100" aria-hidden="true">
        <defs>
          <clipPath id="${clipId}">
            <path d="${d}" />
          </clipPath>
        </defs>
        <path d="${d}" fill="${fillCol}" stroke="${strokeCol}" stroke-width="${sw}" />
        <image href="${imgSrc}" x="14" y="14" width="72" height="72" preserveAspectRatio="xMidYMid slice" clip-path="url(#${clipId})" opacity="${stateCls === "untouched" ? "0.78" : "0.98"}" />
        <path d="${d}" fill="none" stroke="${strokeCol}" stroke-width="${sw}" />
      </svg>
    `;
  }

  function buildWaterCylinderHtml(totalUnits, doneUnits, isCurr, fullDone, accentColor, uid) {
    const safeTotal = Math.max(1, totalUnits || 1);
    const ratio = Math.max(0, Math.min(1, (doneUnits || 0) / safeTotal));
    const tubeTop = 8;
    const tubeHeight = 62;
    const tubeBottom = tubeTop + tubeHeight;
    const waterH = ratio * tubeHeight;
    const waterY = tubeBottom - waterH;
    const gradId = `cylWater_${uid}`;
    const clipId = `cylClip_${uid}`;

    const topCol = fullDone ? "var(--ok)" : (isCurr ? "var(--accent)" : (accentColor || "var(--accent)"));
    const botCol = fullDone ? "oklch(0.35 0.08 156)" : (isCurr ? "oklch(0.32 0.075 244)" : "oklch(0.34 0.07 244)");

    // Cap tick marks so large chapters (50-300+ Qs) don't emit thousands of invisible SVG DOM nodes
    const tickCount = Math.min(safeTotal, 10);
    const ticks = [];
    for (let k = 1; k < tickCount; k++) {
      const ty = tubeBottom - (k / tickCount) * tubeHeight;
      const isMajor = tickCount <= 6 || k % 2 === 0;
      const tickX1 = isMajor ? 22 : 25;
      ticks.push(`<line x1="${tickX1}" y1="${ty.toFixed(1)}" x2="31" y2="${ty.toFixed(1)}" stroke="var(--text-muted)" stroke-opacity="0.48" stroke-width="${isMajor ? 1.15 : 0.85}" stroke-linecap="round" />`);
    }

    return `
      <div class="water-cyl-wrap" title="${doneUnits} از ${safeTotal} پارت">
        <svg class="water-cyl-svg" viewBox="0 0 44 82" aria-hidden="true">
          <defs>
            <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stop-color="${topCol}" stop-opacity="0.90"/>
              <stop offset="100%" stop-color="${botCol}" stop-opacity="0.96"/>
            </linearGradient>
            <clipPath id="${clipId}">
              <rect x="11" y="${tubeTop}" width="22" height="${tubeHeight}" rx="6" />
            </clipPath>
          </defs>
          <rect x="10" y="${tubeTop - 2}" width="24" height="4" rx="2" fill="var(--card)" stroke="var(--border-strong)" stroke-width="1.1" />
          <rect x="11" y="${tubeTop}" width="22" height="${tubeHeight}" rx="6" fill="var(--cyl-glass, rgba(10, 20, 36, 0.45))" stroke="var(--border-strong)" stroke-width="1.2" />
          <g clip-path="url(#${clipId})">
            ${ratio > 0 ? `
              <rect x="10" y="${waterY.toFixed(1)}" width="24" height="${(waterH + 4).toFixed(1)}" fill="url(#${gradId})" />
              <path d="M11,${waterY.toFixed(1)} Q22,${(waterY + 2.2).toFixed(1)} 33,${waterY.toFixed(1)}" fill="none" stroke="#ffffff" stroke-opacity="0.58" stroke-width="1.2" />
            ` : ""}
          </g>
          ${ticks.join("")}
          <line x1="14.5" y1="${tubeTop + 5}" x2="14.5" y2="${tubeBottom - 5}" stroke="#ffffff" stroke-opacity="0.18" stroke-width="1.3" stroke-linecap="round" />
          <rect x="7" y="${tubeBottom + 1}" width="30" height="4" rx="2" fill="var(--card)" stroke="var(--border-strong)" stroke-width="1.1" />
        </svg>
        <div class="cyl-count-tag"><bdi dir="ltr">${doneUnits}/${safeTotal}</bdi></div>
      </div>
    `;
  }

  function getMasteryRank(doneCount, totalCount) {
    const pct = totalCount ? (doneCount / totalCount) * 100 : 0;
    if (pct >= 80) return { title: "استاد معاینه بالینی", color: "var(--ok-text)" };
    if (pct >= 45) return { title: "رزیدنت ارشد بالینی", color: "var(--ochre)" };
    if (pct >= 15) return { title: "اینترن بخش تشخیص", color: "var(--accent-text)" };
    return { title: "کارورز بالینی", color: "var(--text-muted)" };
  }

  window.SH_ICONS = {
    get: (name) => ICONS[name] || "",
    getPartAccent: (partId) => PART_ACCENTS[partId] || "oklch(0.45 0.080 242)",
    buildAmorphousNodeHtml,
    buildWaterCylinderHtml,
    getMasteryRank
  };
})();
