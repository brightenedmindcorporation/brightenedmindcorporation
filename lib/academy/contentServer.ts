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
import type { Lesson, LevelCurriculum, QuizQuestion } from "@/content/curriculum/types";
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

/** What a student may open now: the lessons (and so their quizzes) and, when every lesson is behind them, the final quiz. */
export interface LevelScope {
  lessons: Set<number>;
  final: boolean;
}

const fullPayloads = new Map<string, LevelPayload>();
const fullJson = new Map<string, string>();

/** The whole level (what the administration and the teachers receive), built once and kept. */
function fullPayload(langSlug: string, level: number): LevelPayload | null {
  const key = `${langSlug}-${level}`;
  const hit = fullPayloads.get(key);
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
  fullPayloads.set(key, payload);
  return payload;
}

/** A lesson that is not open yet: its title and nothing else (the level page still lists it, with its padlock). */
const lockedLesson = (l: Lesson): Lesson => ({
  id: l.id,
  title: l.title,
  subtitle: l.subtitle,
  sections: [],
  speakText: "",
  videoTopic: "",
  readingTitle: "",
  reading: [],
  readingSpeakText: "",
  exercises: [],
  speakingTopic: "",
  locked: true,
});

/** The level as a student at this point of their course may see it: what is not open yet is not sent at all. */
function restrict(langSlug: string, full: LevelPayload, scope: LevelScope): LevelPayload {
  const c = full.curriculum;
  const curriculum: LevelCurriculum = {
    ...c,
    lessons: c.lessons.map((l) => (scope.lessons.has(l.id) ? l : lockedLesson(l))),
    quizzes: c.quizzes.map((q) => (scope.lessons.has(q.lessonId) ? q : { ...q, questions: [], locked: true })),
    finalQuiz: scope.final ? c.finalQuiz : { ...c.finalQuiz, questions: [], locked: true },
  };
  const dialogues = Object.fromEntries(Object.entries(full.dialogues).filter(([k]) => (k === "final" ? scope.final : scope.lessons.has(Number(k)))));
  return { curriculum, fr: frenchLines(langSlug, curriculum), dialogues, vocab: vocabularyHelp(langSlug, curriculum) };
}

/**
 * The payload of a level as JSON. Without a scope: the whole level (administration, teachers). With one: only what
 * that student has already opened (the rest of the level arrives as bare titles).
 */
export function levelPayloadJson(langSlug: string, level: number, scope?: LevelScope): string | null {
  const full = fullPayload(langSlug, level);
  if (!full) return null;
  if (scope) return JSON.stringify(restrict(langSlug, full, scope));
  const key = `${langSlug}-${level}`;
  let json = fullJson.get(key);
  if (!json) {
    json = JSON.stringify(full);
    fullJson.set(key, json);
  }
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
