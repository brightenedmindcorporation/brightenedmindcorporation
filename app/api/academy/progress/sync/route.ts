import { NextResponse } from "next/server";
import { isAdminConfigured, getAdminAuth, getAdminDb } from "@/lib/firebase-admin";

export async function POST(request: Request) {
  try {
    if (!isAdminConfigured()) {
      return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    }
    const { idToken, langCode, level, progress } = await request.json();
    if (!idToken || !langCode || !level || !progress) {
      return NextResponse.json({ error: "Champs requis manquants." }, { status: 400 });
    }

    const decoded = await getAdminAuth().verifyIdToken(idToken);
    const adminDb = getAdminDb();

    // Never overwrite what the server already knows with a device that knows less: merge. The
    // administration's decisions (scores it set, lessons it opened, a restart) always win.
    const ref = adminDb.collection("progress").doc(`${decoded.uid}_${langCode}_${level}`);
    const existing = (await ref.get()).data() || {};
    if (existing.resetAt && progress.resetAt !== existing.resetAt) {
      // This device still holds progress from before a restart: ignore it, it will be refreshed on the next pull.
      return NextResponse.json({ status: "stale" });
    }
    const union = (a: unknown, b: unknown) =>
      Array.from(new Set([...(Array.isArray(a) ? a : []), ...(Array.isArray(b) ? b : [])])).sort((x: any, y: any) => x - y);
    // THE RESULTS ARE THE SERVER'S: scores, quizzes passed, marks, the final quiz, the dates they were achieved. They are
    // written by the correction (/api/academy/content/grade) and by the administration, and a device can no longer send
    // them. What a device still reports is pacing and practice: lessons studied or opened, attempt counts.
    const merged = {
      ...progress,
      studiedLessons: union(existing.studiedLessons, progress.studiedLessons),
      // Lessons opened by hand are the administration's decision (a device never adds to them).
      unlockedLessons: Array.isArray(existing.unlockedLessons) ? existing.unlockedLessons : [],
      completedQuizzes: Array.isArray(existing.completedQuizzes) ? [...existing.completedQuizzes].sort((x: number, y: number) => x - y) : [],
      quizScores: existing.quizScores || {},
      quizParts: existing.quizParts || {},
      completedAt: existing.completedAt || {},
      finalQuizScore: typeof existing.finalQuizScore === "number" ? existing.finalQuizScore : null,
      finalQuizPassed: Boolean(existing.finalQuizPassed),
      adminScored: Array.isArray(existing.adminScored) ? existing.adminScored : [],
      adminFinal: Boolean(existing.adminFinal),
      adminPercent: existing.adminPercent || {},
    } as Record<string, any>;
    delete merged.writingMarks;
    // The certificate number is the one the server reserved (see /api/academy/certificates/number), never a device's own.
    merged.certificateId = existing.certificateId ?? null;

    await ref.set(
      {
        uid: decoded.uid,
        langCode,
        level,
        ...merged,
        updatedAt: new Date().toISOString(),
      },
      { merge: true }
    );

    // (The invitation to the next level is sent by the correction itself, when the server records a passed final quiz;
    // a flag sent by a device can no longer trigger it.)
    return NextResponse.json({ status: "success" });
  } catch (error: any) {
    console.error("Error syncing progress:", error);
    return NextResponse.json({ error: error.message || "Erreur serveur." }, { status: 500 });
  }
}
