import { rateLimited, tooManyRequests } from "@/lib/rateLimit";
import { isAdminConfigured } from "@/lib/firebase-admin";
import { accessError, privateJson, requireContentAccess } from "@/lib/academy/contentAccess";
import { correctAnswers } from "@/lib/academy/contentServer";
import { evaluateAttempt, hasRecordedResult, recordFirstAttempt } from "@/lib/academy/quizResults";
import { studentScope } from "@/lib/academy/contentScope";

export const dynamic = "force-dynamic";

/**
 * POST { lang, level, key, answers?, dialogueAnswers? } — the correction of a quiz.
 *
 * The correct answers are not part of the quiz sent to the browser: they are given here once the student has handed
 * in their own. The FIRST hand-in of a quiz is the one that counts: the server computes the mark and records the
 * result (score, parts, passed or not) in the student's progress; a browser can no longer send its own scores.
 * Later hand-ins are practice and change nothing. A request without answers ("show me the correction again") is
 * only answered when a result already exists.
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
    // A student can only hand in a quiz that is open for them (the same pace as the lessons).
    if (access.role === "student") {
      const scope = await studentScope(access.uid, lang, level, access.studyDays);
      if (!scope || (key === "final" ? !scope.final : !scope.lessons.has(key))) return privateJson({ error: "Ce quiz n'est pas encore ouvert." }, 403);
    }
    const correct = correctAnswers(lang, level, key);
    if (!correct) return privateJson({ error: "Quiz introuvable." }, 404);

    const asList = (v: unknown, size: number) => (Array.isArray(v) ? Array.from({ length: size }, (_, i) => String(v[i] ?? "").slice(0, 300)) : null);
    const answers = asList(body.answers, correct.quiz.length);
    const dialogueAnswers = asList(body.dialogueAnswers, correct.dialogue.length);
    const record = isAdminConfigured() && access.role === "student";

    // Correction shown again: only for a quiz whose result the server already holds.
    if (!answers) {
      if (record && !(await hasRecordedResult(access.uid, lang, level, key))) return privateJson({ error: "Remettez d'abord vos réponses pour voir la correction." }, 403);
      return privateJson({ ...correct, first: false });
    }

    const result = evaluateAttempt(lang, level, key, answers, dialogueAnswers);
    if (!result) return privateJson({ error: "Quiz introuvable." }, 404);
    const first = record ? await recordFirstAttempt(access.uid, lang, level, key, result, answers, dialogueAnswers ?? []) : true;
    return privateJson({ ...correct, first, result: { right: result.right, total: result.total, percent: result.percent, passed: result.passed, parts: result.parts } });
  } catch (error) {
    return accessError(error);
  }
}
