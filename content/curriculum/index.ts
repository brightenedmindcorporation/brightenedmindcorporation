// Public side of the curriculum: program names, languages and which levels exist. It holds NO lesson, quiz or
// translation, so it can safely be used by pages shown to anyone. The lessons are in ./registry.ts (server only)
// and reach signed-in students through /api/academy/content.

export const availableLanguages = [
  { slug: "english", label: "Anglais", code: "EN" },
  { slug: "french", label: "Français", code: "FR" },
  { slug: "swahili", label: "Swahili", code: "SW" },
  { slug: "spanish", label: "Espagnol", code: "ES" },
  { slug: "portuguese", label: "Portugais", code: "PT" },
  { slug: "chinese", label: "Chinois", code: "ZH" },
];

/**
 * Bureautique (Windows, Word, Excel, PowerPoint) is taught with the same engine as the languages (levels, lessons,
 * quizzes, marks out of 100, certificate) but is not a language: no audio, dictation or reading aloud.
 */
export const officeProgram = { slug: "bureautique", label: "Bureautique", code: "BUREAUTIQUE" };
/** The management software course (Dolibarr, Sage, Odoo, customs and audit tools). */
export const logicielsProgram = { slug: "logiciels", label: "Logiciels de gestion", code: "LOGICIELS" };
/** The visual and audiovisual course (Photoshop, Illustrator, video editing, live production). */
export const visuelProgram = { slug: "visuel", label: "Visuel & Audiovisuel", code: "VISUEL" };

/** Courses taught as text lessons with practical work (no audio, dictation or reading aloud). */
/** The short training for domestic staff (BM Domestica): one level. */
export const domesticaProgram = { slug: "domestica", label: "Formation BM Domestica", code: "DOMESTICA" };

export const officePrograms = [officeProgram, logicielsProgram, visuelProgram, domesticaProgram];

/** Everything that has lessons and quizzes: the languages and the office course. */
export const curriculumPrograms = [...availableLanguages, ...officePrograms];

/**
 * The levels each program offers. This list is public on purpose (the sign-up and administration screens need it);
 * the lessons themselves live in ./registry.ts, which only the server can load. A test at startup checks that
 * both stay in step.
 */
export const AVAILABLE_LEVELS: Record<string, number[]> = {
  english: [1, 2, 3],
  french: [1, 2, 3],
  swahili: [1, 2, 3],
  spanish: [1, 2, 3],
  portuguese: [1, 2, 3],
  chinese: [1, 2, 3],
  bureautique: [1, 2, 3],
  logiciels: [1, 2, 3],
  visuel: [1, 2, 3],
  domestica: [1],
};

/** The levels a program offers (a language or course with fewer than 3 levels stops earlier). */
export const programLevels = (slug?: string): number[] => (slug ? AVAILABLE_LEVELS[slug] ?? [] : []);
export const isLevelAvailable = (langSlug: string, level: number): boolean => programLevels(langSlug).includes(level);

export const isOfficeProgram = (slug?: string) => officePrograms.some((p) => p.slug === slug);
export const findProgramByCode = (code?: string) => curriculumPrograms.find((p) => p.code === code);
export const findProgramBySlug = (slug?: string) => curriculumPrograms.find((p) => p.slug === slug);
