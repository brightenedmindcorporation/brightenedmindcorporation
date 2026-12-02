import "server-only";
import { getLevelCurriculum } from "@/content/curriculum/registry";
import { getDialogue } from "@/content/dialogues";
import { frenchFor } from "@/content/translations";
import { getExerciseSentences } from "@/content/exercises";
import chineseChars from "@/content/vocabulary/chinese.json";
import chineseMeanings from "@/content/vocabulary/chinese-meanings.json";
import english from "@/content/vocabulary/english.json";
import french from "@/content/vocabulary/french.json";
import spanish from "@/content/vocabulary/spanish.json";
import portuguese from "@/content/vocabulary/portuguese.json";
import swahili from "@/content/vocabulary/swahili.json";
import { extractSpeechText } from "@/lib/academy/audioClips";
import type { LevelCurriculum, QuizQuestion } from "@/content/curriculum/types";
import type { Dialogue } from "@/content/dialogues/types";

/**
 * What a signed-in student receives for one level: the lessons, the quizzes WITHOUT their correct answers (the
 * server corrects), the heard conversations of the quizzes (also without answers) and the French translations of
 * the lesson lines. Built on the server, never part of the pages sent to visitors.
 */
export interface LevelPayload {
  curriculum: LevelCurriculum;
  /** Translation of each lesson line that has one (key: the exact line, or its spoken form). */
  fr: Record<string, string>;
  /** Conversations by quiz key ("3" for the quiz of lesson 3, "final"). */
  dialogues: Record<string, Dialogue>;
  /** Pronunciation help for the vocabulary page: phonetics by phrase, and for Chinese the pinyin and meaning of each character. */
  vocab: { phonetics: Record<string, string>; pinyin: Record<string, string>; meanings: Record<string, string> };
}

const hideAnswer = (q: QuizQuestion): QuizQuestion => ({ ...q, answer: "" });
const hideAnswers = (qs: QuizQuestion[]) => qs.map(hideAnswer);

function frenchLines(langSlug: string, curriculum: LevelCurriculum): Record<string, string> {
  const fr: Record<string, string> = {};
  const add = (text: unknown) => {
    if (typeof text !== "string" || !text.trim()) return;
    for (const candidate of [text, extractSpeechText(text)]) {
      const key = candidate.trim();
      if (!key || key in fr) continue;
      const found = frenchFor(langSlug, key);
      if (found) fr[key] = found;
    }
  };
  add(curriculum.levelTitle);
  add(curriculum.levelSubtitle);
  for (const lesson of curriculum.lessons) {
    add(lesson.title);
    add(lesson.subtitle);
    add(lesson.readingTitle);
    add(lesson.speakingTopic);
    for (const section of lesson.sections) {
      add(section.heading);
      section.body.forEach(add);
    }
    lesson.reading.forEach(add);
    lesson.exercises.forEach(add);
  }
  return fr;
}

const PHONETICS: Record<string, Record<string, string>> = { english, french, spanish, portuguese, swahili };
const CJK = /[\u3400-\u9fff]/;

function vocabularyHelp(langSlug: string, curriculum: LevelCurriculum): LevelPayload["vocab"] {
  const vocab: LevelPayload["vocab"] = { phonetics: {}, pinyin: {}, meanings: {} };
  const dictionary = PHONETICS[langSlug] ?? {};
  const pinyin = chineseChars as Record<string, string>;
  const meanings = chineseMeanings as Record<string, string>;
  for (const lesson of curriculum.lessons) {
    for (const line of [...lesson.sections.flatMap((s) => s.body), ...lesson.reading]) {
      const text = extractSpeechText(line).trim();
      if (dictionary[text]) vocab.phonetics[text] = dictionary[text];
      if (langSlug === "chinese") {
        for (const ch of Array.from(line)) {
          if (!CJK.test(ch)) continue;
          if (pinyin[ch]) vocab.pinyin[ch] = pinyin[ch];
          if (meanings[ch]) vocab.meanings[ch] = meanings[ch];
        }
      }
    }
  }
  return vocab;
}

const cache = new Map<string, string>();

/** The payload for a level, serialised once and kept (the lessons never change while the server runs). */
export function levelPayloadJson(langSlug: string, level: number): string | null {
  const key = `${langSlug}-${level}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const curriculum = getLevelCurriculum(langSlug, level);
  if (!curriculum) return null;

  const dialogues: Record<string, Dialogue> = {};
  const keys: Array<number | "final"> = [...curriculum.quizzes.map((q) => q.lessonId), "final"];
  for (const k of keys) {
    const d = getDialogue(langSlug, level, k);
    if (d) dialogues[String(k)] = { ...d, questions: hideAnswers(d.questions) };
  }

  const payload: LevelPayload = {
    curriculum: {
      ...curriculum,
      lessons: curriculum.lessons.map((lesson) => {
        const own = getExerciseSentences(langSlug, level, lesson.id);
        return own ? { ...lesson, exerciseSentences: own } : lesson;
      }),
      quizzes: curriculum.quizzes.map((q) => ({ ...q, questions: hideAnswers(q.questions) })),
      finalQuiz: { ...curriculum.finalQuiz, questions: hideAnswers(curriculum.finalQuiz.questions) },
    },
    fr: frenchLines(langSlug, curriculum),
    dialogues,
    vocab: vocabularyHelp(langSlug, curriculum),
  };
  const json = JSON.stringify(payload);
  cache.set(key, json);
  return json;
}

export interface GradeResult {
  /** Correct answer of each question of the quiz, in order. */
  quiz: string[];
  /** Correct answer of each question of the conversation, in order (empty when there is none). */
  dialogue: string[];
}

/** The correct answers of a quiz ("final" or a lesson id) and of its conversation. */
export function correctAnswers(langSlug: string, level: number, key: number | "final"): GradeResult | null {
  const curriculum = getLevelCurriculum(langSlug, level);
  if (!curriculum) return null;
  const quiz = key === "final" ? curriculum.finalQuiz : curriculum.quizzes.find((q) => q.lessonId === key);
  if (!quiz) return null;
  return {
    quiz: quiz.questions.map((q) => q.answer),
    dialogue: (getDialogue(langSlug, level, key)?.questions ?? []).map((q) => q.answer),
  };
}
