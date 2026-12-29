import { NextResponse } from "next/server";
import { AuthError } from "@/lib/teacherAuth";
import { requireAcademia } from "@/lib/staffAuth";
import { logTrail } from "@/lib/auditTrail";
import { isAdminConfigured, getAdminAuth, getAdminDb } from "@/lib/firebase-admin";
import { createNotification } from "@/lib/notifications";


export async function POST(request: Request) {
  try {
    if (!isAdminConfigured()) {
      return NextResponse.json(
        { error: "Le serveur n'est pas configuré (FIREBASE_SERVICE_ACCOUNT_KEY manquant)." },
        { status: 503 }
      );
    }

    const { idToken, studentId } = await request.json();
    if (!idToken || !studentId) {
      return NextResponse.json({ error: "idToken et studentId sont requis." }, { status: 400 });
    }

    const caller = await requireAcademia(idToken);

    const adminDb = getAdminDb();
    await adminDb.collection("students").doc(studentId).update({ status: "Rejected" });

    try {
      await createNotification({
        audience: studentId,
        type: "enrollment-rejected",
        title: "Inscription non approuvée",
        message: "Votre demande d'inscription n'a pas été approuvée. Contactez l'administration pour plus de détails.",
        link: "/academia/dashboard",
      });
    } catch (notifError) {
      console.error("Error creating rejection notification (non-fatal):", notifError);
    }

    await logTrail(caller, { action: "enrollment.reject", summary: `A refusé l'inscription de l'étudiant ${studentId}`, department: "academia", target: { type: "student", id: studentId } });
    return NextResponse.json({ status: "success" });
  } catch (error: any) {
    console.error("Error rejecting student:", error);
    return NextResponse.json({ error: error.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });
  }
}
