import { NextResponse } from "next/server";
import { AuthError } from "@/lib/teacherAuth";
import { requireAcademia } from "@/lib/staffAuth";
import { logTrail } from "@/lib/auditTrail";
import { isAdminConfigured, getAdminAuth, getAdminDb } from "@/lib/firebase-admin";
import { generateMatriculeAdmin } from "@/lib/academy/matricule-admin";
import { createNotification } from "@/lib/notifications";
import { FieldValue } from "firebase-admin/firestore";


// Same approve flow as /api/admin/approve-student, but for a row in the
// multi-language `enrollments` collection (enrollments/{uid}_{langCode})
// instead of the legacy single-enrollment students/{uid} doc. See that
// route for why this goes through the Admin SDK server-side.
export async function POST(request: Request) {
  try {
    if (!isAdminConfigured()) {
      return NextResponse.json(
        { error: "Le serveur n'est pas configuré (FIREBASE_SERVICE_ACCOUNT_KEY manquant)." },
        { status: 503 }
      );
    }

    const { idToken, enrollmentId } = await request.json();
    if (!idToken || !enrollmentId) {
      return NextResponse.json({ error: "idToken et enrollmentId sont requis." }, { status: 400 });
    }

    const caller = await requireAcademia(idToken);

    const adminDb = getAdminDb();
    const enrollmentRef = adminDb.collection("enrollments").doc(enrollmentId);

    const claimed = await adminDb.runTransaction(async (tx) => {
      const snap = await tx.get(enrollmentRef);
      if (!snap.exists) return false;
      const status = snap.data()!.status;
      // A rejected / revoked student can be approved again (e.g. fees paid at last).
      if (status === "Approved" || status === "Approving") return false;
      tx.update(enrollmentRef, { status: "Approving", previousStatus: status });
      return true;
    });

    if (!claimed) {
      return NextResponse.json(
        { error: "Cette inscription a déjà été traitée (par vous ou un autre admin)." },
        { status: 409 }
      );
    }

    const snap = await enrollmentRef.get();
    const langCode = (snap.data()?.langCode as string) || "EN";

    try {
      // Reinstating keeps the Student ID the student already has.
      const existing = (snap.data()?.matricule as string) || "";
      const reinstated = ["Rejected", "Suspended", "Expired"].includes(snap.data()?.previousStatus) && Boolean(existing);
      const matricule = existing || (await generateMatriculeAdmin(langCode));
      await enrollmentRef.update({ status: "Approved", matricule, approvedAt: new Date().toISOString(), previousStatus: FieldValue.delete(), statusReason: FieldValue.delete(), history: FieldValue.arrayUnion({ at: new Date().toISOString(), by: caller.email, action: reinstated ? "reactivated" : "approved" }) });
      try {
        const uid = (snap.data()?.uid as string) || enrollmentId.split("_")[0];
        await createNotification({
          audience: uid,
          type: "enrollment-approved",
          title: reinstated ? "Accès rétabli" : "Inscription approuvée",
          message: reinstated
            ? `Votre accès (${langCode}) a été rétabli — Student ID ${matricule}.`
            : `Votre inscription (${langCode}) a été approuvée — Student ID ${matricule}.`,
          link: "/academia/dashboard",
        });
      } catch (notifError) {
        console.error("Error creating approval notification (non-fatal):", notifError);
      }
      await logTrail(caller, { action: reinstated ? "enrollment.reactivate" : "enrollment.approve", summary: `A ${reinstated ? "rétabli" : "approuvé"} l'inscription de ${snap.data()?.name || snap.data()?.email || enrollmentId} (${langCode}) — Student ID ${matricule}`, department: "academia", target: { type: "enrollment", id: enrollmentId, label: String(snap.data()?.name || "") } });
    return NextResponse.json({ status: "success", matricule, reinstated });
    } catch (innerError) {
      await enrollmentRef.update({ status: (snap.data()?.previousStatus as string) || "Pending" }).catch(() => {});
      throw innerError;
    }
  } catch (error: any) {
    console.error("Error approving enrollment:", error);
    return NextResponse.json({ error: error.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });
  }
}
