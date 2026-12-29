import "server-only";
import { Resend } from "resend";
import { getAdminDb } from "@/lib/firebase-admin";
import { mailFrom } from "@/lib/mailFrom";
import { sendWithText } from "@/lib/mailText";
import { ROLE_LABELS, departmentLabel, oversees, type StaffRole } from "@/lib/roles";
import type { StaffCaller } from "@/lib/staffAuth";
import type { ActorStats, DeptStats, Money, ReportPeriod, TeamReport } from "@/lib/reports";

const ADMIN_EMAIL = "brightenedmindcorporation@gmail.com";
const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://bmcorporation-cd.com";
const TZ_HOURS = 2; // Lubumbashi
const DAY = 86_400_000;

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
/** Local "now" shifted so that the UTC getters read local time. */
const localNow = () => new Date(Date.now() + TZ_HOURS * 3600_000);
const addDays = (s: string, n: number) => ymd(new Date(new Date(`${s}T00:00:00Z`).getTime() + n * DAY));
/** Start of a local day, as the real instant. */
const dayStartIso = (s: string) => new Date(new Date(`${s}T00:00:00Z`).getTime() - TZ_HOURS * 3600_000).toISOString();

/** The last COMPLETE period before today, as inclusive local dates. */
export function lastCompletePeriod(period: ReportPeriod, today = ymd(localNow())): { from: string; to: string } {
  const t = new Date(`${today}T00:00:00Z`);
  if (period === "day") {
    const y = addDays(today, -1);
    return { from: y, to: y };
  }
  if (period === "week") {
    const dow = (t.getUTCDay() + 6) % 7; // Monday = 0
    const thisMonday = addDays(today, -dow);
    return { from: addDays(thisMonday, -7), to: addDays(thisMonday, -1) };
  }
  const first = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() - 1, 1));
  const last = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 0));
  return { from: ymd(first), to: ymd(last) };
}

/** The period of the given kind that contains a date (for "generate now" on a chosen date). */
export function periodContaining(period: ReportPeriod, date: string): { from: string; to: string } {
  const t = new Date(`${date}T00:00:00Z`);
  if (period === "day") return { from: date, to: date };
  if (period === "week") {
    const monday = addDays(date, -((t.getUTCDay() + 6) % 7));
    return { from: monday, to: addDays(monday, 6) };
  }
  return { from: ymd(new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth(), 1))), to: ymd(new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 0))) };
}

const zero = (): Money => ({ USD: 0, CDF: 0 });
const emptyDept = (): DeptStats => ({ income: zero(), expense: zero(), operations: 0, pendingApprovals: 0, refused: 0, studentsRegistered: 0, invoicesSale: 0, invoicesPurchase: 0, actions: 0 });
const iso = (v: any): string => (v?.toDate ? v.toDate().toISOString() : v ? String(v) : "");

