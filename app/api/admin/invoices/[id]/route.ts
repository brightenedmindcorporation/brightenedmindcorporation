import { NextResponse } from "next/server";
import { isAdminConfigured, getAdminDb } from "@/lib/firebase-admin";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { assertDepartment, canSee, getStaffCaller } from "@/lib/staffAuth";
import { logTrail } from "@/lib/auditTrail";
import { can, oversees } from "@/lib/roles";
import { toInvoice } from "@/lib/invoicesServer";

export const dynamic = "force-dynamic";

const text = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);

/**
 * Two kinds of change, never mixed:
 *  - { auditStatus, auditNote }  the audit firm (or the DG) reviews the invoice; the invoice itself is untouched.
 *  - { action: "void" | "restore", reason } the DG or the director of its department cancels it (kept, never deleted).
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request), "invoices.read");
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const ref = getAdminDb().collection("invoices").doc(id);
    const snap = await ref.get();
    if (!snap.exists) return NextResponse.json({ error: "Facture introuvable." }, { status: 404 });
    const d = snap.data()!;
    if (!canSee(caller, { department: d.department, actorUid: d.createdByUid })) throw new AuthError("Non autorisé.", 403);
    const label = `${d.number} — ${d.party}`;

    if (body.auditStatus !== undefined) {
      if (!can(caller.role, "audit.review")) throw new AuthError("Seuls le cabinet d'audit et le DG contrôlent les factures.", 403);
      if (!["none", "checked", "to_justify"].includes(body.auditStatus)) return NextResponse.json({ error: "Statut invalide." }, { status: 400 });
      const note = text(body.auditNote, 400);
      if (body.auditStatus === "to_justify" && !note) return NextResponse.json({ error: "Indiquez ce qu'il faut justifier." }, { status: 400 });
      await ref.update({ auditStatus: body.auditStatus, auditNote: note, auditedBy: caller.name, auditedAt: new Date() });
      await logTrail(caller, {
        action: "invoice.audit",
        summary: `A marqué la facture ${label} : ${body.auditStatus === "checked" ? "contrôlée" : body.auditStatus === "to_justify" ? "à justifier" : "contrôle retiré"}${note ? ` — ${note}` : ""}`,
        department: d.department,
        target: { type: "invoice", id, label: d.number },
      });
    } else if (body.action === "void" || body.action === "restore") {
      if (!oversees(caller.role)) {
        if (caller.role !== "director") throw new AuthError("Seul le directeur du département ou la direction peut annuler une facture.", 403);
        assertDepartment(caller, d.department);
      }
      const reason = text(body.reason, 200);
      if (body.action === "void" && !reason) return NextResponse.json({ error: "Indiquez le motif de l'annulation." }, { status: 400 });
      await ref.update(body.action === "void" ? { voided: true, voidReason: reason } : { voided: false, voidReason: "" });
      await logTrail(caller, {
        action: body.action === "void" ? "invoice.void" : "invoice.restore",
        summary: `${body.action === "void" ? "A annulé" : "A rétabli"} la facture ${label}${reason ? ` — motif : ${reason}` : ""}`,
        department: d.department,
        target: { type: "invoice", id, label: d.number },
      });
    } else {
      return NextResponse.json({ error: "Rien à modifier." }, { status: 400 });
    }
    return NextResponse.json({ invoice: toInvoice(id, (await ref.get()).data()) });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });
  }
}
