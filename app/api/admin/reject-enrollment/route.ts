import { NextResponse } from "next/server";
import { AuthError } from "@/lib/teacherAuth";
import { requireAcademia } from "@/lib/staffAuth";
import { logTrail } from "@/lib/auditTrail";
import { isAdminConfigured, getAdminAuth, getAdminDb } from "@/lib/firebase-admin";
import { createNotification } from "@/lib/notifications";
import { FieldValue } from "firebase-admin/firestore";


export async function POST(request: Request) {
  try {
    if (!isAdminConfigured()) {
      return NextResponse.json(
        { error: "Le serveur n'est pas configuré (FIREBASE_SERVICE_ACCOUNT_KEY manquant)." },
        { status: 503 }
      );
    }

    const { idToken, enrollmentId, reason: rawReason } = await request.json();
    const reason = typeof rawReason === "string" ? rawReason.trim().slice(0, 300) : "";
    if (!idToken || !enrollmentId) {
      return NextResponse.json({ error: "idToken et enrollmentId sont requis." }, { status: 400 });
    }

    const caller = await requireAcademia(idToken);

    const adminDb = getAdminDb();
    const snap = await adminDb.collection("enrollments").doc(enrollmentId).get();
    await adminDb.collection("enrollments").doc(enrollmentId).update({
      status: "Rejected",
      statusReason: reason,
      history: FieldValue.arrayUnion({ at: new Date().toISOString(), by: caller.email, action: "rejected", ...(reason ? { reason } : {}) }),
    });

    try {
      const uid = (snap.data()?.uid as string) || enrollmentId.split("_")[0];
      await createNotification({
        audience: uid,
        type: "enrollment-rejected",
        title: "Inscription non approuvée",
        message: `Votre demande d'inscription n'a pas été approuvée${reason ? ` : ${reason}` : ""}. Contactez l'administration pour plus de détails.`,
        link: "/academia/dashboard",
      });
    } catch (notifError) {
      console.error("Error creating rejection notification (non-fatal):", notifError);
    }

    await logTrail(caller, { action: "enrollment.reject", summary: `A refusé l'inscription de ${snap.data()?.name || snap.data()?.email || enrollmentId}${reason ? ` — motif : ${reason}` : ""}`, department: "academia", target: { type: "enrollment", id: enrollmentId, label: String(snap.data()?.name || "") } });
    return NextResponse.json({ status: "success" });
  } catch (error: any) {
    console.error("Error rejecting enrollment:", error);
    return NextResponse.json({ error: error.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });
  }
}
