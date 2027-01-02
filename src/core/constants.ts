import type { CourseCatalogItem, PracticeResource } from "../types";

/* Constants: app keys, course catalog, section & system art maps */
export const APP_VERSION = "v98";
export const APP_APK_VERSION = "2.6.0";
export const OFFLINE_CACHE_NAME = "scrub-offline-pack-v1";
export const PUZZLES_COMPLETE = 10;
export const DAILY_SCORE_GOAL = 100;
export const DAILY_MINUTES_GOAL = 60;
export const DAILY_SCORE_PRESETS = [100, 250, 500] as const;
export const DAILY_MINUTES_PRESETS = [60, 120, 240] as const;
export const DAILY_SCORE_GOAL_KEY = "elitemd_daily_score_goal";
export const DAILY_MINUTES_GOAL_KEY = "elitemd_daily_minutes_goal";
export const DATA_RESET_EPOCH = 1;
export const AUTH_RESET_EPOCH = 1;
export const AUTH_RESET_KEY = "elitemd_auth_reset_epoch";
export const ACTIVE_USER_KEY = "sh_active_user";
export const LOCAL_GUEST_CODE = "__scrub_local__";
export const LOCAL_GUEST_DISPLAY_NAME = "کاربر محلی";
export function isLocalGuest(code?: string | null): boolean {
  return code === LOCAL_GUEST_CODE;
}
export const THEME_KEY = "elitemd_theme_v2";
export const BOOK_SIZE_KEY = "sh_book_size";
export const BOOK_SIZE_MIN = 13;
export const BOOK_SIZE_MAX = 24;
export const BOOK_SIZE_STEP = 0.5;
export const BOOK_SIZE_DEFAULT_PHONE = 14.5;
export const BOOK_SIZE_DEFAULT_LARGE = 16.5;

export function getDefaultBookSize(): string {
  const isPhone = typeof window !== "undefined" && window.innerWidth <= 640;
  return `${isPhone ? BOOK_SIZE_DEFAULT_PHONE : BOOK_SIZE_DEFAULT_LARGE}px`;
}
export const RAIL_EXPANDED_KEY = "elitemd_rail_expanded";
export const OPT_KEYS_FA = ["الف", "ب", "ج", "د"] as const;

export const SECTION_ART = {
  comprehensive: "icons/sections/comprehensive.svg?v=84",
  micro: "icons/sections/micro.svg?v=84",
  quiz: "icons/sections/quiz.svg?v=84",
  practice: "icons/sections/practice.svg?v=84",
  highlights: "icons/sections/highlights.svg?v=84",
  psychiatry: "icons/sections/psychiatry.svg?v=84",
  dermatology: "icons/sections/dermatology.svg?v=84",
  cardiology: "icons/sections/cardiology.svg?v=84",
  pediatrics: "icons/sections/pediatrics.svg?v=84",
  pulmonology: "icons/sections/pulmonology.svg?v=84",
  rheumatology: "icons/sections/rheumatology.svg?v=84",
  endocrinology: "icons/sections/endocrinology.svg?v=84",
  pharmacology: "icons/sections/pharmacology.svg?v=84",
  nephrology: "icons/sections/nephrology.svg?v=84",
  gastroenterology: "icons/sections/gastroenterology.svg?v=84",
  hematology: "icons/sections/hematology.svg?v=84",
  orthopedics: "icons/sections/orthopedics.svg?v=84",
  obgyn: "icons/sections/obgyn.svg?v=84",
  surgery: "icons/sections/surgery.svg?v=84",
  ent: "icons/sections/ent.svg?v=84",
  quizExamFilter: "icons/sections/quiz_exam_filter.svg?v=84",
  searchLens: "icons/sections/search_lens.svg?v=84",
  mcgee: "icons/sections/mcgee.svg?v=84",
  bates: "icons/sections/bates.svg?v=84"
} as const;

export const COURSE_DISPLAY_ORDER = [
  "pulmonology",
  "endocrinology",
  "hematology",
  "gastroenterology",
  "nephrology",
  "rheumatology",
  "cardiology",
  "surgery",
  "pediatrics",
  "obgyn",
  "neurology",
  "infectious",
  "radiology",
  "psychiatry",
  "dermatology",
  "orthopedics",
  "urology",
  "ophthalmology",
  "ent",
  "epidemiology",
  "pharmacology",
  "ethics",
  "pathology",
  "genetics",
  "medical_physics",
  "nutrition"
] as const;

export function getCourseOrderRank(courseId: string): number {
  const idx = COURSE_DISPLAY_ORDER.indexOf(courseId as (typeof COURSE_DISPLAY_ORDER)[number]);
  return idx === -1 ? COURSE_DISPLAY_ORDER.length : idx;
}

export type CourseGroupId = "internal" | "major" | "minor" | "basic";

