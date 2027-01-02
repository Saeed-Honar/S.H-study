/* Scrub shared TypeScript domain, state & UI contracts — matches exact live JSON & profile schemas */

export type AppView =
  | "login"
  | "hub"
  | "learning"
  | "practice"
  | "comprehensive"
  | "micro"
  | "quiz"
  | "roadmap"
  | "reader"
  | "saved"
  | "profile"
  | "settings";

export type AuthMode = "login" | "register";
export type QuizMode = "chapter" | "exam_desc" | "mixed";
export type QuizExamGroup = "residency" | "pre_internship";
export type LessonMode = "comprehensive" | "micro";
export type SourceType = "mcgee" | "course";
export type SavedTab = "chunks" | "questions" | "practice";
export type SavedCategory = "lessons" | "tests" | "practice";
export type VaultTagKey = "memorize" | "dose" | "trap" | "gold";
export type ChartRange = "daily" | "weekly" | "monthly";
export type ChartMetric = "score" | "minutes";
export type SyncState = "local" | "syncing" | "synced" | "error";
export type OfflineCategoryKey = "md" | "quiz" | "lessons" | "all";
export type ExamYearFilter = "all" | "recent3" | "since1399";

export interface DailyLogEntry {
  puzzles: number;
  minutes: number;
  questions: number;
  lessons: number;
}

export interface StreakInfo {
  count: number;
  lastDate: string | null;
}

export interface LastPosition {
  sourceType: "mcgee" | "course";
  bookId?: string;
  courseId?: string;
  lessonMode?: LessonMode;
  unitId?: string;
  chapterId?: string;
  microIndex?: number;
  microId?: string;
  slideIdx?: number;
}

export interface SavedChunk {
  id?: string;
  sourceType?: SourceType | string;
  bookId?: string;
  courseId?: string;
  unitId?: string;
  lessonMode?: LessonMode;
  chapterId?: string;
  chapterTitle?: string;
  microId?: string;
  microTitle?: string;
  microIndex?: number;
  slideIdx?: number;
  text: string;
  tableHeaders?: string[];
  tableCells?: string[];
  /** Position of the highlighted chunk inside the rendered content (used to merge neighbouring highlights) */
  seq?: number;
  /** Rendered-content key the seq belongs to (micro id + slide/full suffix) */
  group?: string;
  /** True when the highlight was made in the single-scroll (full) reader mode */
  fullMode?: boolean;
  /** Set for highlights saved from a quiz explanation */
  qId?: string;
  lessonId?: string;
  /** Nearest lesson heading above the highlighted text */
  heading?: string;
  /** Optional clinical quick-review tags attached in Bank */
  tags?: VaultTagKey[];
  savedAt?: number;
}

export interface SummaryTable {
  title?: string;
  headers?: string[];
  rows?: string[][];
}

export interface SavedQuestion {
  q_id: string;
  courseId: string;
  courseTitle?: string;
  chapterId?: string;
  chapter_id?: string;
  lessonId?: string;
  lesson_id?: string;
  stem: string;
  stem_image?: string;
  stem_image_alt?: string;
  image?: string;
  image_url?: string;
  images?: Array<string | { url?: string }>;
  options: string[];
  correct_index: number;
  explanation_fa?: string;
  explanation_core?: string;
  option_notes?: string[];
  summary_table?: SummaryTable | null;
  source_exam?: string;
  exam_label?: string;
  savedAt?: number;
}

export interface QuizStat {
  ok: number;
  err: number;
  lastAt: number;
}

export interface QuizAnswer {
  selectedIndex?: number;
  choice?: number;
  pick?: number;
  isCorrect?: boolean;
  correct?: boolean;
  correctEver?: boolean;
  answeredAt?: number;
  [k: string]: unknown;
}

export interface QuizProgressEntry {
  lastIndex: number;
  round: number;
  seenIds: string[];
  updatedAt: number;
}

