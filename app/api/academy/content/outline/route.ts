import { NextResponse } from "next/server";
import { rateLimited, tooManyRequests } from "@/lib/rateLimit";
import { findProgramBySlug, programLevels } from "@/content/curriculum";
import { getLevelCurriculum } from "@/content/curriculum/registry";

export const dynamic = "force-dynamic";

/**
 * GET ?lang=english — the plan of a program: for each level its title, subtitle and number of lessons. Public on
 * purpose (these are the headlines shown to anyone considering the course); it holds no lesson, quiz or answer.
 */
export async function GET(request: Request) {
  if (rateLimited(request, "content-outline", 120, 10 * 60_000)) return tooManyRequests();
  const lang = (new URL(request.url).searchParams.get("lang") || "").slice(0, 30);
  const program = /^[a-z]+$/.test(lang) ? findProgramBySlug(lang) : undefined;
  if (!program) return NextResponse.json({ error: "Formation inconnue." }, { status: 404 });

  const levels: Record<string, { langCode: string; levelTitle: string; levelSubtitle: string; lessonCount: number }> = {};
  for (const level of programLevels(lang)) {
    const curriculum = getLevelCurriculum(lang, level);
    if (curriculum) levels[level] = { langCode: curriculum.langCode, levelTitle: curriculum.levelTitle, levelSubtitle: curriculum.levelSubtitle, lessonCount: curriculum.lessons.length };
  }
  return NextResponse.json({ levels }, { headers: { "Cache-Control": "public, max-age=3600" } });
}
