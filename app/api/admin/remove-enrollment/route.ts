import { NextResponse } from "next/server";
import { AuthError } from "@/lib/teacherAuth";
import { requireAcademia } from "@/lib/staffAuth";
import { logTrail } from "@/lib/auditTrail";
import { isAdminConfigured, getAdminAuth, getAdminDb } from "@/lib/firebase-admin";


/** Permanently deletes an enrollments/{uid}_{langCode} doc — distinct from
 * reject/revoke, which only change its status and keep the record. Used
 * for cleaning up spam/duplicate/mistaken registrations. */
export async function POST(request: Request) {
  try {
    if (!isAdminConfigured()) {
      return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    }
    const { idToken, enrollmentId } = await request.json();
    if (!idToken || !enrollmentId) {
      return NextResponse.json({ error: "idToken et enrollmentId sont requis." }, { status: 400 });
    }

    const caller = await requireAcademia(idToken, { dgOnly: true });

    await getAdminDb().collection("enrollments").doc(enrollmentId).delete();
    await logTrail(caller, { action: "enrollment.delete", summary: `A supprimé définitivement l'inscription ${enrollmentId}`, department: "academia", target: { type: "enrollment", id: enrollmentId } });
    return NextResponse.json({ status: "success" });
  } catch (error: any) {
    console.error("Error removing enrollment:", error);
    return NextResponse.json({ error: error.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });
  }
}