export async function buildReport(period: ReportPeriod, from: string, to: string): Promise<TeamReport> {
  const db = getAdminDb();
  const startIso = dayStartIso(from);
  const endIso = dayStartIso(addDays(to, 1));

  const [trailSnap, ledgerSnap, invoiceSnap, paySnap, pendingSnap, allInvoicesSnap] = await Promise.all([
    db.collection("auditTrail").where("at", ">=", startIso).where("at", "<", endIso).get(),
    db.collection("ledger").where("date", ">=", from).where("date", "<=", to).get(),
    db.collection("invoices").where("date", ">=", from).where("date", "<=", to).get(),
    db.collection("payments").limit(1000).get(),
    db.collection("ledger").where("approval", "==", "pending").get(),
    db.collection("invoices").limit(2000).get(),
  ]);

  const departments: Record<string, DeptStats> = {};
  const dept = (id: string | null | undefined) => (departments[id || "academia"] ??= emptyDept());
  const actors = new Map<string, ActorStats>();
  const actor = (uid: string, name: string, role: string, department: string | null) =>
    actors.get(uid) ?? (actors.set(uid, { uid, name, role, department, actions: 0, income: zero(), expense: zero(), operations: 0, studentsRegistered: 0, invoices: 0, byAction: {} }), actors.get(uid)!);

  for (const doc of trailSnap.docs) {
    const e = doc.data();
    const a = actor(e.actorUid, e.actorName || "—", e.actorRole || "", e.department ?? null);
    a.actions++;
    a.byAction[e.action] = (a.byAction[e.action] || 0) + 1;
    if (e.department) dept(e.department).actions++;
    if (e.action === "student.register") {
      a.studentsRegistered++;
      dept("academia").studentsRegistered++;
    }
  }

  for (const doc of ledgerSnap.docs) {
    const d = doc.data();
    if (d.voided) continue;
    const dp = dept(d.department);
    if (d.approval === "pending") continue; // counted in "attention"
    if (d.approval === "refused") {
      dp.refused++;
      continue;
    }
    const cur: "USD" | "CDF" = d.currency === "CDF" ? "CDF" : "USD";
    const amount = Number(d.amount) || 0;
    const a = d.createdByUid ? actor(d.createdByUid, d.createdByName || "—", "", d.department || "academia") : null;
    dp.operations++;
    if (a) a.operations++;
    if (d.type === "income") {
      dp.income[cur] += amount;
      if (a) a.income[cur] += amount;
    } else if (d.type === "expense" || d.type === "withdrawal") {
      dp.expense[cur] += amount;
      if (a) a.expense[cur] += amount;
    }
  }

  // Online payments (always BM Academia, always count as income when really paid).
  for (const doc of paySnap.docs) {
    const d = doc.data();
    const when = iso(d.confirmedAt) || iso(d.createdAt);
    if (d.status !== "paid" || !d.transactionId || d.simulated === true || d.test === true) continue;
    if (when < startIso || when >= endIso) continue;
    const cur: "USD" | "CDF" = d.currency === "CDF" ? "CDF" : "USD";
    dept("academia").income[cur] += Number(d.amount) || 0;
    dept("academia").operations++;
  }

  for (const doc of invoiceSnap.docs) {
    const d = doc.data();
    if (d.voided) continue;
    const dp = dept(d.department);
    if (d.kind === "purchase") dp.invoicesPurchase++;
    else dp.invoicesSale++;
    if (d.createdByUid) actor(d.createdByUid, d.createdByName || "—", "", d.department || "academia").invoices++;
  }

  // Fill in the role/department of the actors from their staff profile (the DG has none).
  const staffSnap = await db.collection("staff").get();
  const staff = new Map(staffSnap.docs.map((s) => [s.id, s.data()]));
  for (const a of actors.values()) {
    const s = staff.get(a.uid);
    if (s) {
      a.role = s.role || a.role;
      a.department = s.department ?? a.department;
      a.name = s.name || a.name;
      if (s.jobTitle) a.title = s.jobTitle;
    } else if (!a.role) a.role = "dg";
  }

  const allInvoices = allInvoicesSnap.docs.map((d) => d.data()).filter((d) => !d.voided);
  return {
    id: `${period}_${from}`,
    period,
    from,
    to,
    generatedAt: new Date().toISOString(),
    departments,
    actors: [...actors.values()].sort((a, b) => b.actions - a.actions),
    attention: {
      pendingApprovals: pendingSnap.docs.filter((d) => !d.data().voided).length,
      invoicesToJustify: allInvoices.filter((d) => d.auditStatus === "to_justify").length,
      invoicesUnchecked: allInvoices.filter((d) => !d.auditStatus || d.auditStatus === "none").length,
    },
  };
}

const money = (m: Money) => [m.USD ? `${m.USD.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} $` : "", m.CDF ? `${m.CDF.toLocaleString("fr-FR", { maximumFractionDigits: 0 })} FC` : ""].filter(Boolean).join(" + ") || "0";

