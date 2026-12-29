import { NextResponse } from "next/server";
import { AuthError } from "@/lib/teacherAuth";
import { requireAcademia } from "@/lib/staffAuth";
import { logTrail } from "@/lib/auditTrail";
import { isAdminConfigured, getAdminAuth, getAdminDb } from "@/lib/firebase-admin";


/** Permanently deletes a legacy students/{uid} doc — distinct from
 * reject/revoke, which only change its status and keep the record. */
export async function POST(request: Request) {
  try {
    if (!isAdminConfigured()) {
      return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    }
    const { idToken, studentId } = await request.json();
    if (!idToken || !studentId) {
      return NextResponse.json({ error: "idToken et studentId sont requis." }, { status: 400 });
    }

    const caller = await requireAcademia(idToken, { dgOnly: true });

    await getAdminDb().collection("students").doc(studentId).delete();
    await logTrail(caller, { action: "student.delete", summary: `A supprimé définitivement l'étudiant ${studentId}`, department: "academia", target: { type: "student", id: studentId } });
    return NextResponse.json({ status: "success" });
  } catch (error: any) {
    console.error("Error removing student:", error);
    return NextResponse.json({ error: error.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });
  }
}
