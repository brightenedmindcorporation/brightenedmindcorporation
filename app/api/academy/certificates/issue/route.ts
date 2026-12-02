import { NextResponse } from "next/server";
import { logActivitySafe } from "@/lib/activityLog";
import { isAdminConfigured, getAdminAuth, getAdminDb } from "@/lib/firebase-admin";
import { createNotification } from "@/lib/notifications";
import { reserveCertificateNumber } from "@/lib/academy/certificateNumber";
import { hasPassedFinal } from "@/lib/academy/quizResults";
import { rateLimited, tooManyRequests } from "@/lib/rateLimit";

/** Records that a student self-generated their certificate (the PDF itself
 * is produced client-side via jsPDF, see CertificateButton.tsx — this just
 * gives the admin a server-side record of what was issued, to whom, when).
 *
 * The record is only made for a student whose final quiz the server recorded as passed, under the number the server
 * reserved for them, and it can never replace the record of another student's certificate. */
export async function POST(request: Request) {
  if (rateLimited(request, "certificate-issue", 20, 10 * 60_000)) return tooManyRequests();
  try {
    if (!isAdminConfigured()) {
      return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    }
    const { idToken, langCode, level, levelTitle, studentName, average, certificateId, studentId } = await request.json();
    if (!idToken || !certificateId || !langCode || !level) {
      return NextResponse.json({ error: "Champs requis manquants." }, { status: 400 });
    }

    const decoded = await getAdminAuth().verifyIdToken(idToken);
    if (!(await hasPassedFinal(decoded.uid, String(langCode), Number(level)))) {
      return NextResponse.json({ error: "Le quiz final de ce niveau n'est pas réussi : pas de certificat." }, { status: 403 });
    }
    // The number must be the one reserved for this student, this language and this level.
    const reserved = await reserveCertificateNumber(decoded.uid, String(langCode), Number(level));
    if (certificateId !== reserved) {
      return NextResponse.json({ error: "Numéro de certificat invalide." }, { status: 403 });
    }

    const adminDb = getAdminDb();
    const ref = adminDb.collection("certificates").doc(reserved);
    const existing = await ref.get();
    if (existing.exists && existing.data()?.uid !== decoded.uid) {
      return NextResponse.json({ error: "Ce certificat appartient à un autre étudiant." }, { status: 403 });
    }

    const clean = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");
    const mean = Number(average);
    await ref.set(
      {
        certificateId: reserved,
        studentId: clean(studentId, 40) || null,
        uid: decoded.uid,
        studentName: clean(studentName, 120) || decoded.name || decoded.email || "Étudiant",
        langCode: String(langCode).slice(0, 20),
        level: Number(level),
        levelTitle: clean(levelTitle, 160) || null,
        average: Number.isFinite(mean) && mean >= 0 && mean <= 100 ? Math.round(mean * 10) / 10 : null,
        issuedAt: existing.exists ? existing.data()?.issuedAt || new Date().toISOString() : new Date().toISOString(),
        issuedBy: "self",
        source: "level-completion",
        revoked: existing.exists ? Boolean(existing.data()?.revoked) : false,
      },
      { merge: true }
    );

    await logActivitySafe(decoded.uid, "certificate", `Certificat obtenu : ${clean(levelTitle, 160)}`, { langCode: String(langCode), level: Number(level) });

    try {
      await createNotification({
        audience: "admin",
        type: "certificate-issued",
        title: "Certificat généré",
        message: `${clean(studentName, 120) || decoded.email} a obtenu son certificat — ${clean(levelTitle, 160)}`,
        link: "/admin?tab=certificates",
      });
    } catch (notifError) {
      console.error("Error creating certificate notification (non-fatal):", notifError);
    }

    return NextResponse.json({ status: "success" });
  } catch (error) {
    console.error("Error recording certificate issuance:", error);
    return NextResponse.json({ error: "Erreur serveur." }, { status: 500 });
  }
}