export interface Profile {
  code: string;
  displayName: string;
  /** Local-only PBKDF2 hash cache for offline login; stripped on Supabase upload and JSON backup export. */
  pwHash: string;
  /** Local-only random salt for `pwHash`. */
  pwSalt: string;
  resetEpoch: number;
  puzzles: number;
  completed: Record<string, boolean | number>;
  bookmarks: Record<string, boolean>;
  deletedBookmarks?: Record<string, number>;
  notes: Record<string, string>;
  savedChunks: Record<string, SavedChunk>;
  deletedChunks: Record<string, number>;
  savedQuestions: Record<string, SavedQuestion>;
  deletedQuestions: Record<string, number>;
  quizAnswers: Record<string, QuizAnswer>;
  quizStats: Record<string, QuizStat>;
  quizProgress: Record<string, QuizProgressEntry>;
  dailyLog: Record<string, DailyLogEntry>;
  slideProgress: Record<string, number>;
  totalMinutes: number;
  lastPosition: LastPosition | null;
  streak: StreakInfo;
  uiFlags?: Record<string, boolean | number>;
  updatedAt: string;
}

export interface CourseCatalogItem {
  id: string;
  qPrefix: string;
  titleFa: string;
  titleEn: string;
  art: string;
  indexUrl: string;
  chartIndexUrl: string;
  questionsUrl: string;
  chapterUrl: (unitId: string) => string;
  accent: string;
}

export interface PracticeResource {
  id: string;
  titleFa: string;
  titleEn: string;
  art: string;
  indexUrl: string;
  chapterUrl: (chId: string) => string;
  accent: string;
}

export interface BookMicroTitle {
  id: string;
  title: string;
  read_minutes?: number;
  word_count?: number;
}

export interface BookChapterMeta {
  id: string;
  number: number;
  title: string;
  title_fa?: string;
  micro_titles: BookMicroTitle[];
  micro_count?: number;
  word_count?: number;
}

export interface BookPart {
  id: string;
  title: string;
  title_fa?: string;
  chapters: BookChapterMeta[];
}

export interface BookIndex {
  id?: string;
  title?: string;
  title_fa?: string;
  parts: BookPart[];
  total_chapters?: number;
  total_micros?: number;
}

export interface MicroLesson {
  id: string;
  raw_lesson_id?: string;
  index?: number;
  title: string;
  markdown: string;
  word_count?: number;
  read_minutes?: number;
}

export interface ReferenceItem {
  id?: string | number;
  text?: string;
  title?: string;
  citation?: string;
  authors?: string;
  year?: string | number;
  source?: string;
  url?: string;
}

export interface ActiveChapter {
  id: string;
  sourceType?: "mcgee" | "course";
  bookId?: string;
  courseId?: string;
  courseTitle?: string;
  lessonMode?: LessonMode;
  unit_id?: string;
  part_id?: string;
  part_title_fa?: string;
  number?: number;
  title: string;
  title_fa?: string;
  lang?: string;
  question_count?: number;
  micro_lessons: MicroLesson[];
  references?: (ReferenceItem | string)[];
  references_md?: string;
}

export interface CourseUnitData {
  unit_id: string;
  number?: number;
  title_fa: string;
  question_count?: number;
  comprehensive_lessons?: Array<{
    lesson_id: string;
    index?: number;
    title: string;
    markdown: string;
    word_count?: number;
  }>;
  micro_lessons?: Array<{
    lesson_id: string;
    index?: number;
    title: string;
    markdown: string;
    word_count?: number;
  }>;
}

export interface CourseChapterMeta {
  unit_id: string;
  id?: string;
  chapter_id?: string;
  number?: number;
  title?: string;
  title_fa: string;
  comprehensive_count?: number;
  micro_count?: number;
  lesson_count?: number;
  question_count?: number;
  questions_count?: number;
  comprehensive_lessons?: Array<{ lesson_id: string; title: string; word_count?: number }>;
  micro_lessons?: Array<{ lesson_id: string; title: string; word_count?: number }>;
  has_comprehensive?: boolean;
  has_micro?: boolean;
}