export const COURSE_GROUPS: ReadonlyArray<{
  id: CourseGroupId;
  titleFa: string;
  courseIds: readonly string[];
}> = [
  {
    id: "internal",
    titleFa: "داخلی‌ها",
    courseIds: ["pulmonology", "endocrinology", "hematology", "gastroenterology", "nephrology", "rheumatology"]
  },
  {
    id: "major",
    titleFa: "بخش‌های ماژور",
    courseIds: ["cardiology", "surgery", "pediatrics", "obgyn", "neurology", "infectious"]
  },
  {
    id: "minor",
    titleFa: "مینورها و پاراکلینیک",
    courseIds: ["radiology", "psychiatry", "dermatology", "orthopedics", "urology", "ophthalmology", "ent"]
  },
  {
    id: "basic",
    titleFa: "علوم پایه و عمومی",
    courseIds: ["epidemiology", "pharmacology", "ethics", "pathology", "genetics", "medical_physics", "nutrition"]
  }
];

export function groupCoursesBySection(
  courses: readonly CourseCatalogItem[]
): Array<{ id: CourseGroupId; titleFa: string; items: CourseCatalogItem[] }> {
  const result: Array<{ id: CourseGroupId; titleFa: string; items: CourseCatalogItem[] }> = [];
  const used = new Set<string>();
  for (const grp of COURSE_GROUPS) {
    const items = courses.filter((c) => grp.courseIds.includes(c.id));
    if (items.length) {
      items.forEach((c) => used.add(c.id));
      result.push({ id: grp.id, titleFa: grp.titleFa, items });
    }
  }
  const leftovers = courses.filter((c) => !used.has(c.id));
  if (leftovers.length) {
    result.push({ id: "basic", titleFa: "سایر دروس", items: leftovers });
  }
  return result;
}

