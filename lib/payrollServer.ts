import "server-only";
import { Resend } from "resend";
import { getAdminDb } from "@/lib/firebase-admin";
import { getApprovalSettings } from "@/lib/approval";
import { ensureStaffMatricule } from "@/lib/matriculeServer";
import { mailFrom } from "@/lib/mailFrom";
import { sendWithText } from "@/lib/mailText";
import { salaryFor } from "@/lib/engagement";
import { DEFAULT_PAYROLL_SETTINGS, computePayslip, monthLabel, prorata, type PayCurrency, type PayLine, type Payslip, type PayrollSettings } from "@/lib/payroll";

const iso = (v: any): string => (v?.toDate ? v.toDate().toISOString() : v ? String(v) : "");
const num = (v: unknown, min: number, max: number, fallback: number) => {
  const n = Number(v);
  return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
};

export async function getPayrollSettings(): Promise<PayrollSettings> {
  const d = (await getAdminDb().collection("settings").doc("payroll").get()).data() || {};
  const approval = await getApprovalSettings();
  return {
    statutoryEnabled: typeof d.statutoryEnabled === "boolean" ? d.statutoryEnabled : DEFAULT_PAYROLL_SETTINGS.statutoryEnabled,
    cnssEmployeePct: num(d.cnssEmployeePct, 0, 50, DEFAULT_PAYROLL_SETTINGS.cnssEmployeePct),
    cnssEmployerPct: num(d.cnssEmployerPct, 0, 50, DEFAULT_PAYROLL_SETTINGS.cnssEmployerPct),
    iprEnabled: d.iprEnabled !== false,
    dependantReductionPct: num(d.dependantReductionPct, 0, 20, DEFAULT_PAYROLL_SETTINGS.dependantReductionPct),
    cdfPerUsd: approval.cdfPerUsd, // one exchange rate for the whole site
  };
}

export async function savePayrollSettings(input: any, by: string): Promise<PayrollSettings> {
  const cur = await getPayrollSettings();
  const next = {
    statutoryEnabled: typeof input?.statutoryEnabled === "boolean" ? input.statutoryEnabled : cur.statutoryEnabled,
    cnssEmployeePct: input?.cnssEmployeePct === undefined ? cur.cnssEmployeePct : num(input.cnssEmployeePct, 0, 50, NaN),
    cnssEmployerPct: input?.cnssEmployerPct === undefined ? cur.cnssEmployerPct : num(input.cnssEmployerPct, 0, 50, NaN),
    iprEnabled: typeof input?.iprEnabled === "boolean" ? input.iprEnabled : cur.iprEnabled,
    dependantReductionPct: input?.dependantReductionPct === undefined ? cur.dependantReductionPct : num(input.dependantReductionPct, 0, 20, NaN),
  };
  if (![next.cnssEmployeePct, next.cnssEmployerPct, next.dependantReductionPct].every(Number.isFinite)) throw new Error("Taux invalide.");
  await getAdminDb().collection("settings").doc("payroll").set({ ...next, updatedAt: new Date().toISOString(), updatedBy: by }, { merge: true });
  return getPayrollSettings();
}

export function toPayslip(id: string, d: any): Payslip {
  return {
    id,
    month: d.month,
    status: d.status || "draft",
    uid: d.uid || "",
    engagementId: d.engagementId || "",
    name: d.name || "",
    matricule: d.matricule || "",
    jobTitle: d.jobTitle || "",
    department: d.department || "",
    currency: d.currency === "CDF" ? "CDF" : "USD",
    dependants: Number(d.dependants) || 0,
    earnings: Array.isArray(d.earnings) ? d.earnings : [],
    deductions: Array.isArray(d.deductions) ? d.deductions : [],
    gross: Number(d.gross) || 0,
    totalDeductions: Number(d.totalDeductions) || 0,
    net: Number(d.net) || 0,
    employerCnss: Number(d.employerCnss) || 0,
    allDeductionLines: Array.isArray(d.allDeductionLines) ? d.allDeductionLines : [],
    paymentMode: d.paymentMode || "",
    paymentRef: d.paymentRef || undefined,
    paidAt: d.paidAt || undefined,
  };
}

/** The numbers of a payslip, worked out from its typed lines and the current rates. */
export function figures(slip: { currency: PayCurrency; earnings: PayLine[]; deductions: PayLine[]; dependants: number }, settings: PayrollSettings) {
  const r = computePayslip({ ...slip, settings });
  return { gross: r.gross, totalDeductions: r.totalDeductions, net: r.net, employerCnss: r.employer.cnss, allDeductionLines: r.lines.deductions };
}

export const cleanLines = (v: unknown, max = 12): PayLine[] =>
  (Array.isArray(v) ? v : [])
    .slice(0, max)
    .map((l: any) => ({ label: String(l?.label ?? "").replace(/\s+/g, " ").trim().slice(0, 60), amount: Math.round((Number(l?.amount) || 0) * 100) / 100 }))
    .filter((l) => l.label && l.amount > 0 && l.amount < 1e10);

