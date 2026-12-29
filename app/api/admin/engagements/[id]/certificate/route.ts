import { NextResponse } from "next/server";
import { isAdminConfigured, getAdminDb } from "@/lib/firebase-admin";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { getStaffCaller } from "@/lib/staffAuth";
import { logTrail } from "@/lib/auditTrail";
import { toEngagement } from "@/lib/engagementsServer";

export const dynamic = "force-dynamic";

/**
 * Issues a work certificate for a signed (or ended) engagement: a number ATT-AAAA-NNNN is taken, the issue is recorded and
 * written in the trail, and the figures needed to print it are returned. Reserved to the director of human resources and the direction.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request), "hr.manage");
    const { id } = await params;
    const db = getAdminDb();
    const snap = await db.collection("engagements").doc(id).get();
    if (!snap.exists) return NextResponse.json({ error: "Formulaire introuvable." }, { status: 404 });
    const e = toEngagement(id, snap.data());
    if (e.status === "draft") return NextResponse.json({ error: "L'engagement doit être signé avant de délivrer une attestation de travail." }, { status: 400 });
    const counter = db.collection("counters").doc("workCertificates");
    const year = new Date().getFullYear();
    const n = await db.runTransaction(async (tx) => {
      const data = ((await tx.get(counter)).data() || {}) as { year?: number; n?: number };
      const next = data.year === year ? (data.n || 0) + 1 : 1;
      tx.set(counter, { year, n: next }, { merge: true });
      return next;
    });
    const number = `ATT-${year}-${String(n).padStart(4, "0")}`;
    const issuedAt = new Date().toISOString().slice(0, 10);
    await db.collection("workCertificates").doc(number).set({ number, engagementId: id, issuedAt, issuedByName: caller.name, issuedByUid: caller.uid, holder: `${e.firstName} ${e.lastName}` });
    await logTrail(caller, { action: "hr.certificate", summary: `A délivré l'attestation de travail ${number} à ${e.firstName} ${e.lastName}`, department: e.department === "direction" ? null : (e.department as any), target: { type: "engagement", id, label: `${e.firstName} ${e.lastName}` } });
    return NextResponse.json({ number, issuedAt, signerName: caller.name, signerTitle: caller.jobTitle || "Les ressources humaines", engagement: e });
  } catch (error: any) {
    if (!(error instanceof AuthError)) console.error("Certificate failed:", error);
    return NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });
  }
}
