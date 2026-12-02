import { rateLimited, tooManyRequests } from "@/lib/rateLimit";
import { accessError, privateJson, requireContentAccess } from "@/lib/academy/contentAccess";
import { getVerbReference } from "@/content/verbs";
import { findProgramBySlug } from "@/content/curriculum";

export const dynamic = "force-dynamic";

/** GET ?lang=english — the verbs reference page of a program, for people who study it. */
export async function GET(request: Request) {
  if (rateLimited(request, "content-verbs", 60, 10 * 60_000)) return tooManyRequests();
  try {
    const lang = (new URL(request.url).searchParams.get("lang") || "").slice(0, 30);
    if (!/^[a-z]+$/.test(lang)) return privateJson({ error: "Paramètres invalides." }, 400);
    await requireContentAccess(request, lang, null);
    const reference = getVerbReference(findProgramBySlug(lang)?.code ?? "");
    if (!reference) return privateJson({ error: "Pas de page de verbes pour cette formation." }, 404);
    return privateJson({ reference });
  } catch (error) {
    return accessError(error);
  }
}
