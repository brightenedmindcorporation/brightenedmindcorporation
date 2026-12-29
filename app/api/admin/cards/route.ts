import { NextResponse } from "next/server";
import { isAdminConfigured, getAdminDb } from "@/lib/firebase-admin";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { getStaffCaller } from "@/lib/staffAuth";
import { logTrail } from "@/lib/auditTrail";
import { can, isDepartment } from "@/lib/roles";
import { addMonths, cleanCardInput, findHolderByName, isDate, matriculeForCard, newVerifyCode, nextCardNumber, toCard } from "@/lib/serviceCardsServer";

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
    let docs;
    if (can(caller.role, "cards.manage")) {
      docs = (await col.limit(1000).get()).docs;
    } else {
      // My own requests, plus the cards made for me (visible as soon as the administration has approved them).
      const [asked, mine] = await Promise.all([col.where("requestedByUid", "==", caller.uid).limit(300).get(), col.where("holderUid", "==", caller.uid).limit(50).get()]);
      const byId = new Map(asked.docs.map((d) => [d.id, d]));
      for (const d of mine.docs) if (!byId.has(d.id) && ["approved", "issued"].includes(d.data().status)) byId.set(d.id, d);
      docs = [...byId.values()];
    }
    // Cards made before matricules existed (or typed by hand) are completed now: the person they belong to is found
    // when it is unambiguous, and the matricule is the one of that person's account.
    let staffDocs: { id: string; name?: string; active?: boolean; role?: string }[] | null = null;
    // The rows are kept as plain objects so that what is completed here is what is sent back at once (a snapshot read
    // again would still show the old values on this very first answer).
    const rows = docs.map((d) => ({ ref: d.ref, id: d.id, data: { ...d.data() } as Record<string, any> }));
    for (const row of rows) {
      const data = row.data;
      if (["refused", "withdrawn"].includes(data.status)) continue;
      try {
        const patch: Record<string, unknown> = {};
        if (!data.holderUid) {
          staffDocs ??= (await getAdminDb().collection("staff").get()).docs.map((x) => ({ id: x.id, ...(x.data() as any) }));
          const found = await findHolderByName(data, staffDocs);
          if (found) {
            patch.holderUid = found;
            data.holderUid = found;
            // The card now belongs to that account: its matricule replaces any number given before.
            patch.employeeNo = await matriculeForCard(found);
            data.employeeNo = patch.employeeNo;
          }
        }
        if (!data.employeeNo) {
          patch.employeeNo = await matriculeForCard(data.holderUid);
          data.employeeNo = patch.employeeNo;
        }
        if (Object.keys(patch).length) await row.ref.update(patch);
      } catch (error) {
        // A card that cannot be completed must never hide the others.
        console.error("Completing a service card failed (non-fatal):", row.id, error);
      }
    }
    const cards = rows.map((r) => toCard(r.id, r.data)).sort((a, b) => (b.requestedAt || "").localeCompare(a.requestedAt || ""));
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
    const employeeNo = await matriculeForCard(String(cleaned.fields.holderUid || ""));
    const base = { ...cleaned.fields, employeeNo, department, requestedByUid: caller.uid, requestedByName: caller.name, requestedAt: now, printCount: 0 };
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