export interface CourseIndex {
  course_id?: string;
  title_fa?: string;
  title_en?: string;
  chapters: CourseChapterMeta[];
  total_questions?: number;
}

export interface Question {
  q_id: string;
  chapter_id?: string;
  unit_id?: string;
  lesson_id?: string;
  pedagogical_order?: number;
  stem: string;
  stem_image?: string;
  stem_image_alt?: string;
  image?: string;
  image_url?: string;
  images?: Array<string | { url?: string }>;
  options: string[];
  correct_index: number;
  explanation_core?: string;
  option_notes?: string[];
  explanation_fa?: string;
  explanation_schema_status?: string;
  summary_table?: SummaryTable | null;
  source_exam?: string;
  exam_label?: string;
  exam_type?: string;
  exam_year?: number | string;
  year?: number | string;
  difficulty?: string;
  topic_tags?: string[];
  reference_mismatch?: boolean | string;
  reference_status?: string;
  reference_mismatch_note?: string;
  reference_verified?: boolean;
  outdated_warning?: string;
  mismatch_note?: string;
  needs_authoritative_recheck?: boolean;
  key_verified_against?: string;
  key_quote?: string;
  review_note?: string;
  source_note?: string;
  [k: string]: unknown;
}

export interface QuestionsPack {
  course_id?: string;
  chapter_id?: string;
  group?: string;
  page?: number;
  questions: Question[];
}

export interface ChartIndex {
  course_id?: string;
  total?: number;
  chapters?: Array<{
    unit_id: string;
    title_fa: string;
    count: number;
    years?: Record<string, number>;
    lessons?: Array<{ lesson_id: string; title: string; count: number; years?: Record<string, number> }>;
  }>;
  lessons?: Record<string, Array<[string, number, string]>>;
  rows?: unknown[];
  questions?: unknown[];
  [k: string]: unknown;
}

export type ExamRowTuple = [string, number, ...unknown[]];
export type ExamPeriodTuple = [string, string, number?];

export interface ExamGroupIndex {
  total?: number;
  count?: number;
  rows?: ExamRowTuple[];
  periods?: Array<ExamPeriodTuple | { key: string; label: string; count?: number; sortVal?: number; isOther?: boolean }>;
  [k: string]: unknown;
}

export interface ExamIndex {
  course_id?: string;
  pageSize?: number;
  res?: ExamGroupIndex;
  pre?: ExamGroupIndex;
  [k: string]: unknown;
}

export interface MicroLookupEntry {
  bookId?: string;
  chId: string;
  chTitle: string;
  chNum: number;
  microTitle: string;
  readMinutes?: number;
  partId: string;
  partTitle: string;
}

export interface JumpHint {
  mode?: "quiz" | "search";
  query: string;
  optPhrases?: string[];
  tagPhrases?: string[];
  primaryPhrases?: string[];
  stemTokens?: string[];
  expTokens?: string[];
  ts?: number;
}

export interface SyncMeta {
  state: SyncState;
  lastKnownRemoteUpdatedAt: string;
  lastSyncedAt: string;
  pushDirty: boolean;
  retryInSec: number;
  isOffline: boolean;
  needsReauth?: boolean;
  lastError?: string;
}

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export interface SupabaseConfig {
  enabled: boolean;
  url: string;
  anonKey: string;
}

export interface ToastItem {
  id: number;
  msg: string;
  durationMs: number;
  onUndo?: () => void;
}

export interface ActiveNoteTarget {
  key: string;
  subtitle: string;
  initialText: string;
}

export interface QChartTarget {
  kind: "course" | "chapter";
  courseId: string;
  chapterId?: string;
  title?: string;
}

export interface OfflineManifestItem {
  url: string;
  size: number;
  hash: string;
}

