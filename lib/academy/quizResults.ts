import "server-only";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase-admin";
import { getLevelCurriculum } from "@/content/curriculum/registry";
import { findProgramBySlug } from "@/content/curriculum";
import { getDialogue } from "@/content/dialogues";
import { quizReadingCore, quizWritingCore } from "@/lib/academy/quizExtrasCore";
import { computeQuizMark, passesQuiz, type QuizPartsRecord } from "@/lib/academy/quizScoring";
import { sendLevelInvitation } from "@/lib/academy/levelInvite";

// THE RESULTS OF THE QUIZZES ARE DECIDED HERE, never by the student's device. The correction (the correct
// answers never leave the server before the hand-in) computes the mark and writes it in the progress record;
// /api/academy/progress/sync no longer accepts scores or "passed" flags from a browser.

export interface AttemptResult {
  /** Right answers of the main questions. */
  right: number;
  total: number;
  /** What the quiz held and how the student did on the parts the server can correct (same shape the browser used). */
  parts: QuizPartsRecord;
  /** General mark out of 100 on the parts corrected so far (the written part waits for the teacher). */
  percent: number | null;
  passed: boolean;
}

/** Corrects a hand-in. The parts a quiz has (conversation, reading aloud, writing) come from the lesson, not from the student. */
export function evaluateAttempt(langSlug: string, level: number, key: number | "final", answers: string[] | null, dialogueAnswers: string[] | null): AttemptResult | null {
  const curriculum = getLevelCurriculum(langSlug, level);
  if (!curriculum) return null;
  const quiz = key === "final" ? curriculum.finalQuiz : curriculum.quizzes.find((q) => q.lessonId === key);
  if (!quiz) return null;

  const total = quiz.questions.length;
  const right = quiz.questions.filter((q, i) => (answers?.[i] ?? "") === q.answer).length;

  const dialogue = getDialogue(langSlug, level, key);
  const listen: [number, number] | undefined = dialogue
    ? [dialogue.questions.filter((q, i) => (dialogueAnswers?.[i] ?? "") === q.answer).length, dialogue.questions.length]
    : undefined;
  const hasReading = Boolean(quizReadingCore(langSlug, curriculum, key, getDialogue));
  const hasWriting = Boolean(quizWritingCore(langSlug, curriculum, key, getDialogue));

  const parts: QuizPartsRecord = {
    quiz: [right, total],
    ...(listen ? { listen } : {}),
    ...(hasReading ? { readPending: true } : {}),
    ...(hasWriting ? { write: true } : {}),
  };
  const mark = computeQuizMark({ parts, rawScore: right, rawTotal: total });
  return { right, total, parts, percent: mark.percent, passed: passesQuiz(mark.percent) };
}

const progressRef = (uid: string, langCode: string, level: number) => getAdminDb().collection("progress").doc(`${uid}_${langCode}_${level}`);

/** Whether the server already holds a result for this quiz (the first hand-in is the one that counts). */
export async function hasRecordedResult(uid: string, langSlug: string, level: number, key: number | "final"): Promise<boolean> {
  const program = findProgramBySlug(langSlug);
  if (!program) return false;
  const existing = (await progressRef(uid, program.code, level).get()).data() || {};
  return key === "final" ? typeof existing.finalQuizScore === "number" : typeof existing.quizScores?.[String(key)] === "number";
}

/**
 * Writes the result of a first hand-in into the student's progress record. Returns false (and writes nothing)
 * when a result already exists: a later hand-in is practice, and a mark set by the administration is never replaced.
 */
export async function recordFirstAttempt(uid: string, langSlug: string, level: number, key: number | "final", result: AttemptResult, answers: string[], dialogueAnswers: string[]): Promise<boolean> {
  const program = findProgramBySlug(langSlug);
  if (!program) return false;
  if (await hasRecordedResult(uid, langSlug, level, key)) return false;

  const now = new Date().toISOString();
  const ref = progressRef(uid, program.code, level);
  const k = String(key);
  if (key === "final") {
    await ref.set({ uid, langCode: program.code, level, finalQuizScore: result.right, finalQuizPassed: result.passed, quizParts: { final: result.parts }, updatedAt: now }, { merge: true });
  } else {
    await ref.set(
      {
        uid,
        langCode: program.code,
        level,
        quizScores: { [k]: result.right },
        quizParts: { [k]: result.parts },
        ...(result.passed ? { completedQuizzes: FieldValue.arrayUnion(key), completedAt: { [k]: now } } : {}),
        updatedAt: now,
      },
      { merge: true }
    );
  }

  // A record of what was handed in (the answers), for the administration to look at when a mark is questioned.
  await getAdminDb()
    .collection("quizAttempts")
    .doc(`${uid}_${langSlug}_${level}_${k}`)
    .set({ uid, lang: langSlug, level, key: k, answers, dialogueAnswers, score: result.right, total: result.total, percent: result.percent, passed: result.passed, at: now })
    .catch((error) => console.error("Quiz attempt log failed (non-fatal):", error));

  // Passing a level's final quiz invites the student to the next level (once).
  if (key === "final" && result.passed) {
    try {
      await sendLevelInvitation(uid, program.code, level);
    } catch (error) {
      console.error("Level invitation failed (non-fatal):", error);
    }
  }
  return true;
}

/** True when the server's own record says this student passed the level's final quiz (what a certificate requires). */
export async function hasPassedFinal(uid: string, langCode: string, level: number): Promise<boolean> {
  const existing = (await progressRef(uid, langCode, level).get()).data() || {};
  return existing.finalQuizPassed === true;
}
