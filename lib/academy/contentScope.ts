import "server-only";
import { getAdminDb } from "@/lib/firebase-admin";
import { findProgramBySlug } from "@/content/curriculum";
import { getLevelCurriculum } from "@/content/curriculum/registry";
import { finalQuizOpen, unlockedLessonIds } from "@/lib/academy/pacing";
import type { LevelScope } from "@/lib/academy/contentServer";

/**
 * What a student has opened in a level, from the server's own record of their progress (never from their device):
 * lesson 1; the next lesson once the quiz before it is passed and the waiting days of their study track are over;
 * the lessons the administration opened by hand; the final quiz once every lesson is behind them.
 */
export async function studentScope(uid: string, langSlug: string, level: number, studyDays: number | undefined): Promise<LevelScope | null> {
  const program = findProgramBySlug(langSlug);
  const curriculum = getLevelCurriculum(langSlug, level);
  if (!program || !curriculum) return null;
  const progress = (await getAdminDb().collection("progress").doc(`${uid}_${program.code}_${level}`).get()).data();
  const ids = curriculum.lessons.map((l) => l.id);
  return { lessons: unlockedLessonIds(progress, studyDays, ids), final: finalQuizOpen(progress, ids.length) };
}
