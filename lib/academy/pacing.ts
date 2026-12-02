// Lesson pacing, usable on both sides (no browser or server API).
//
// A student picks a 3-day or 5-day/week study track at registration. The 5-day (intensive) track unlocks a new
// chapter every calendar day; the 3-day (standard) track one every 2 calendar days. A chapter opens once the quiz
// of the one before it is passed AND the waiting days have gone by. Once open it stays open: missing a day never
// locks a student out. The administration or a teacher can also open a lesson by hand.

const DAY = 86_400_000;
const HOUR = 3_600_000;

export function getCooldownDays(studyDays?: number): number {
  return studyDays === 5 ? 1 : 2;
}

/** The calendar day (counted from the epoch) of a moment, in a time zone `offsetHours` ahead of UTC. */
const dayNumber = (ms: number, offsetHours: number) => Math.floor((ms + offsetHours * HOUR) / DAY);

/** What the server keeps in a student's progress for one level (only the fields the pacing needs). */
export interface PacingProgress {
  completedQuizzes?: unknown[];
  completedAt?: Record<string, string>;
  unlockedLessons?: unknown[];
}

/**
 * The lessons (and therefore the quizzes) a student may open now. Same rule as the lesson pages: lesson 1 is always
 * open; lesson N opens when the quiz of N-1 is passed and the waiting days since then are over, or when it was
 * opened by hand. Days are counted in Lubumbashi time (UTC+2) for the day the quiz was passed; "today" is counted
 * one hour ahead of it (UTC+3, East Africa), so a student whose device clock says "open" is never turned away by a
 * few minutes of difference, while the next lesson is never shown more than an hour early.
 */
export function unlockedLessonIds(progress: PacingProgress | undefined | null, studyDays: number | undefined, lessonIds: number[], nowMs: number = Date.now()): Set<number> {
  const done = new Set((progress?.completedQuizzes ?? []).map(Number));
  const opened = new Set((progress?.unlockedLessons ?? []).map(Number));
  const today = dayNumber(nowMs, 3);
  const open = new Set<number>();
  for (const id of lessonIds) {
    if (id === 1 || opened.has(id)) {
      open.add(id);
      continue;
    }
    if (!done.has(id - 1)) continue;
    const at = progress?.completedAt?.[String(id - 1)];
    const ms = at ? Date.parse(at) : NaN;
    if (!Number.isFinite(ms)) continue;
    if (today >= dayNumber(ms, 2) + getCooldownDays(studyDays)) open.add(id);
  }
  return open;
}

/**
 * The level's final quiz is open when every lesson is behind the student: its quiz passed, or the lesson was opened
 * by hand further on (everything before a lesson the administration opened counts as done).
 */
export function finalQuizOpen(progress: PacingProgress | undefined | null, totalLessons: number): boolean {
  if (totalLessons <= 0) return false;
  const reached = Math.max(0, ...(progress?.unlockedLessons ?? []).map(Number));
  const behind = new Set<number>((progress?.completedQuizzes ?? []).map(Number));
  for (let i = 1; i < reached; i++) behind.add(i);
  return Array.from(behind).filter((id) => id <= totalLessons).length >= totalLessons;
}
