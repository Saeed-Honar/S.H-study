/* Constants: app keys, course catalog, section & system art maps */
export const APP_VERSION = "v39";
export const OFFLINE_CACHE_NAME = "scrub-offline-pack-v1";
export const PUZZLES_COMPLETE = 10;
export const DATA_RESET_EPOCH = 1;
export const AUTH_RESET_EPOCH = 1;
export const AUTH_RESET_KEY = "elitemd_auth_reset_epoch";
export const ACTIVE_USER_KEY = "sh_active_user";
export const THEME_KEY = "elitemd_theme_v2";
export const BOOK_SIZE_KEY = "sh_book_size";
export const OPT_KEYS_FA = ["الف", "ب", "ج", "د"];

export const SECTION_ART = {
  comprehensive: "icons/sections/comprehensive.webp",
  micro: "icons/sections/micro.webp",
  quiz: "icons/sections/quiz.webp",
  practice: "icons/sections/practice.webp",
  highlights: "icons/sections/highlights.webp",
  psychiatry: "icons/sections/psychiatry.webp",
  mcgee: "icons/sections/mcgee.webp"
};

export const AVAILABLE_COURSES = [
  {
    id: "psychiatry",
    titleFa: "روانپزشکی",
    titleEn: "Psychiatry",
    art: SECTION_ART.psychiatry,
    indexUrl: "data/courses/psychiatry/course_index.json",
    questionsUrl: "data/courses/psychiatry/questions.json",
    chapterUrl: (unitId) => `data/courses/psychiatry/chapters/${unitId}.json`,
    accent: "oklch(0.45 0.080 242)"
  }
];

export const PRACTICE_RESOURCES = [
  {
    id: "mcgee",
    titleFa: "McGee",
    titleEn: "Evidence-Based Physical Diagnosis",
    art: SECTION_ART.mcgee,
    accent: "var(--ok)"
  }
];

export const PART_WEB_ICONS = {
  part_01: "icons/systems/intro.webp",
  part_02: "icons/systems/evidence.webp",
  part_03: "icons/systems/general.svg",
  part_04: "icons/systems/vital.webp",
  part_05: "icons/systems/head.webp",
  part_06: "icons/systems/lungs.svg",
  part_07: "icons/systems/lungs.svg",
  part_08: "icons/systems/heart.svg",
  part_09: "icons/systems/heart.svg",
  part_10: "icons/systems/abdomen.svg",
  part_11: "icons/systems/extremities.svg",
  part_12: "icons/systems/neuro.svg",
  part_13: "icons/systems/neuro.svg",
  part_14: "icons/systems/icu.svg",
  part_15: "icons/systems/appendix.svg"
};
