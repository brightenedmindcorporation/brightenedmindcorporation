import { NextResponse } from "next/server";
import { isAdminConfigured, getAdminAuth, getAdminDb } from "@/lib/firebase-admin";
import { reserveCertificateNumber } from "@/lib/academy/certificateNumber";
import { hasPassedFinal } from "@/lib/academy/quizResults";
import { rateLimited, tooManyRequests } from "@/lib/rateLimit";

/**
 * Returns (reserving it on first call) the certificate number for the signed-in student's language + level — but
 * only to a student whose final quiz the SERVER recorded as passed. Before this, anyone signed in could reserve
 * numbers for levels they had not passed.
 */
export async function POST(request: Request) {
  if (rateLimited(request, "certificate-number", 20, 10 * 60_000)) return tooManyRequests();
  try {
    if (!isAdminConfigured()) {
      return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    }
    const { idToken, langCode, level } = await request.json();
    if (!idToken || !langCode || !level) {
      return NextResponse.json({ error: "Champs requis manquants." }, { status: 400 });
    }
    const decoded = await getAdminAuth().verifyIdToken(idToken);
    if (!(await hasPassedFinal(decoded.uid, String(langCode), Number(level)))) {
      return NextResponse.json({ error: "Le quiz final de ce niveau n'est pas réussi : pas de certificat." }, { status: 403 });
    }
    const certificateId = await reserveCertificateNumber(decoded.uid, String(langCode), Number(level));
    // Kept in the progress record, so the administration's file shows the certificate number.
    await getAdminDb()
      .collection("progress")
      .doc(`${decoded.uid}_${String(langCode)}_${Number(level)}`)
      .set({ certificateId }, { merge: true })
      .catch((error) => console.error("Certificate number not saved in progress (non-fatal):", error));
    return NextResponse.json({ certificateId });
  } catch (error) {
    console.error("Error reserving certificate number:", error);
    return NextResponse.json({ error: "Erreur serveur." }, { status: 500 });
  }
}