/**
 * Prepares (or completes) the payslips of a month from the engagement forms: everyone whose engagement is in progress
 * during the month, with the salary of the form, prorated by calendar days for someone who starts or leaves in the month.
 */
export async function preparePayslips(month: string, by: string): Promise<{ created: number; skipped: string[] }> {
  const db = getAdminDb();
  const settings = await getPayrollSettings();
  const first = `${month}-01`;
  const last = `${month}-${String(new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate()).padStart(2, "0")}`;
  const engagements = (await db.collection("engagements").get()).docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
  let created = 0;
  const skipped: string[] = [];
  for (const e of engagements) {
    const endedAt = e.status === "ended" ? e.endedAt : "";
    if (e.status !== "signed" && !(e.status === "ended" && endedAt && endedAt >= first)) continue;
    if (!e.startDate || e.startDate > last) continue;
    const end = e.endDate && endedAt ? (e.endDate < endedAt ? e.endDate : endedAt) : e.endDate || endedAt || "";
    if (end && end < first) continue;
    const id = `${month}_${e.id}`;
    if ((await db.collection("payslips").doc(id).get()).exists) continue;
    const inForce = salaryFor({ salaryAmount: e.salaryAmount || "", salaryCurrency: e.salaryCurrency === "CDF" ? "CDF" : "USD", salaryHistory: Array.isArray(e.salaryHistory) ? e.salaryHistory : [] }, month);
    const salary = inForce.amount;
    const who = `${e.firstName} ${e.lastName}`.trim();
    if (!(salary > 0)) {
      skipped.push(`${who} (pas de rémunération sur son formulaire d'engagement)`);
      continue;
    }
    const currency: PayCurrency = inForce.currency;
    const pr = prorata(month, e.startDate, end || undefined);
    const base = pr.days < pr.of ? Math.round(((salary * pr.days) / pr.of) * 100) / 100 : salary;
    const earnings: PayLine[] = [{ label: pr.days < pr.of ? `Salaire de base (prorata ${pr.days}/${pr.of} jours)` : "Salaire de base", amount: base }];
    const matricule = e.employeeNo || (e.staffUid ? (await ensureStaffMatricule(e.staffUid)) || "" : "");
    const slip = { currency, earnings, deductions: [] as PayLine[], dependants: 0 };
    await db.collection("payslips").doc(id).set({
      month, status: "draft", uid: e.staffUid || "", engagementId: e.id, name: `${e.lastName} ${e.middleName || ""} ${e.firstName}`.replace(/\s+/g, " ").trim(),
      matricule, jobTitle: e.jobTitle || "", department: e.department || "", currency, dependants: 0, earnings, deductions: [], paymentMode: e.paymentMode || "",
      ...figures(slip, settings), createdBy: by, createdAt: new Date(),
    });
    created++;
  }
  // Nobody is forgotten silently: an active account with no signed engagement gets no salary, and the administration is told.
  const staff = (await db.collection("staff").get()).docs.map((d) => ({ id: d.id, ...(d.data() as any) })).filter((s) => s.active !== false && s.role !== "auditor");
  for (const s of staff) {
    const mine = engagements.filter((e) => e.staffUid === s.id);
    if (mine.some((e) => e.status === "signed" || (e.status === "ended" && e.endedAt && e.endedAt >= first))) continue;
    skipped.push(`${s.name} (${mine.length ? "engagement non signé" : "aucun formulaire d'engagement"} : pas de salaire enregistré)`);
  }
  return { created, skipped };
}

const ACCOUNT_OF: Record<string, "cash" | "mobile" | "bank"> = { "Espèces": "cash", "Mobile money": "mobile", "Virement bancaire": "bank" };

/** Records the salaries paid in the money journal (one line per department, currency and way of paying) so finance and audit see them. */
export async function postPayrollToLedger(month: string, payDate: string, slips: Payslip[], by: { email: string; uid: string; name: string }): Promise<number> {
  const db = getAdminDb();
  const groups = new Map<string, { department: string; currency: PayCurrency; account: string; total: number; n: number }>();
  for (const s of slips) {
    const account = ACCOUNT_OF[s.paymentMode] || "cash";
    const key = `${s.department}|${s.currency}|${account}`;
    const g = groups.get(key) ?? { department: s.department || "academia", currency: s.currency, account, total: 0, n: 0 };
    g.total = Math.round((g.total + s.net) * 100) / 100;
    g.n++;
    groups.set(key, g);
  }
  for (const g of groups.values()) {
    if (!(g.total > 0)) continue;
    await db.collection("ledger").add({
      type: "expense", account: g.account, toAccount: null, amount: g.total, currency: g.currency, date: payDate, category: "Salaires",
      description: `Paie de ${monthLabel(month)} (${g.n} agent${g.n > 1 ? "s" : ""})`, party: "Personnel", details: null, voided: false,
      createdAt: new Date(), createdBy: by.email, createdByUid: by.uid, createdByName: by.name, department: g.department, payrollMonth: month,
    });
  }
  return groups.size;
}

