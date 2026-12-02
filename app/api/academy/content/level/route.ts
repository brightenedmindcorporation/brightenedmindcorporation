import { rateLimited, tooManyRequests } from "@/lib/rateLimit";
import { accessError, privateJson, requireContentAccess } from "@/lib/academy/contentAccess";
import { levelPayloadJson } from "@/lib/academy/contentServer";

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

    await requireContentAccess(request, lang, level);
    const json = levelPayloadJson(lang, level);
    if (!json) return privateJson({ error: "Niveau introuvable." }, 404);
    return new Response(json, { status: 200, headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store" } });
  } catch (error) {
    return accessError(error);
  }
}
