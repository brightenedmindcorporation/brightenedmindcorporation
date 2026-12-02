import type { LevelCurriculum } from "@/content/curriculum/types";
import { userScope } from "@/lib/academy/userScope";
import { getDialogue } from "@/lib/academy/contentClient";
import { quizWritingCore, quizReadingCore } from "./quizExtrasCore";
import type { QuizWriting, QuizParts } from "@/components/academy/QuizEngine";
import type { QuizReading } from "@/components/academy/QuizReadingStep";

/** The written step of a quiz (the conversation comes from the level loaded in the browser). */
export const quizWriting = (langSlug: string, curriculum: LevelCurriculum, key: number | "final"): QuizWriting | undefined => quizWritingCore(langSlug, curriculum, key, getDialogue);

/** The reading-aloud part of a quiz. */
export const quizReading = (langSlug: string, curriculum: LevelCurriculum, key: number | "final"): QuizReading | undefined => quizReadingCore(langSlug, curriculum, key, getDialogue);

/** Keeps the student's written answer and conversation result on this device. */
export function saveQuizParts(langSlug: string, level: number, key: number | "final", parts: QuizParts) {
  try {
    localStorage.setItem(`bm-quizparts:${userScope()}:${langSlug}:${level}:${key}`, JSON.stringify({ ...parts, at: new Date().toISOString() }));
  } catch {
    // storage unavailable: the quiz result itself is still recorded
  }
}
