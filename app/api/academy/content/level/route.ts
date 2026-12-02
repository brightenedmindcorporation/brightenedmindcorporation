import { rateLimited, tooManyRequests } from "@/lib/rateLimit";
import { accessError, privateJson, requireContentAccess } from "@/lib/academy/contentAccess";
import { levelPayloadJson, type LevelScope } from "@/lib/academy/contentServer";
import { studentScope } from "@/lib/academy/contentScope";
import { isAdminConfigured } from "@/lib/firebase-admin";

export const dynamic = "force-dynamic";

/**
 * GET ?lang=english&level=1 — the lessons, quizzes (without answers), conversations and translations of one level,
 * for the administration, the teachers of that language and the students allowed to study that level. Everyone
 * else gets a refusal: the lessons are no longer included in the pages every visitor downloads.
 */
export async function GET(request: Request) {
  if (rateLimited(request, "content-level", 120, 10 * 60_000)) return tooManyRequests();
  try {
    const url = new URL(request.url);
    const lang = (url.searchParams.get("lang") || "").slice(0, 30);
    const level = Number(url.searchParams.get("level"));
    if (!/^[a-z]+$/.test(lang) || !Number.isInteger(level)) return privateJson({ error: "Paramètres invalides." }, 400);

    const access = await requireContentAccess(request, lang, level);
    // A student receives only what they have opened (their pace, the quizzes passed, what the administration opened):
    // the rest of the level comes as bare titles. Administration and teachers receive everything.
    let scope: LevelScope | undefined;
    if (access.role === "student") {
      const own = await studentScope(access.uid, lang, level, access.studyDays);
      if (!own) return privateJson({ error: "Niveau introuvable." }, 404);
      scope = own;
    } else if (!isAdminConfigured() && process.env.NODE_ENV !== "production" && url.searchParams.has("devUnlocked")) {
      // Local development only (no sign-in service): lets the restricted view be tried, e.g. ?devUnlocked=1,2&devFinal=0
      scope = { lessons: new Set((url.searchParams.get("devUnlocked") || "").split(",").map(Number).filter(Number.isInteger)), final: url.searchParams.get("devFinal") === "1" };
    }
    const json = levelPayloadJson(lang, level, scope);
    if (!json) return privateJson({ error: "Niveau introuvable." }, 404);
    return new Response(json, { status: 200, headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store" } });
  } catch (error) {
    return accessError(error);
  }
}
