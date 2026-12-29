import { NextResponse } from "next/server";
import { isAdminConfigured, getAdminDb } from "@/lib/firebase-admin";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { getStaffCaller } from "@/lib/staffAuth";
import { logTrail } from "@/lib/auditTrail";
import { can, isDepartment } from "@/lib/roles";
import { addMonths, cleanCardInput, isDate, matriculeForCard, newVerifyCode, nextCardNumber, toCard } from "@/lib/serviceCardsServer";
import { createNotification } from "@/lib/notifications";

export const dynamic = "force-dynamic";

const text = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);

/**
 * The life of a card. Only the administration (DG) approves, refuses, prints and revokes: that is its monopoly.
 * The person who asked may correct or withdraw their request while it still waits.
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request), "cards.request");
    const isDG = can(caller.role, "cards.manage");
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const ref = getAdminDb().collection("serviceCards").doc(id);
    const snap = await ref.get();
    if (!snap.exists) return NextResponse.json({ error: "Carte introuvable." }, { status: 404 });
    const d = snap.data()!;
    const own = d.requestedByUid === caller.uid;
    if (!isDG && !own) throw new AuthError("Non autorisé.", 403);
    const who = `${d.firstName} ${d.lastName}`;
    const dept = d.department === "direction" ? null : d.department;
    const now = new Date();
    const log = (action: string, summary: string) => logTrail(caller, { action, summary, department: dept, target: { type: "card", id, label: who } });

    switch (body.action) {
      case "approve": {
        if (!isDG) throw new AuthError("Seule l'administration approuve les cartes.", 403);
        if (d.status !== "submitted") return NextResponse.json({ error: "Cette demande n'est pas en attente." }, { status: 400 });
        // A card is only made for a person whose identity document has been verified (number compared with the photo).
        if (d.holderUid) {
          const idStatus = (await getAdminDb().collection("staffProfiles").doc(d.holderUid).get()).data()?.idStatus;
          if (idStatus !== "verified") return NextResponse.json({ error: `Vérifiez d'abord la pièce d'identité de ${who} : onglet Équipe, « Voir le dossier », puis « Conforme ».` }, { status: 400 });
        }
        const number = await nextCardNumber();
        const validUntil = isDate(body.validUntil) ? String(body.validUntil) : addMonths(24);
        await ref.update({ status: "approved", number, verifyCode: newVerifyCode(), validUntil, decidedByName: caller.name, decidedAt: now, decisionNote: "" });
        await log("card.approve", `A approuvé la carte de service de ${who} (${number})`);
        if (d.requestedByUid) await createNotification({ audience: d.requestedByUid, type: "card", title: "Carte de service approuvée", message: `La carte de ${who} est approuvée (${number}). L'administration va l'imprimer.`, link: "/admin?tab=cards" }).catch(() => {});
        break;
      }
      case "refuse": {
        if (!isDG) throw new AuthError("Seule l'administration refuse les cartes.", 403);
        const note = text(body.reason, 200);
        if (!note) return NextResponse.json({ error: "Indiquez le motif du refus." }, { status: 400 });
        if (!["submitted", "approved"].includes(d.status)) return NextResponse.json({ error: "Cette carte ne peut plus être refusée." }, { status: 400 });
        await ref.update({ status: "refused", decidedByName: caller.name, decidedAt: now, decisionNote: note });
        await log("card.refuse", `A refusé la carte de service de ${who} — motif : ${note}`);
        if (d.requestedByUid) await createNotification({ audience: d.requestedByUid, type: "card", title: "Carte de service refusée", message: `La carte de ${who} n'a pas été approuvée : ${note}`, link: "/admin?tab=cards" }).catch(() => {});
        break;
      }
      case "print": {
        if (!isDG) throw new AuthError("Seule l'administration imprime les cartes.", 403);
        if (!["approved", "issued"].includes(d.status)) return NextResponse.json({ error: "Seule une carte approuvée peut être imprimée." }, { status: 400 });
        await ref.update({ status: "issued", issuedAt: d.issuedAt || now, printCount: (d.printCount || 0) + 1 });
        await log("card.print", `A imprimé la carte de service de ${who} (${d.number})${d.status === "issued" ? " — réimpression" : ""}`);
        break;
      }
      case "revoke": {
        if (!isDG) throw new AuthError("Seule l'administration révoque une carte.", 403);
        const note = text(body.reason, 200);
        if (!note) return NextResponse.json({ error: "Indiquez le motif (perte, départ, remplacement…)." }, { status: 400 });
        if (!["approved", "issued"].includes(d.status)) return NextResponse.json({ error: "Cette carte ne peut pas être révoquée." }, { status: 400 });
        await ref.update({ status: "revoked", decidedByName: caller.name, decidedAt: now, decisionNote: note });
        await log("card.revoke", `A révoqué la carte de service de ${who} (${d.number}) — motif : ${note}`);
        break;
      }
      case "withdraw": {
        if (!own || d.status !== "submitted") return NextResponse.json({ error: "Seule votre demande en attente peut être retirée." }, { status: 400 });
        await ref.update({ status: "withdrawn", decidedAt: now });
        await log("card.withdraw", `A retiré sa demande de carte de service pour ${who}`);
        break;
      }
      case "update": {
        // The administration corrects any card that is not yet printed; the requester only their own waiting request.
        const editable = isDG ? ["submitted", "approved"].includes(d.status) : own && d.status === "submitted";
        if (!editable) return NextResponse.json({ error: "Cette carte ne peut plus être modifiée." }, { status: 400 });
        const cleaned = cleanCardInput({ ...d, ...body });
        if ("error" in cleaned) return NextResponse.json({ error: cleaned.error }, { status: 400 });
        const patch: Record<string, unknown> = { ...cleaned.fields };
        // The matricule follows the person: kept as it is, unless the card now belongs to another member of the team.
        const holderChanged = String(cleaned.fields.holderUid || "") !== String(d.holderUid || "");
        if (!d.employeeNo || (holderChanged && cleaned.fields.holderUid)) patch.employeeNo = await matriculeForCard(String(cleaned.fields.holderUid || ""));
        if (isDG) {
          if (isDepartment(body.department) || body.department === "direction") patch.department = body.department;
          if (isDate(body.validUntil)) patch.validUntil = body.validUntil;
        }
        await ref.update(patch);
        await log("card.update", `A corrigé la demande de carte de service de ${who}`);
        break;
      }
      default:
        return NextResponse.json({ error: "Action inconnue." }, { status: 400 });
    }
    return NextResponse.json({ card: toCard(id, (await ref.get()).data()) });
  } catch (error: any) {
    if (!(error instanceof AuthError)) console.error("Card update failed:", error);
    return NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });
  }
}
