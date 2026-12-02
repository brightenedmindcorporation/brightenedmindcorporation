import "server-only";
import type { LevelCurriculum } from "./types";
import { englishLevel1 } from "./english/level1";
import { englishLevel2 } from "./english/level2";
import { englishLevel3 } from "./english/level3";
import { frenchLevel1 } from "./french/level1";
import { frenchLevel2 } from "./french/level2";
import { frenchLevel3 } from "./french/level3";
import { swahiliLevel1 } from "./swahili/level1";
import { swahiliLevel2 } from "./swahili/level2";
import { swahiliLevel3 } from "./swahili/level3";
import { spanishLevel1 } from "./spanish/level1";
import { spanishLevel2 } from "./spanish/level2";
import { spanishLevel3 } from "./spanish/level3";
import { portugueseLevel1 } from "./portuguese/level1";
import { portugueseLevel2 } from "./portuguese/level2";
import { portugueseLevel3 } from "./portuguese/level3";
import { chineseLevel1 } from "./chinese/level1";
import { chineseLevel2 } from "./chinese/level2";
import { chineseLevel3 } from "./chinese/level3";
import { bureautiqueLevel1 } from "./bureautique/level1";
import { bureautiqueLevel2 } from "./bureautique/level2";
import { bureautiqueLevel3 } from "./bureautique/level3";
import { logicielsLevel1 } from "./logiciels/level1";
import { logicielsLevel2 } from "./logiciels/level2";
import { logicielsLevel3 } from "./logiciels/level3";
import { visuelLevel1 } from "./visuel/level1";
import { visuelLevel2 } from "./visuel/level2";
import { visuelLevel3 } from "./visuel/level3";
import { domesticaLevel1 } from "./domestica/level1";
import { AVAILABLE_LEVELS } from "./index";

// THE LESSONS. Only the server imports this file: it must never be imported by a page or a component that runs
// in the browser (everything those import is sent to every visitor, signed in or not).
// Add new entries here as more languages/levels are authored.
// Each entry's key is `${langSlug}-${level}`.
const registry: Record<string, LevelCurriculum> = {
  "english-1": englishLevel1,
  "english-2": englishLevel2,
  "english-3": englishLevel3,
  "french-1": frenchLevel1,
  "french-2": frenchLevel2,
  "french-3": frenchLevel3,
  "swahili-1": swahiliLevel1,
  "swahili-2": swahiliLevel2,
  "swahili-3": swahiliLevel3,
  "spanish-1": spanishLevel1,
  "spanish-2": spanishLevel2,
  "spanish-3": spanishLevel3,
  "portuguese-1": portugueseLevel1,
  "portuguese-2": portugueseLevel2,
  "portuguese-3": portugueseLevel3,
  "chinese-1": chineseLevel1,
  "chinese-2": chineseLevel2,
  "chinese-3": chineseLevel3,
  "bureautique-1": bureautiqueLevel1,
  "bureautique-2": bureautiqueLevel2,
  "bureautique-3": bureautiqueLevel3,
  "logiciels-1": logicielsLevel1,
  "logiciels-2": logicielsLevel2,
  "logiciels-3": logicielsLevel3,
  "visuel-1": visuelLevel1,
  "visuel-2": visuelLevel2,
  "visuel-3": visuelLevel3,
  "domestica-1": domesticaLevel1,
};

export function getLevelCurriculum(langSlug: string, level: number): LevelCurriculum | null {
  return registry[`${langSlug}-${level}`] ?? null;
}

export function getLesson(langSlug: string, level: number, lessonId: number) {
  const curriculum = getLevelCurriculum(langSlug, level);
  return curriculum?.lessons.find((l) => l.id === lessonId) ?? null;
}

export function getQuiz(langSlug: string, level: number, lessonId: number) {
  const curriculum = getLevelCurriculum(langSlug, level);
  return curriculum?.quizzes.find((q) => q.lessonId === lessonId) ?? null;
}

// Keeps the public list of levels (./index.ts) honest: a level added here but not there would be invisible.
if (process.env.NODE_ENV !== "production") {
  const real = Object.keys(registry).sort().join(",");
  const declared = Object.entries(AVAILABLE_LEVELS).flatMap(([slug, levels]) => levels.map((l) => `${slug}-${l}`)).sort().join(",");
  if (real !== declared) console.error("[curriculum] AVAILABLE_LEVELS (content/curriculum/index.ts) does not match the registry:", { real, declared });
}
