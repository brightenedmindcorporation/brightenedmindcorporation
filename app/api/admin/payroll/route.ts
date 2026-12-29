import { NextResponse } from "next/server";
import { isAdminConfigured, getAdminDb } from "@/lib/firebase-admin";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { getStaffCaller } from "@/lib/staffAuth";
import { logTrail } from "@/lib/auditTrail";
import { can } from "@/lib/roles";
import { getPayrollSettings, notifyPaid, postPayrollToLedger, preparePayslips, rosterFor, toPayslip, figures } from "@/lib/payrollServer";
import { monthLabel } from "@/lib/payroll";

export const dynamic = "force-dynamic";

const isMonth = (m: unknown): m is string => typeof m === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
const thisMonth = () => new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 7);
const fail = (error: any) => {
  if (!(error instanceof AuthError)) console.error("Payroll API error:", error);
  return NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });
};

async function load(month: string) {
  const db = getAdminDb();
  const [run, slips] = await Promise.all([db.collection("payrollRuns").doc(month).get(), db.collection("payslips").where("month", "==", month).get()]);
  const payslips = slips.docs.map((d) => toPayslip(d.id, d.data())).sort((a, b) => a.name.localeCompare(b.name));
  const r = run.data();
  const roster = await rosterFor(month);
  return { roster, run: r ? { month, status: r.status as "draft" | "validated" | "paid", preparedBy: r.preparedBy, validatedBy: r.validatedBy || "", paidBy: r.paidBy || "", payDate: r.payDate || "" } : null, payslips };
}

/** The payroll of one month. Salaries are confidential: the administration and the Directeur Général only. */
export async function GET(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    await getStaffCaller(bearer(request), "hr.prepare");
    const month = new URL(request.url).searchParams.get("month");
    if (!isMonth(month)) return NextResponse.json({ error: "Mois invalide." }, { status: 400 });
    return NextResponse.json({ ...(await load(month)), settings: await getPayrollSettings() });
  } catch (error) {
    return fail(error);
  }
}

/** Prepares the payslips of a month from the engagement forms (and completes them if someone was added since). */
export async function POST(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request), "hr.prepare");
    const { month } = await request.json().catch(() => ({}));
    if (!isMonth(month)) return NextResponse.json({ error: "Mois invalide." }, { status: 400 });
    if (month > thisMonth()) return NextResponse.json({ error: "On ne prépare pas la paie d'un mois à venir." }, { status: 400 });
    const db = getAdminDb();
    const runRef = db.collection("payrollRuns").doc(month);
    const run = (await runRef.get()).data();
    if (run && run.status !== "draft") return NextResponse.json({ error: `La paie de ${monthLabel(month)} est déjà ${run.status === "paid" ? "payée" : "validée"}.` }, { status: 400 });
    const result = await preparePayslips(month, caller.name);
    if (!run) await runRef.set({ month, status: "draft", preparedBy: caller.name, preparedAt: new Date().toISOString() });
    await logTrail(caller, { action: "payroll.prepare", summary: `A préparé la paie de ${monthLabel(month)} (${result.created} fiche${result.created > 1 ? "s" : ""} ajoutée${result.created > 1 ? "s" : ""})`, department: null });
    return NextResponse.json({ ...(await load(month)), settings: await getPayrollSettings(), created: result.created, skipped: result.skipped });
  } catch (error) {
    return fail(error);
  }
}