function emailHtml(r: TeamReport): string {
  const label = r.period === "day" ? "journalier" : r.period === "week" ? "hebdomadaire" : "mensuel";
  const when = r.from === r.to ? r.from : `${r.from} → ${r.to}`;
  const rows = Object.entries(r.departments)
    .map(([id, d]) => `<tr><td style="padding:6px 10px;border-bottom:1px solid #eee"><b>${departmentLabel(id)}</b></td><td style="padding:6px 10px;border-bottom:1px solid #eee">${money(d.income)}</td><td style="padding:6px 10px;border-bottom:1px solid #eee">${money(d.expense)}</td><td style="padding:6px 10px;border-bottom:1px solid #eee">${d.studentsRegistered}</td><td style="padding:6px 10px;border-bottom:1px solid #eee">${d.actions}</td></tr>`)
    .join("");
  const people = r.actors
    .slice(0, 12)
    .map((a) => `<li>${a.name} (${ROLE_LABELS[a.role as StaffRole] ?? a.role}) : ${a.actions} action(s)</li>`)
    .join("");
  const att = r.attention;
  return `<div style="font-family:sans-serif;max-width:640px;margin:0 auto;padding:20px;color:#333">
    <h2 style="color:#7a1f2b">Rapport ${label} — ${when}</h2>
    ${att.pendingApprovals ? `<p style="background:#fff4e0;padding:10px;border-radius:8px"><b>${att.pendingApprovals} dépense(s)</b> attendent votre approbation.</p>` : ""}
    <table style="border-collapse:collapse;width:100%;font-size:14px"><tr style="background:#f6f0f1"><th align="left" style="padding:6px 10px">Département</th><th align="left" style="padding:6px 10px">Entrées</th><th align="left" style="padding:6px 10px">Sorties</th><th align="left" style="padding:6px 10px">Inscriptions</th><th align="left" style="padding:6px 10px">Actions</th></tr>${rows || '<tr><td colspan="5" style="padding:10px">Aucune activité.</td></tr>'}</table>
    ${people ? `<h3>Équipe</h3><ul>${people}</ul>` : ""}
    ${att.invoicesToJustify ? `<p>${att.invoicesToJustify} facture(s) marquée(s) « à justifier » par le cabinet d'audit.</p>` : ""}
    <p><a href="${SITE_URL}/admin?tab=reports" style="background:#7a1f2b;color:#fff;padding:10px 20px;border-radius:8px;text-decoration:none;font-weight:bold">Ouvrir le rapport complet</a></p>
  </div>`;
}

/** Writes the report; when it is new, e-mails a summary to the DG. Existing reports are kept as they were (history never changes). */
export async function saveReport(report: TeamReport, opts: { overwrite?: boolean; email?: boolean } = {}): Promise<{ created: boolean; emailSent: boolean }> {
  const ref = getAdminDb().collection("teamReports").doc(report.id);
  const exists = (await ref.get()).exists;
  if (exists && !opts.overwrite) return { created: false, emailSent: false };
  await ref.set(report);
  let emailSent = false;
  if (!exists && opts.email !== false && process.env.RESEND_API_KEY) {
    const label = report.period === "day" ? "journalier" : report.period === "week" ? "hebdomadaire" : "mensuel";
    // The administration and the active Directeur Général each receive the summary.
    const generals = (await getAdminDb().collection("staff").where("role", "==", "general").get()).docs.map((d) => d.data()).filter((d) => d.active !== false && d.email).map((d) => String(d.email));
    const resend = new Resend(process.env.RESEND_API_KEY);
    for (const to of Array.from(new Set([ADMIN_EMAIL, ...generals]))) {
      const { error } = await sendWithText(resend, {
        from: mailFrom("BM Corporation"),
        to,
        subject: `Rapport ${label} BM Corporation — ${report.from === report.to ? report.from : `${report.from} → ${report.to}`}`,
        html: emailHtml(report),
      });
      if (!error) emailSent = true;
      else console.error("Team report e-mail failed (non-fatal):", error);
    }
  }
  return { created: !exists, emailSent };
}

/** Called by the daily job: makes sure yesterday, the last full week and the last full month each have their report. */
export async function ensureDueReports(): Promise<{ created: string[] }> {
  const created: string[] = [];
  for (const period of ["day", "week", "month"] as ReportPeriod[]) {
    const { from, to } = lastCompletePeriod(period);
    const ref = getAdminDb().collection("teamReports").doc(`${period}_${from}`);
    if ((await ref.get()).exists) continue;
    const result = await saveReport(await buildReport(period, from, to));
    if (result.created) created.push(`${period}_${from}`);
  }
  return { created };
}

/** What a person may see of a report: the DG and auditors all of it, a director their department, an agent only their own line. */
export function scopeReport(r: TeamReport, caller: StaffCaller): TeamReport {
  if (oversees(caller.role) || caller.role === "auditor") return r;
  if (caller.role === "director") {
    const d = caller.department!;
    return { ...r, departments: r.departments[d] ? { [d]: r.departments[d] } : {}, actors: r.actors.filter((a) => a.department === d), attention: { pendingApprovals: 0, invoicesToJustify: 0, invoicesUnchecked: 0 } };
  }
  return { ...r, departments: {}, actors: r.actors.filter((a) => a.uid === caller.uid), attention: { pendingApprovals: 0, invoicesToJustify: 0, invoicesUnchecked: 0 } };
}
