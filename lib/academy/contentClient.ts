"use client";

// How the pages get the lessons now: from the server, one level at a time, after sign-in (/api/academy/content).
// Nothing of the lessons is part of the pages themselves any more, so a visitor who is not a student of the
// program cannot download them, and the correct answers of the quizzes are not in the browser at all.

import { useEffect, useState } from "react";
import { onAuthStateChanged } from "firebase/auth";
import { auth } from "@/lib/firebase";
import type { LevelCurriculum } from "@/content/curriculum/types";
import type { Dialogue } from "@/content/dialogues/types";
import type { VerbReference } from "@/content/verbs";

interface LevelPayload {
  curriculum: LevelCurriculum;
  fr: Record<string, string>;
  dialogues: Record<string, Dialogue>;
  vocab: { phonetics: Record<string, string>; pinyin: Record<string, string>; meanings: Record<string, string> };
}

export class ContentError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

/** The signed-in user's token, once the sign-in service has restored the session (null when nobody is signed in). */
async function currentToken(): Promise<string | null> {
  if (auth.currentUser) return auth.currentUser.getIdToken();
  const user = await new Promise<import("firebase/auth").User | null>((resolve) => {
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      unsubscribe();
      resolve(u);
    });
  });
  return user ? user.getIdToken() : null;
}

async function api(url: string, init: RequestInit = {}) {
  const token = await currentToken();
  const response = await fetch(url, { ...init, cache: "no-store", headers: { ...(init.headers || {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new ContentError(data.error || "Impossible de charger le cours.", response.status);
  return data;
}

// What a student receives depends on how far they are (a lesson opens when its day comes, a quiz passed opens the next
// one), so a level is only remembered for a minute and is forgotten as soon as a quiz has been handed in.
const LEVEL_TTL_MS = 60_000;
const levels = new Map<string, { at: number; promise: Promise<LevelPayload> }>();
const translations = new Map<string, Record<string, string>>();
const conversations = new Map<string, Dialogue>();
const phonetics = new Map<string, Record<string, string>>();
const pinyinOf: Record<string, string> = {};
const meaningOf: Record<string, string> = {};

/** Loads (once per visit) the lessons of a level and remembers their translations and conversations. */
export function loadLevel(langSlug: string, level: number): Promise<LevelPayload> {
  const key = `${langSlug}-${level}`;
  const cached = levels.get(key);
  let pending = cached && Date.now() - cached.at < LEVEL_TTL_MS ? cached.promise : undefined;
  if (!pending) {
    pending = api(`/api/academy/content/level?lang=${encodeURIComponent(langSlug)}&level=${level}`).then((payload: LevelPayload) => {
      translations.set(langSlug, { ...(translations.get(langSlug) ?? {}), ...payload.fr });
      for (const [k, d] of Object.entries(payload.dialogues)) conversations.set(`${key}-${k}`, d);
      phonetics.set(langSlug, { ...(phonetics.get(langSlug) ?? {}), ...payload.vocab.phonetics });
      Object.assign(pinyinOf, payload.vocab.pinyin);
      Object.assign(meaningOf, payload.vocab.meanings);
      return payload;
    });
    // A refusal or a network failure must not stick: the next visit tries again.
    pending.catch(() => levels.delete(key));
    levels.set(key, { at: Date.now(), promise: pending });
  }
  return pending;
}

/** The lessons of a level for a page: `loading` until they arrive, `error` when the server refuses (not enrolled, level closed…). */
export function useLevel(langSlug: string | undefined, level: number) {
  const key = `${langSlug}-${level}`;
  const [state, setState] = useState<{ key: string; curriculum: LevelCurriculum | null; error: string; status: number } | null>(null);

  useEffect(() => {
    if (!langSlug) return;
    let alive = true;
    loadLevel(langSlug, level)
      .then((payload) => alive && setState({ key, curriculum: payload.curriculum, error: "", status: 200 }))
      .catch((error: ContentError) => alive && setState({ key, curriculum: null, error: error.message, status: error.status ?? 0 }));
    return () => {
      alive = false;
    };
  }, [langSlug, level, key]);

  const current = state && state.key === key ? state : null;
  return { curriculum: current?.curriculum ?? null, loading: !current && Boolean(langSlug), error: current?.error ?? "", status: current?.status ?? 0 };
}

export interface OutlineLevel {
  langCode: string;
  levelTitle: string;
  levelSubtitle: string;
  lessonCount: number;
}

const outlines = new Map<string, Promise<Record<string, OutlineLevel>>>();

/** The plan of a program (level titles and lesson counts): public, holds no lesson. */
export function fetchOutline(langSlug: string): Promise<Record<string, OutlineLevel>> {
  let pending = outlines.get(langSlug);
  if (!pending) {
    pending = fetch(`/api/academy/content/outline?lang=${encodeURIComponent(langSlug)}`)
      .then((r) => (r.ok ? r.json() : Promise.reject(new ContentError("Plan du cours indisponible.", r.status))))
      .then((data) => data.levels as Record<string, OutlineLevel>);
    pending.catch(() => outlines.delete(langSlug));
    outlines.set(langSlug, pending);
  }
  return pending;
}

/** Programs that have a "Verbes" reference page (the page itself is fetched from the server for students). */
const VERB_LANG_CODES = new Set(["EN", "FR", "ES", "PT", "SW", "ZH"]);
export const hasVerbReference = (langCode?: string) => VERB_LANG_CODES.has(langCode ?? "");

/** Languages whose lessons have French translations (shown under the lines; the voice always reads the language taught). */
const TRANSLATED = new Set(["english", "spanish", "portuguese", "swahili", "chinese"]);
export const hasFrenchTranslations = (langSlug: string) => TRANSLATED.has(langSlug);

/** French translation of a lesson line, once its level has been loaded. */
export const frenchFor = (langSlug: string, text: string): string | undefined => translations.get(langSlug)?.[text.trim()];

/** Pronunciation help of the vocabulary page, once its level has been loaded. */
export const phoneticFor = (langSlug: string, text: string): string | undefined => phonetics.get(langSlug)?.[text];
export const pinyinFor = (character: string): string | undefined => pinyinOf[character];
export const meaningFor = (character: string): string | undefined => meaningOf[character];

/** The conversation heard in a quiz, once its level has been loaded. */
export const getDialogue = (langSlug: string, level: number, key: number | "final"): Dialogue | null => conversations.get(`${langSlug}-${level}-${key}`) ?? null;

export async function fetchVerbReference(langSlug: string): Promise<VerbReference | null> {
  try {
    const data = await api(`/api/academy/content/verbs?lang=${encodeURIComponent(langSlug)}`);
    return data.reference ?? null;
  } catch (error) {
    if (error instanceof ContentError && error.status === 404) return null;
    throw error;
  }
}

export interface Correction {
  quiz: string[];
  dialogue: string[];
  first: boolean;
}

/** Hands in a quiz and gets the correct answers back (the first hand-in is the recorded one). Without answers: asks to see the correction again. */
export async function gradeQuiz(input: { lang: string; level: number; key: number | "final"; answers?: string[]; dialogueAnswers?: string[] }): Promise<Correction> {
  const correction: Correction = await api("/api/academy/content/grade", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(input) });
  // A quiz handed in may open the next lesson: the level is fetched again the next time a page needs it.
  if (input.answers) levels.clear();
  return correction;
}