/** Tells each paid employee, by e-mail, that the payslip is available (the workspace also shows it). Never blocks the payment. */
export async function notifyPaid(month: string, slips: Payslip[]): Promise<number> {
  if (!process.env.RESEND_API_KEY) return 0;
  const db = getAdminDb();
  const resend = new Resend(process.env.RESEND_API_KEY);
  const SITE = process.env.NEXT_PUBLIC_SITE_URL || "https://bmcorporation-cd.com";
  let sent = 0;
  for (const s of slips) {
    if (!s.uid) continue;
    try {
      const email = (await db.collection("staff").doc(s.uid).get()).data()?.email;
      if (!email) continue;
      const { error } = await sendWithText(resend, {
        from: mailFrom("BM Corporation"),
        to: email,
        subject: `Votre fiche de paie de ${monthLabel(month)} est disponible`,
        html: `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#333"><h2 style="color:#7a1f2b">Bonjour ${s.name.split(" ")[0]},</h2><p>Votre salaire de <b>${monthLabel(month)}</b> a été payé. Votre fiche de paie est disponible dans votre espace, rubrique <b>Ma paie</b>.</p><p style="margin:24px 0"><a href="${SITE}/admin?tab=mypay" style="background:#7a1f2b;color:#fff;padding:12px 24px;border-radius:10px;text-decoration:none;font-weight:bold">Voir ma fiche de paie</a></p><p style="font-size:12px;color:#777">Document confidentiel. Brightened Mind Corporation</p></div>`,
      });
      if (!error) {
        sent++;
        await db.collection("payslips").doc(s.id).update({ notifiedAt: new Date().toISOString() });
      }
    } catch (error) {
      console.error("Payslip e-mail failed (non-fatal):", error);
    }
  }
  return sent;
}

export interface RosterRow {
  key: string;
  name: string;
  jobTitle: string;
  department: string;
  hasAccount: boolean;
  /** payslip = already has a payslip this month; ready = will get one when the payroll is prepared; missing = will NOT be paid until fixed. */
  state: "payslip" | "ready" | "missing";
  reason: string;
  salary?: { amount: number; currency: PayCurrency };
}

/**
 * Everybody the company knows, and whether they will be paid for a month. The payroll page always shows this list, so the
 * administration sees who is on it and who is missing (and why) before anything is prepared.
 */
export async function rosterFor(month: string): Promise<RosterRow[]> {
  const db = getAdminDb();
  const first = `${month}-01`;
  const last = `${month}-${String(new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate()).padStart(2, "0")}`;
  const [engSnap, staffSnap, slipSnap] = await Promise.all([db.collection("engagements").get(), db.collection("staff").get(), db.collection("payslips").where("month", "==", month).get()]);
  const engagements = engSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
  const slipOf = new Set(slipSnap.docs.map((d) => d.data().engagementId));
  const rows: RosterRow[] = [];
  const covered = new Set<string>();
  for (const e of engagements) {
    const who = `${e.lastName} ${e.middleName || ""} ${e.firstName}`.replace(/\s+/g, " ").trim();
    const base = { key: e.id, name: who, jobTitle: e.jobTitle || "", department: e.department || "", hasAccount: Boolean(e.staffUid) };
    if (e.staffUid) covered.add(e.staffUid);
    const ended = e.status === "ended";
    if (ended && !(e.endedAt && e.endedAt >= first)) continue; // left before this month
    if (e.startDate && e.startDate > last) continue; // starts after this month
    if (e.status === "draft") {
      rows.push({ ...base, state: "missing", reason: "Engagement pas encore signé : enregistrez sa signature (onglet Engagements ou Rémunérations)." });
      continue;
    }
    const inForce = salaryFor({ salaryAmount: e.salaryAmount || "", salaryCurrency: e.salaryCurrency === "CDF" ? "CDF" : "USD", salaryHistory: Array.isArray(e.salaryHistory) ? e.salaryHistory : [] }, month);
    if (!(inForce.amount > 0)) {
      rows.push({ ...base, state: "missing", reason: "Aucun salaire de base enregistré : renseignez-le dans Rémunérations." });
      continue;
    }
    rows.push({ ...base, state: slipOf.has(e.id) ? "payslip" : "ready", reason: slipOf.has(e.id) ? "Fiche de paie préparée." : "Sera payé : fiche créée à la préparation de la paie.", salary: inForce });
  }
  for (const d of staffSnap.docs) {
    const s = d.data() as any;
    if (s.active === false || s.role === "auditor" || covered.has(d.id)) continue;
    rows.push({ key: `acct-${d.id}`, name: s.name, jobTitle: s.jobTitle || "", department: s.department || "", hasAccount: true, state: "missing", reason: "Aucun formulaire d'engagement : sans salaire enregistré, cette personne n'est pas payée. Renseignez-le dans Rémunérations." });
  }
  const rank = { missing: 0, ready: 1, payslip: 2 } as const;
  return rows.sort((a, b) => rank[a.state] - rank[b.state] || a.name.localeCompare(b.name));
}