const RAW_AVAILABLE_COURSES: CourseCatalogItem[] = [
  {
    id: "psychiatry",
    qPrefix: "psy_",
    titleFa: "روانپزشکی",
    titleEn: "Psychiatry",
    art: SECTION_ART.psychiatry,
    indexUrl: "data/courses/psychiatry/course_index.json",
    chartIndexUrl: "data/courses/psychiatry/chart_index.json",
    questionsUrl: "data/courses/psychiatry/questions.json",
    chapterUrl: (unitId) => `data/courses/psychiatry/chapters/${unitId}.json`,
    accent: "oklch(0.45 0.080 242)"
  },
  {
    id: "dermatology",
    qPrefix: "der_",
    titleFa: "پوست",
    titleEn: "Dermatology",
    art: SECTION_ART.dermatology,
    indexUrl: "data/courses/dermatology/course_index.json",
    chartIndexUrl: "data/courses/dermatology/chart_index.json",
    questionsUrl: "data/courses/dermatology/questions.json",
    chapterUrl: (unitId) => `data/courses/dermatology/chapters/${unitId}.json`,
    accent: "oklch(0.52 0.085 48)"
  },
  {
    id: "cardiology",
    qPrefix: "car_",
    titleFa: "قلب",
    titleEn: "Cardiology",
    art: SECTION_ART.cardiology,
    indexUrl: "data/courses/cardiology/course_index.json",
    chartIndexUrl: "data/courses/cardiology/chart_index.json",
    questionsUrl: "data/courses/cardiology/questions.json",
    chapterUrl: (unitId) => `data/courses/cardiology/chapters/${unitId}.json`,
    accent: "oklch(0.49 0.115 24)"
  },
  {
    id: "pediatrics",
    qPrefix: "ped_",
    titleFa: "اطفال",
    titleEn: "Pediatrics",
    art: SECTION_ART.pediatrics,
    indexUrl: "data/courses/pediatrics/course_index.json",
    chartIndexUrl: "data/courses/pediatrics/chart_index.json",
    questionsUrl: "data/courses/pediatrics/questions.json",
    chapterUrl: (unitId) => `data/courses/pediatrics/chapters/${unitId}.json`,
    accent: "oklch(0.50 0.088 182)"
  },
  {
    id: "pulmonology",
    qPrefix: "pul_",
    titleFa: "ریه",
    titleEn: "Pulmonology",
    art: SECTION_ART.pulmonology,
    indexUrl: "data/courses/pulmonology/course_index.json",
    chartIndexUrl: "data/courses/pulmonology/chart_index.json",
    questionsUrl: "data/courses/pulmonology/questions.json",
    chapterUrl: (unitId) => `data/courses/pulmonology/chapters/${unitId}.json`,
    accent: "oklch(0.49 0.082 198)"
  },
  {
    id: "rheumatology",
    qPrefix: "rhe_",
    titleFa: "روماتولوژی",
    titleEn: "Rheumatology",
    art: SECTION_ART.rheumatology,
    indexUrl: "data/courses/rheumatology/course_index.json",
    chartIndexUrl: "data/courses/rheumatology/chart_index.json",
    questionsUrl: "data/courses/rheumatology/questions.json",
    chapterUrl: (unitId) => `data/courses/rheumatology/chapters/${unitId}.json`,
    accent: "oklch(0.52 0.075 68)"
  },
  {
    id: "endocrinology",
    qPrefix: "end_",
    titleFa: "غدد",
    titleEn: "Endocrinology",
    art: SECTION_ART.endocrinology,
    indexUrl: "data/courses/endocrinology/course_index.json",
    chartIndexUrl: "data/courses/endocrinology/chart_index.json",
    questionsUrl: "data/courses/endocrinology/questions.json",
    chapterUrl: (unitId) => `data/courses/endocrinology/chapters/${unitId}.json`,
    accent: "oklch(0.56 0.095 72)"
  },
  {
    id: "pharmacology",
    qPrefix: "pha_",
    titleFa: "فارماکولوژی",
    titleEn: "Pharmacology",
    art: SECTION_ART.pharmacology,
    indexUrl: "data/courses/pharmacology/course_index.json",
    chartIndexUrl: "data/courses/pharmacology/chart_index.json",
    questionsUrl: "data/courses/pharmacology/questions.json",
    chapterUrl: (unitId) => `data/courses/pharmacology/chapters/${unitId}.json`,
    accent: "oklch(0.47 0.075 198)"
  },
  {
    id: "nephrology",
    qPrefix: "nep_",
    titleFa: "کلیه",
    titleEn: "Nephrology",
    art: SECTION_ART.nephrology,
    indexUrl: "data/courses/nephrology/course_index.json",
    chartIndexUrl: "data/courses/nephrology/chart_index.json",
    questionsUrl: "data/courses/nephrology/questions.json",
    chapterUrl: (unitId) => `data/courses/nephrology/chapters/${unitId}.json`,
    accent: "oklch(0.49 0.095 215)"
  },
  {
    id: "gastroenterology",
    qPrefix: "gas_",
    titleFa: "گوارش و کبد",
    titleEn: "Gastroenterology",
    art: SECTION_ART.gastroenterology,
    indexUrl: "data/courses/gastroenterology/course_index.json",
    chartIndexUrl: "data/courses/gastroenterology/chart_index.json",
    questionsUrl: "data/courses/gastroenterology/questions.json",
    chapterUrl: (unitId) => `data/courses/gastroenterology/chapters/${unitId}.json`,
    accent: "oklch(0.51 0.092 165)"
  },
  {
    id: "hematology",
    qPrefix: "hem_",
    titleFa: "خون",
    titleEn: "Hematology",
    art: SECTION_ART.hematology,
    indexUrl: "data/courses/hematology/course_index.json",
    chartIndexUrl: "data/courses/hematology/chart_index.json",
    questionsUrl: "data/courses/hematology/questions.json",
    chapterUrl: (unitId) => `data/courses/hematology/chapters/${unitId}.json`,
    accent: "oklch(0.47 0.125 18)"
  },
  {
    id: "orthopedics",
    qPrefix: "ort_",
    titleFa: "ارتوپدی",
    titleEn: "Orthopedics",
    art: SECTION_ART.orthopedics,
    indexUrl: "data/courses/orthopedics/course_index.json",
    chartIndexUrl: "data/courses/orthopedics/chart_index.json",
    questionsUrl: "data/courses/orthopedics/questions.json",
    chapterUrl: (unitId) => `data/courses/orthopedics/chapters/${unitId}.json`,
    accent: "oklch(0.49 0.068 250)"
  },
  {
    id: "obgyn",
    qPrefix: "obg_",
    titleFa: "زنان",
    titleEn: "OB/GYN",
    art: SECTION_ART.obgyn,
    indexUrl: "data/courses/obgyn/course_index.json",
    chartIndexUrl: "data/courses/obgyn/chart_index.json",
    questionsUrl: "data/courses/obgyn/questions.json",
    chapterUrl: (unitId) => `data/courses/obgyn/chapters/${unitId}.json`,
    accent: "oklch(0.51 0.095 16)"
  },
  {
    id: "surgery",
    qPrefix: "sur_",
    titleFa: "جراحی",
    titleEn: "Surgery",
    art: SECTION_ART.surgery,
    indexUrl: "data/courses/surgery/course_index.json",
    chartIndexUrl: "data/courses/surgery/chart_index.json",
    questionsUrl: "data/courses/surgery/questions.json",
    chapterUrl: (unitId) => `data/courses/surgery/chapters/${unitId}.json`,
    accent: "oklch(0.46 0.090 218)"
  },
  {
    id: "ent",
    qPrefix: "ent_",
    titleFa: "گوش، حلق و بینی",
    titleEn: "ENT",
    art: SECTION_ART.ent,
    indexUrl: "data/courses/ent/course_index.json",
    chartIndexUrl: "data/courses/ent/chart_index.json",
    questionsUrl: "data/courses/ent/questions.json",
    chapterUrl: (unitId) => `data/courses/ent/chapters/${unitId}.json`,
    accent: "oklch(0.48 0.088 228)"
  }
];

export const AVAILABLE_COURSES: CourseCatalogItem[] = [...RAW_AVAILABLE_COURSES].sort(
  (a, b) => getCourseOrderRank(a.id) - getCourseOrderRank(b.id)
);

export const PRACTICE_RESOURCES: PracticeResource[] = [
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

export const PART_WEB_ICONS: Record<string, string> = {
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
