import "server-only";
import { NextResponse } from "next/server";
import { isAdminConfigured, getAdminAuth, getAdminDb } from "@/lib/firebase-admin";
import { AuthError, bearer, getCaller, teachesLanguage } from "@/lib/teacherAuth";
import { canAccessLevel } from "@/lib/academy/levelAccess";
import { billingOf, todayIso } from "@/lib/academy/billing";
import { getFees } from "@/lib/academy/billingServer";
import { findProgramBySlug } from "@/content/curriculum";

export interface ContentAccess {
  uid: string;
  role: "admin" | "teacher" | "student";
  /** The student's study track (3 or 5 days a week), which sets how fast the lessons open. */
  studyDays?: number;
}

/**
 * Who may read the lessons of a program (and, for a given level, that level). The lessons are no longer part of
 * the pages sent to every visitor: they are given here, one level at a time, to:
 *  - the administration,
 *  - a teacher of that language,
 *  - a student whose enrolment in that program is approved, not suspended or expired, not behind on the monthly
 *    fee, and whose level range covers the level asked for.
 * `level = null` means "any level the person may reach" (used for the verbs page).
 */
export async function requireContentAccess(request: Request, langSlug: string, level: number | null): Promise<ContentAccess> {
  const program = findProgramBySlug(langSlug);
  if (!program) throw new AuthError("Formation inconnue.", 404);

  if (!isAdminConfigured()) {
    // Local development has no sign-in service: content flows freely there. Never in production.
    if (process.env.NODE_ENV !== "production") return { uid: "dev", role: "admin" };
    throw new AuthError("Serveur non configuré.", 503);
  }

  const token = bearer(request);
  if (!token) throw new AuthError("Connectez-vous pour accéder aux cours.", 401);

  // Staff first.
  try {
    const caller = await getCaller(token, ["admin", "teacher"]);
    if (caller.role === "admin") return { uid: caller.uid, role: "admin" };
    if (teachesLanguage(caller.assignments, program.code)) return { uid: caller.uid, role: "teacher" };
  } catch (error) {
    if (!(error instanceof AuthError) || error.status !== 403) throw error;
  }

  // Then a student.
  let uid: string;
  try {
    uid = (await getAdminAuth().verifyIdToken(token)).uid;
  } catch {
    throw new AuthError("Session expirée, reconnectez-vous.", 401);
  }
  const db = getAdminDb();
  const snap = await db.collection("enrollments").doc(`${uid}_${program.code}`).get();
  let enrollment: Record<string, any> | null = snap.exists ? (snap.data() as Record<string, any>) : null;
  if (!enrollment) {
    // Accounts created before multi-program support keep their program on the student profile.
    const legacy = (await db.collection("students").doc(uid).get()).data();
    if (legacy?.langCode === program.code) enrollment = legacy;
  }
  if (!enrollment || enrollment.status !== "Approved") throw new AuthError("Votre accès à cette formation n'est pas actif.", 403);
  if (typeof enrollment.accessUntil === "string" && enrollment.accessUntil < todayIso()) throw new AuthError("Votre accès à cette formation est terminé.", 403);
  if (billingOf(enrollment, await getFees(), todayIso()).state === "blocked") throw new AuthError("Mensualité impayée : payez-la pour rouvrir vos cours.", 403);
  if (level !== null && !canAccessLevel(enrollment, level)) throw new AuthError("Ce niveau n'est pas encore ouvert pour vous.", 403);
  return { uid, role: "student", studyDays: Number(enrollment.studyDays) === 5 ? 5 : 3 };
}

/** A JSON answer that is never stored by a browser or a proxy (the lessons are for this person only). */
export const privateJson = (body: unknown, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

export const accessError = (error: unknown) => {
  if (error instanceof AuthError) return privateJson({ error: error.message }, error.status);
  console.error("Content access failed:", error);
  return privateJson({ error: "Erreur serveur." }, 500);
};