export interface OfflineManifest {
  version: string;
  generatedAt: string;
  dataBytes: number;
  imagesBytes: number;
  data: OfflineManifestItem[];
  images: OfflineManifestItem[];
  quizImages: string[];
  lessonImages: string[];
}

export interface AppState {
  index: BookIndex | null;
  chapterCache: Map<string, ActiveChapter>;
  microLookup: Map<string, MicroLookupEntry>;
  bookIndexCache: Map<string, BookIndex>;
  bookChapterCache: Map<string, ActiveChapter>;
  bookMicroLookup: Map<string, MicroLookupEntry>;
  courseIndexCache: Map<string, CourseIndex>;
  courseChartIndexCache: Map<string, ChartIndex>;
  courseExamIndexCache: Map<string, ExamIndex>;
  courseExamPageCache: Map<string, QuestionsPack>;
  courseExamQuestionCache: Map<string, Question>;
  courseChapterCache: Map<string, CourseUnitData>;
  courseChapterQuestionsCache: Map<string, QuestionsPack>;
  courseQuestionsCache: Map<string, QuestionsPack>;
  isAuthenticated: boolean;
  userCode: string;
  authMode: AuthMode;
  authError: string;
  authDraftUser: string;
  profile: Profile | null;
  view: AppView;
  selectedCourseId: string | null;
  expandedUnitId: string | null;
  selectedQuizCourseId: string | null;
  quizMode: QuizMode | null;
  quizExamGroup: QuizExamGroup | null;
  quizExamPeriod: string;
  quizChapterId: string | null;
  quizLessonId: string | null;
  quizMixedIds: string[];
  quizIndex: number;
  quizPaletteOpen: boolean;
  quizPeriodOpen: boolean;
  quizPalettePage: number;
  quizShowMeta: boolean;
  quizCurrentPick: number | null;
  profileChartRange: ChartRange;
  profileChartMetric: ChartMetric;
  profileSelectedDay: string | null;
  dailyScoreGoal: number;
  dailyMinutesGoal: number;
  pendingSearchJump: JumpHint | null;
  pendingChunkJump: { ids: string[]; text: string; ts: number; triedSlides?: boolean; fullMode?: boolean } | null;
  quizReturn: { qId: string; optIdx: number; ts: number } | null;
  searchQuery: string;
  roadmapFilter: string;
  savedTab: SavedTab;
  savedCategory: SavedCategory | null;
  savedSearch: string;
  revealedSavedQs: Set<string>;
  openParts: Set<string>;
  openPartsInitialized: boolean;
  activeSourceType: SourceType;
  activeBookId: string;
  activeCourseId: string | null;
  activeLessonMode: LessonMode;
  activeChapter: ActiveChapter | null;
  activeMicroIndex: number;
  activeSlides: string[];
  activeSlideIndex: number;
  lastSlideDir: string;
  showFullMicro: boolean;
  mobileStepperOpen: boolean;
  bookSize: string;
  timerRunning: boolean;
  timerPausedByUser: boolean;
  timerSecondsBuf: number;
  timerInterval: ReturnType<typeof setInterval> | null;
}

export interface ModalState {
  noteTarget: ActiveNoteTarget | null;
  refsOpen: boolean;
  refsTitle: string;
  refsItems: (ReferenceItem | string)[];
  searchOpen: boolean;
  qchartTarget: QChartTarget | null;
  offlineOpen: boolean;
  lightboxSrc: string | null;
  lightboxAlt: string;
  screenLoaderMsg: string | null;
  updateAvailableVersion: string | null;
  updateApplying: boolean;
  siteGuideOpen: boolean;
}

declare global {
  interface Window {
    SH_SUPABASE_CONFIG?: { url?: string; anonKey?: string };
    SH_APP_CONFIG?: {
      versionUrl?: string;
      downloadUrl?: string;
      otaBaseUrl?: string;
      iranMirrorUrl?: string;
      apkManifestMirrors?: string[];
    };
  }
}
