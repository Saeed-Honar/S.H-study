/* Constants: app keys, course catalog, section & system art maps */
export const APP_VERSION = "v50";
export const OFFLINE_CACHE_NAME = "scrub-offline-pack-v1";
export const PUZZLES_COMPLETE = 10;
export const DAILY_SCORE_GOAL = 100;
export const DAILY_MINUTES_GOAL = 60;
export const DAILY_SCORE_PRESETS = [100, 250, 500];
export const DAILY_MINUTES_PRESETS = [60, 120, 240];
export const DAILY_SCORE_GOAL_KEY = "elitemd_daily_score_goal";
export const DAILY_MINUTES_GOAL_KEY = "elitemd_daily_minutes_goal";
export const DATA_RESET_EPOCH = 1;
export const AUTH_RESET_EPOCH = 1;
export const AUTH_RESET_KEY = "elitemd_auth_reset_epoch";
export const ACTIVE_USER_KEY = "sh_active_user";
export const THEME_KEY = "elitemd_theme_v2";
export const BOOK_SIZE_KEY = "sh_book_size";
export const OPT_KEYS_FA = ["الف", "ب", "ج", "د"];

export const SECTION_ART = {
  comprehensive: "icons/sections/comprehensive.webp?v=40",
  micro: "icons/sections/micro.webp?v=40",
  quiz: "icons/sections/quiz.svg?v=40",
  practice: "icons/sections/practice.webp",
  highlights: "icons/sections/highlights.webp?v=40",
  psychiatry: "icons/sections/psychiatry.svg?v=40",
  dermatology: "icons/sections/dermatology.svg?v=40",
  mcgee: "icons/sections/mcgee.webp?v=40",
  bates: "icons/sections/bates.svg?v=40"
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
  },
  {
    id: "dermatology",
    titleFa: "بیماری‌های پوست",
    titleEn: "Dermatology",
    art: SECTION_ART.dermatology,
    indexUrl: "data/courses/dermatology/course_index.json",
    questionsUrl: "data/courses/dermatology/questions.json",
    chapterUrl: (unitId) => `data/courses/dermatology/chapters/${unitId}.json`,
    accent: "oklch(0.52 0.085 48)"
  }
];

export const PRACTICE_RESOURCES = [
  {
    id: "mcgee",
    titleFa: "McGee",
    titleEn: "Evidence-Based Physical Diagnosis",
    art: SECTION_ART.mcgee,
    indexUrl: "data/index.json",
    chapterUrl: (chId) => `data/chapters/${chId}.json`,
    accent: "var(--ok)"
  },
  {
    id: "bates",
    titleFa: "Bates",
    titleEn: "Bates' Guide to Physical Examination",
    art: SECTION_ART.bates,
    indexUrl: "data/books/bates/index.json",
    chapterUrl: (chId) => `data/books/bates/chapters/${chId}.json`,
    accent: "oklch(0.47 0.082 210)"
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
