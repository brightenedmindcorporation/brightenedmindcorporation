import { NextResponse } from "next/server";
import { isAdminConfigured, getAdminDb } from "@/lib/firebase-admin";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { getStaffCaller } from "@/lib/staffAuth";
import { logTrail } from "@/lib/auditTrail";
import { can } from "@/lib/roles";
import { cleanEngagement, toEngagement } from "@/lib/engagementsServer";

export const dynamic = "force-dynamic";

const text = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const isDate = (v: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(v)) && !isNaN(new Date(`${v}T12:00:00`).getTime());

/**
 * draft → signed → ended. A form can be corrected only while it is a draft; once signed it is a record: it is
 * ended (with a reason), never rewritten. Everything is written in the trail, without the salary.
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request), "hr.prepare");
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const ref = getAdminDb().collection("engagements").doc(id);
    const snap = await ref.get();
    if (!snap.exists) return NextResponse.json({ error: "Formulaire introuvable." }, { status: 404 });
    const d = snap.data()!;
    const who = `${d.firstName} ${d.lastName}`;
    const dept = d.department === "direction" ? null : d.department;
    const log = (action: string, summary: string) => logTrail(caller, { action, summary, department: dept, target: { type: "engagement", id, label: who } });

    if (body.action === "update") {
      if (d.status !== "draft") return NextResponse.json({ error: "Un formulaire signé ne se modifie plus : terminez-le et établissez-en un nouveau." }, { status: 400 });
      const cleaned = cleanEngagement({ ...d, ...body });
      if ("error" in cleaned) return NextResponse.json({ error: cleaned.error }, { status: 400 });
      await ref.update(cleaned.fields);
      await log("engagement.update", `A corrigé le formulaire d'engagement ${d.number} de ${who}`);
    } else if (body.action === "sign") {
      if (!can(caller.role, "hr.manage", caller.department)) throw new AuthError("La signature d'un engagement est enregistrée par le directeur des ressources humaines ou la direction.", 403);
      if (d.status !== "draft") return NextResponse.json({ error: "Ce formulaire est déjà signé." }, { status: 400 });
      const signedAt = isDate(body.signedAt) ? String(body.signedAt) : new Date().toISOString().slice(0, 10);
      await ref.update({ status: "signed", signedAt });
      await log("engagement.sign", `A enregistré la signature du formulaire d'engagement ${d.number} de ${who} (${signedAt})`);
    } else if (body.action === "end") {
      if (!can(caller.role, "hr.manage", caller.department)) throw new AuthError("Mettre fin à un engagement revient au directeur des ressources humaines ou à la direction.", 403);
      if (d.status !== "signed") return NextResponse.json({ error: "Seul un engagement en cours peut être terminé." }, { status: 400 });
      const reason = text(body.reason, 200);
      if (!reason) return NextResponse.json({ error: "Indiquez le motif (fin de contrat, démission, licenciement…)." }, { status: 400 });
      const endedAt = isDate(body.endedAt) ? String(body.endedAt) : new Date().toISOString().slice(0, 10);
      await ref.update({ status: "ended", endedAt, endReason: reason });
      await log("engagement.end", `A mis fin à l'engagement ${d.number} de ${who} (${endedAt}) — motif : ${reason}`);
    } else if (body.action === "raise") {
      if (!can(caller.role, "hr.manage", caller.department)) throw new AuthError("Un avenant de salaire est enregistré par le directeur des ressources humaines ou la direction.", 403);
      if (d.status !== "signed") return NextResponse.json({ error: "Un avenant ne se fait que sur un engagement signé en cours." }, { status: 400 });
      const fromMonth = String(body.fromMonth || "");
      const yearAgo = new Date(Date.now() - 366 * 86_400_000).toISOString().slice(0, 7);
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(fromMonth) || fromMonth < yearAgo) return NextResponse.json({ error: "Indiquez le mois à partir duquel le nouveau salaire s'applique (au plus 12 mois en arrière)." }, { status: 400 });
      const amount = Math.round(Number(body.amount) * 100) / 100;
      if (!Number.isFinite(amount) || amount <= 0 || amount >= 1e9) return NextResponse.json({ error: "Montant invalide." }, { status: 400 });
      const currency = body.currency === "CDF" ? "CDF" : "USD";
      const history = Array.isArray(d.salaryHistory) ? d.salaryHistory : [];
      await ref.update({ salaryHistory: [...history.filter((h: any) => h.fromMonth !== fromMonth), { fromMonth, amount: String(amount), currency, reason: text(body.reason, 120), by: caller.name }] });
      await log("engagement.raise", `A enregistré un avenant de rémunération pour ${who} (à partir de ${fromMonth})${text(body.reason, 120) ? ` — ${text(body.reason, 120)}` : ""}`);
    } else if (body.action === "delete") {
      if (d.status !== "draft") return NextResponse.json({ error: "Seul un brouillon peut être supprimé." }, { status: 400 });
      await ref.delete();
      await log("engagement.delete", `A supprimé le brouillon d'engagement ${d.number} de ${who}`);
      return NextResponse.json({ ok: true });
    } else {
      return NextResponse.json({ error: "Action inconnue." }, { status: 400 });
    }
    return NextResponse.json({ engagement: toEngagement(id, (await ref.get()).data()) });
  } catch (error: any) {
    if (!(error instanceof AuthError)) console.error("Engagement update failed:", error);
    return NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });
  }
}
