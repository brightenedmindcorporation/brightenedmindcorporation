import { NextResponse } from "next/server";
import { isAdminConfigured, getAdminDb } from "@/lib/firebase-admin";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { getStaffCaller } from "@/lib/staffAuth";
import { logTrail } from "@/lib/auditTrail";
import { cleanEngagement, nextEngagementNumber, toEngagement } from "@/lib/engagementsServer";
import { ensureStaffMatricule } from "@/lib/matriculeServer";

export const dynamic = "force-dynamic";

const fail = (error: any) => {
  if (!(error instanceof AuthError)) console.error("Engagements API error:", error);
  return NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });
};

/** Engagement forms hold contract and salary data: the administration and the Directeur Général only. */
export async function GET(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    await getStaffCaller(bearer(request), "hr.prepare");
    const snap = await getAdminDb().collection("engagements").limit(1000).get();
    const engagements = snap.docs.map((d) => toEngagement(d.id, d.data())).sort((a, b) => (b.createdAt || "").localeCompare(a.createdAt || ""));
    return NextResponse.json({ engagements });
  } catch (error) {
    return fail(error);
  }
}

/** Creates a form (draft). The number is given at once. The trail never carries the salary. */
export async function POST(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request), "hr.prepare");
    const cleaned = cleanEngagement(await request.json().catch(() => ({})));
    if ("error" in cleaned) return NextResponse.json({ error: cleaned.error }, { status: 400 });
    const number = await nextEngagementNumber();
    const employeeNo = cleaned.fields.staffUid ? (await ensureStaffMatricule(String(cleaned.fields.staffUid))) || "" : "";
    const doc = { ...cleaned.fields, employeeNo, number, status: "draft", createdByName: caller.name, createdByUid: caller.uid, createdAt: new Date() };
    const ref = await getAdminDb().collection("engagements").add(doc);
    const who = `${cleaned.fields.firstName} ${cleaned.fields.lastName}`;
    await logTrail(caller, { action: "engagement.create", summary: `A établi le formulaire d'engagement ${number} de ${who} (${cleaned.fields.jobTitle})`, department: cleaned.fields.department === "direction" ? null : (cleaned.fields.department as any), target: { type: "engagement", id: ref.id, label: who } });
    return NextResponse.json({ engagement: toEngagement(ref.id, doc) });
  } catch (error) {
    return fail(error);
  }
}
