import { NextResponse } from "next/server";
import { isAdminConfigured, getAdminDb } from "@/lib/firebase-admin";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { getStaffCaller } from "@/lib/staffAuth";
import { logTrail } from "@/lib/auditTrail";
import { can, isDepartment } from "@/lib/roles";
import { addMonths, cleanCardInput, isDate, newVerifyCode, nextCardNumber, toCard } from "@/lib/serviceCardsServer";

export const dynamic = "force-dynamic";

const fail = (error: any) => {
  if (!(error instanceof AuthError)) console.error("Cards API error:", error);
  return NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });
};

/** The DG sees every card; anybody else only the requests they made themselves. */
export async function GET(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request), "cards.request");
    const col = getAdminDb().collection("serviceCards");
    const snap = can(caller.role, "cards.manage") ? await col.limit(1000).get() : await col.where("requestedByUid", "==", caller.uid).limit(300).get();
    const cards = snap.docs.map((d) => toCard(d.id, d.data())).sort((a, b) => (b.requestedAt || "").localeCompare(a.requestedAt || ""));
    return NextResponse.json({ cards });
  } catch (error) {
    return fail(error);
  }
}

/**
 * A team member submits a request (status "submitted", it waits for the administration). The Directeur Général creates
 * a card directly: it is approved at once, with its number, ready to print.
 */
export async function POST(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request), "cards.request");
    const body = await request.json().catch(() => ({}));
    const cleaned = cleanCardInput(body);
    if ("error" in cleaned) return NextResponse.json({ error: cleaned.error }, { status: 400 });

    // Directors and agents request for their own department; the DG chooses (including the general management).
    const department = can(caller.role, "cards.manage") ? (isDepartment(body.department) || body.department === "direction" ? String(body.department) : "") : caller.department || "";
    if (!department) return NextResponse.json({ error: "Choisissez le département." }, { status: 400 });

    const now = new Date();
    const base = { ...cleaned.fields, department, requestedByUid: caller.uid, requestedByName: caller.name, requestedAt: now, printCount: 0 };
    let doc: Record<string, unknown>;
    if (can(caller.role, "cards.manage")) {
      const validUntil = isDate(body.validUntil) ? String(body.validUntil) : addMonths(24);
      doc = { ...base, status: "approved", direct: true, number: await nextCardNumber(), verifyCode: newVerifyCode(), validUntil, decidedByName: caller.name, decidedAt: now };
    } else {
      doc = { ...base, status: "submitted", direct: false };
    }
    const ref = await getAdminDb().collection("serviceCards").add(doc);
    const who = `${cleaned.fields.firstName} ${cleaned.fields.lastName}`;
    await logTrail(caller, {
      action: can(caller.role, "cards.manage") ? "card.create" : "card.request",
      summary: can(caller.role, "cards.manage") ? `A créé la carte de service de ${who} (${doc.number})` : `A demandé une carte de service pour ${who} (${cleaned.fields.jobTitle})`,
      department: department === "direction" ? null : (department as any),
      target: { type: "card", id: ref.id, label: who },
    });
    return NextResponse.json({ card: toCard(ref.id, doc) });
  } catch (error) {
    return fail(error);
  }
}