/** validate (draft → validated) · reopen (validated → draft) · pay (validated → paid: journal + notifications). */
export async function PATCH(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request), "hr.manage");
    const body = await request.json().catch(() => ({}));
    if (!isMonth(body.month)) return NextResponse.json({ error: "Mois invalide." }, { status: 400 });
    const month: string = body.month;
    const db = getAdminDb();
    const runRef = db.collection("payrollRuns").doc(month);
    const run = (await runRef.get()).data();
    if (!run) return NextResponse.json({ error: "Cette paie n'est pas encore préparée." }, { status: 404 });
    const slipsSnap = await db.collection("payslips").where("month", "==", month).get();
    const settings = await getPayrollSettings();
    const warnings: string[] = [];

    if (body.action === "validate") {
      if (run.status !== "draft") return NextResponse.json({ error: "La paie n'est pas en préparation." }, { status: 400 });
      if (slipsSnap.empty) return NextResponse.json({ error: "Aucune fiche à valider." }, { status: 400 });
      // The rates in force today are applied to every payslip before it is locked.
      for (const d of slipsSnap.docs) {
        const s = toPayslip(d.id, d.data());
        await d.ref.update({ ...figures({ currency: s.currency, earnings: s.earnings, deductions: s.deductions, dependants: s.dependants }, settings), status: "validated" });
      }
      await runRef.update({ status: "validated", validatedBy: caller.name, validatedAt: new Date().toISOString() });
      await logTrail(caller, { action: "payroll.validate", summary: `A validé la paie de ${monthLabel(month)} (${slipsSnap.size} fiche${slipsSnap.size > 1 ? "s" : ""})`, department: null });
    } else if (body.action === "reopen") {
      if (run.status !== "validated") return NextResponse.json({ error: "Seule une paie validée peut être rouverte." }, { status: 400 });
      for (const d of slipsSnap.docs) await d.ref.update({ status: "draft" });
      await runRef.update({ status: "draft", validatedBy: "", validatedAt: "" });
      await logTrail(caller, { action: "payroll.reopen", summary: `A rouvert la paie de ${monthLabel(month)} pour correction`, department: null });
    } else if (body.action === "pay") {
      if (run.status !== "validated") return NextResponse.json({ error: "Validez d'abord la paie." }, { status: 400 });
      const payDate = /^\d{4}-\d{2}-\d{2}$/.test(String(body.payDate)) ? String(body.payDate) : new Date().toISOString().slice(0, 10);
      if (payDate > new Date(Date.now() + 86_400_000).toISOString().slice(0, 10)) return NextResponse.json({ error: "La date de paiement ne peut pas être dans le futur." }, { status: 400 });
      const slips = slipsSnap.docs.map((d) => toPayslip(d.id, d.data()));
      const refs = (body.refs && typeof body.refs === "object" ? body.refs : {}) as Record<string, unknown>;
      for (const d of slipsSnap.docs) await d.ref.update({ status: "paid", paidAt: payDate, ...(typeof refs[d.id] === "string" && refs[d.id] ? { paymentRef: String(refs[d.id]).slice(0, 60) } : {}) });
      await runRef.update({ status: "paid", paidBy: caller.name, paidAt: new Date().toISOString(), payDate });
      let entries = 0;
      let emails = 0;
      try {
        entries = await postPayrollToLedger(month, payDate, slips.map((s) => ({ ...s, paidAt: payDate })), { email: caller.email, uid: caller.uid, name: caller.name });
      } catch (error) {
        console.error("Payroll ledger posting failed:", error);
        warnings.push("Le paiement est enregistré, mais l'écriture au journal des finances a échoué : saisissez-la à la main (catégorie « Salaires »).");
      }
      try {
        emails = await notifyPaid(month, slips);
      } catch (error) {
        console.error("Payroll notifications failed:", error);
      }
      await logTrail(caller, { action: "payroll.pay", summary: `A enregistré le paiement de la paie de ${monthLabel(month)} (${slips.length} fiche${slips.length > 1 ? "s" : ""}, ${entries} écriture${entries > 1 ? "s" : ""} au journal, ${emails} e-mail${emails > 1 ? "s" : ""} envoyé${emails > 1 ? "s" : ""})`, department: null });
    } else {
      return NextResponse.json({ error: "Action inconnue." }, { status: 400 });
    }
    return NextResponse.json({ ...(await load(month)), settings, warnings });
  } catch (error) {
    return fail(error);
  }
}
