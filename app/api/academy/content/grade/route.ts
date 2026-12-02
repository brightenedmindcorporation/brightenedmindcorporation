import { rateLimited, tooManyRequests } from "@/lib/rateLimit";
import { isAdminConfigured, getAdminDb } from "@/lib/firebase-admin";
import { accessError, privateJson, requireContentAccess } from "@/lib/academy/contentAccess";
import { correctAnswers } from "@/lib/academy/contentServer";

export const dynamic = "force-dynamic";

/**
 * POST { lang, level, key, answers?, dialogueAnswers? } — the correct answers of a quiz, given once the student has
 * handed in their own: they are not part of the quiz sent to the browser any more, so reading the page's code
 * no longer reveals them.
 *
 * The first hand-in of a quiz is the one that counts (the others are practice): it is recorded here, with the
 * answers given. A request without answers ("show me the correction again") is only answered when that first
 * hand-in already exists.
 */
export async function POST(request: Request) {
  if (rateLimited(request, "content-grade", 60, 10 * 60_000)) return tooManyRequests();
  try {
    const body = await request.json().catch(() => ({}));
    const lang = String(body.lang || "").slice(0, 30);
    const level = Number(body.level);
    const key: number | "final" = body.key === "final" ? "final" : Number(body.key);
    if (!/^[a-z]+$/.test(lang) || !Number.isInteger(level) || (key !== "final" && !Number.isInteger(key))) return privateJson({ error: "Paramètres invalides." }, 400);

    const access = await requireContentAccess(request, lang, level);
    const correct = correctAnswers(lang, level, key);
    if (!correct) return privateJson({ error: "Quiz introuvable." }, 404);

    const asList = (v: unknown, size: number) => (Array.isArray(v) ? v.slice(0, size).map((x) => String(x ?? "").slice(0, 300)) : null);
    const answers = asList(body.answers, correct.quiz.length);
    const dialogueAnswers = asList(body.dialogueAnswers, correct.dialogue.length);

    let first = true;
    if (isAdminConfigured() && access.role === "student") {
      const ref = getAdminDb().collection("quizAttempts").doc(`${access.uid}_${lang}_${level}_${key}`);
      const existing = await ref.get();
      first = !existing.exists;
      if (first) {
        if (!answers) return privateJson({ error: "Remettez d'abord vos réponses pour voir la correction." }, 403);
        await ref.set({
          uid: access.uid,
          lang,
          level,
          key: String(key),
          answers,
          dialogueAnswers: dialogueAnswers ?? [],
          score: answers.filter((a, i) => a === correct.quiz[i]).length,
          total: correct.quiz.length,
          at: new Date().toISOString(),
        });
      }
    }
    return privateJson({ ...correct, first });
  } catch (error) {
    return accessError(error);
  }
}
