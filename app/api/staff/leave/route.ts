import { NextResponse } from "next/server";
import { isAdminConfigured, getAdminDb } from "@/lib/firebase-admin";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { getStaffCaller } from "@/lib/staffAuth";
import { logTrail } from "@/lib/auditTrail";
import { LEAVE_LABELS, overlaps, workingDays, type LeaveType } from "@/lib/leave";
import { toLeave } from "@/lib/leaveServer";

export const dynamic = "force-dynamic";

const isDate = (v: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(v)) && !isNaN(new Date(`${v}T12:00:00`).getTime());
const fail = (error: any) => NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });

/** My own leave requests. */
export async function GET(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request));
    const snap = await getAdminDb().collection("leaveRequests").where("uid", "==", caller.uid).get();
    return NextResponse.json({ requests: snap.docs.map((d) => toLeave(d.id, d.data())).sort((a, b) => b.startDate.localeCompare(a.startDate)) });
  } catch (error) {
    return fail(error);
  }
}

/** I ask for a leave. It waits for the human resources. Dates must not overlap another request of mine that is still alive. */
export async function POST(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request));
    const body = await request.json().catch(() => ({}));
    const type = body.type as LeaveType;
    if (!(type in LEAVE_LABELS)) return NextResponse.json({ error: "Choisissez le type de congé." }, { status: 400 });
    if (!isDate(body.startDate) || !isDate(body.endDate)) return NextResponse.json({ error: "Indiquez les dates de début et de fin." }, { status: 400 });
    const startDate = String(body.startDate);
    const endDate = String(body.endDate);
    if (endDate < startDate) return NextResponse.json({ error: "La date de fin précède la date de début." }, { status: 400 });
    const monthAgo = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
    if (startDate < monthAgo) return NextResponse.json({ error: "Une demande ne peut pas remonter à plus de 30 jours." }, { status: 400 });
    if (new Date(`${endDate}T12:00:00`).getTime() - new Date(`${startDate}T12:00:00`).getTime() > 180 * 86_400_000) return NextResponse.json({ error: "Une demande ne peut pas dépasser 6 mois : faites-en plusieurs." }, { status: 400 });
    const days = workingDays(startDate, endDate);
    if (days === 0) return NextResponse.json({ error: "Cette période ne contient aucun jour ouvré (lundi au vendredi)." }, { status: 400 });
    const mine = await getAdminDb().collection("leaveRequests").where("uid", "==", caller.uid).get();
    if (mine.docs.some((d) => ["pending", "approved"].includes(d.data().status) && overlaps(startDate, endDate, d.data().startDate, d.data().endDate))) {
      return NextResponse.json({ error: "Vous avez déjà une demande ou un congé accordé sur ces dates." }, { status: 409 });
    }
    const doc = { uid: caller.uid, name: caller.name, department: caller.department || "direction", jobTitle: caller.jobTitle || "", type, startDate, endDate, days, reason: String(body.reason ?? "").trim().slice(0, 300), status: "pending", createdAt: new Date() };
    const ref = await getAdminDb().collection("leaveRequests").add(doc);
    await logTrail(caller, { action: "leave.request", summary: `A demandé un ${LEAVE_LABELS[type].toLowerCase()} du ${startDate.slice(8)}/${startDate.slice(5, 7)} au ${endDate.slice(8)}/${endDate.slice(5, 7)} (${days} jour${days > 1 ? "s" : ""} ouvré${days > 1 ? "s" : ""})`, target: { type: "leave", id: ref.id, label: caller.name } });
    return NextResponse.json({ request: toLeave(ref.id, doc) });
  } catch (error) {
    return fail(error);
  }
}

/** I withdraw a request that has not been decided yet. */
export async function PATCH(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request));
    const { id } = await request.json().catch(() => ({}));
    const ref = getAdminDb().collection("leaveRequests").doc(String(id || "x"));
    const snap = await ref.get();
    if (!snap.exists || snap.data()?.uid !== caller.uid) return NextResponse.json({ error: "Demande introuvable." }, { status: 404 });
    if (snap.data()?.status !== "pending") return NextResponse.json({ error: "Seule une demande en attente peut être annulée. Pour un congé déjà accordé, contactez les ressources humaines." }, { status: 400 });
    await ref.update({ status: "cancelled", decidedAt: new Date() });
    await logTrail(caller, { action: "leave.cancel", summary: "A annulé sa demande de congé", target: { type: "leave", id: ref.id, label: caller.name } });
    return NextResponse.json({ request: toLeave(ref.id, (await ref.get()).data()) });
  } catch (error) {
    return fail(error);
  }
}
