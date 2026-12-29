import { sealSvg } from "@/lib/seals";

/**
 * Payroll (la paie). Pure rules shared by the server and the screens: how a payslip (fiche de paie) is worked out, and how
 * it is printed. The legal rates below are DEFAULTS taken from public sources and are switched OFF until the accountant
 * (or the audit firm) has confirmed them: nothing is deducted by the system unless the administration turns it on.
 */
export type PayCurrency = "USD" | "CDF";
export type PayrollStatus = "draft" | "validated" | "paid";

export const PAYROLL_STATUS_LABELS: Record<PayrollStatus, string> = { draft: "En préparation", validated: "Validée", paid: "Payée" };

export interface PayLine {
  label: string;
  amount: number;
  /** Worked out by the system from the rates (CNSS, IPR): recomputed at every change, not typed. */
  auto?: boolean;
}

export interface PayrollSettings {
  /** When false (default) the system deducts nothing by itself: only the lines typed by the administration count. */
  statutoryEnabled: boolean;
  /** Employee social-security contribution, % of the gross salary. */
  cnssEmployeePct: number;
  /** Employer social-security contribution, % of the gross salary (not deducted from the employee: shown as the employer's cost). */
  cnssEmployerPct: number;
  /** Apply the IPR (income tax on remunerations). */
  iprEnabled: boolean;
  /** Reduction of the IPR per dependant, in % (0 until confirmed). */
  dependantReductionPct: number;
  /** Used to put a salary paid in dollars on the scale, which is in Congolese francs. */
  cdfPerUsd: number;
}

export const DEFAULT_PAYROLL_SETTINGS: PayrollSettings = { statutoryEnabled: false, cnssEmployeePct: 5, cnssEmployerPct: 13, iprEnabled: true, dependantReductionPct: 0, cdfPerUsd: 2800 };

/**
 * IPR scale of the DGI leaflet (October 2025): annual brackets 3 % to 1 944 000 FC, 15 % to 21 600 000 FC, 30 % to 43 200 000 FC,
 * 40 % above, the tax never exceeding 30 % of the taxable income. Monthly: each bracket divided by 12.
 */
export const IPR_MONTHLY_BRACKETS: { upTo: number; rate: number }[] = [
  { upTo: 1_944_000 / 12, rate: 0.03 },
  { upTo: 21_600_000 / 12, rate: 0.15 },
  { upTo: 43_200_000 / 12, rate: 0.3 },
  { upTo: Infinity, rate: 0.4 },
];

const round = (n: number, currency: PayCurrency) => (currency === "CDF" ? Math.round(n) : Math.round(n * 100) / 100);

/** Monthly IPR in Congolese francs for a monthly taxable amount in francs. */
export function iprMonthlyCdf(taxableCdf: number, dependants = 0, reductionPct = 0): number {
  if (!(taxableCdf > 0)) return 0;
  let tax = 0;
  let floor = 0;
  for (const b of IPR_MONTHLY_BRACKETS) {
    if (taxableCdf > floor) tax += (Math.min(taxableCdf, b.upTo) - floor) * b.rate;
    floor = b.upTo;
  }
  tax = Math.min(tax, taxableCdf * 0.3);
  const reduction = Math.min(1, Math.max(0, (dependants * reductionPct) / 100));
  return tax * (1 - reduction);
}

export interface PayInput {
  currency: PayCurrency;
  earnings: PayLine[]; // base salary + primes, allowances, overtime…
  deductions: PayLine[]; // typed deductions (advances, absences…): the automatic ones are added below
  dependants: number;
  settings: PayrollSettings;
}

export interface PayResult {
  gross: number;
  lines: { earnings: PayLine[]; deductions: PayLine[] };
  totalDeductions: number;
  net: number;
  /** Employer's side (informative, shown on the payslip and in the cost of the payroll). */
  employer: { cnss: number };
  employerCost: number;
}

/** Works out one payslip. Automatic lines are rebuilt each time, typed lines are kept as they are. */
export function computePayslip(input: PayInput): PayResult {
  const { currency, settings } = input;
  const earnings = input.earnings.filter((l) => l.amount > 0 || l.label).map((l) => ({ ...l, amount: round(Number(l.amount) || 0, currency) }));
  const gross = round(earnings.reduce((s, l) => s + l.amount, 0), currency);
  const deductions: PayLine[] = [];
  let employerCnss = 0;
  if (settings.statutoryEnabled && gross > 0) {
    const cnss = round((gross * settings.cnssEmployeePct) / 100, currency);
    if (settings.cnssEmployeePct > 0) deductions.push({ label: `CNSS part salariale (${settings.cnssEmployeePct} %)`, amount: cnss, auto: true });
    employerCnss = round((gross * settings.cnssEmployerPct) / 100, currency);
    if (settings.iprEnabled) {
      const taxable = gross - cnss;
      const taxableCdf = currency === "CDF" ? taxable : taxable * settings.cdfPerUsd;
      const iprCdf = iprMonthlyCdf(taxableCdf, input.dependants, settings.dependantReductionPct);
      const ipr = round(currency === "CDF" ? iprCdf : iprCdf / settings.cdfPerUsd, currency);
      if (ipr > 0) deductions.push({ label: "IPR (impôt professionnel sur les rémunérations)", amount: ipr, auto: true });
    }
  }
  for (const l of input.deductions) if (!l.auto && (l.amount > 0 || l.label)) deductions.push({ label: l.label, amount: round(Number(l.amount) || 0, currency) });
  const totalDeductions = round(deductions.reduce((s, l) => s + l.amount, 0), currency);
  const net = round(gross - totalDeductions, currency);
  return { gross, lines: { earnings, deductions }, totalDeductions, net, employer: { cnss: employerCnss }, employerCost: round(gross + employerCnss, currency) };
}

/** Salary of a month for someone who starts or leaves during it: by calendar days. */
export function prorata(month: string, startDate?: string, endDate?: string): { days: number; of: number } {
  const [y, m] = month.split("-").map(Number);
  const of = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const first = `${month}-01`;
  const last = `${month}-${String(of).padStart(2, "0")}`;
  const from = startDate && startDate > first ? startDate : first;
  const to = endDate && endDate < last ? endDate : last;
  const days = Math.max(0, Math.round((Date.UTC(+to.slice(0, 4), +to.slice(5, 7) - 1, +to.slice(8, 10)) - Date.UTC(+from.slice(0, 4), +from.slice(5, 7) - 1, +from.slice(8, 10))) / 86_400_000) + 1);
  return { days: Math.min(days, of), of };
}

export const MONTHS_FR = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
export const monthLabel = (month: string) => `${MONTHS_FR[Number(month.slice(5, 7)) - 1] ?? month} ${month.slice(0, 4)}`;

/** What is stored for one employee and one month. */
export interface Payslip {
  id: string;
  month: string; // YYYY-MM
  status: PayrollStatus;
  uid: string; // staff account (empty when the person has none)
  engagementId: string;
  name: string;
  matricule: string;
  jobTitle: string;
  department: string;
  currency: PayCurrency;
  dependants: number;
  earnings: PayLine[];
  deductions: PayLine[]; // typed deductions only; the automatic ones are rebuilt
  gross: number;
  totalDeductions: number;
  net: number;
  employerCnss: number;
  allDeductionLines: PayLine[]; // as printed: automatic + typed
  paymentMode: string;
  paymentRef?: string;
  paidAt?: string;
}

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
const money = (n: number, c: PayCurrency) => (c === "CDF" ? `${Math.round(n).toLocaleString("fr-FR")} FC` : `${n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`);
const frDate = (iso?: string) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");
const DEPT: Record<string, string> = { academia: "BM Academia", communication: "BM Communication", domestica: "BM Domestica", events: "BM Events", rh: "Ressources Humaines", direction: "Direction Générale" };

/** The printable payslip (A4). */
export function payslipHtml(p: Payslip, opts: { origin: string }): string {
  const earn = p.earnings.map((l) => `<tr><td>${esc(l.label)}</td><td class="n">${money(l.amount, p.currency)}</td></tr>`).join("");
  const ded = p.allDeductionLines.length ? p.allDeductionLines.map((l) => `<tr><td>${esc(l.label)}</td><td class="n">− ${money(l.amount, p.currency)}</td></tr>`).join("") : `<tr><td class="muted">Aucune retenue ce mois-ci</td><td class="n">—</td></tr>`;
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Fiche de paie ${esc(monthLabel(p.month))} — ${esc(p.name)}</title><style>
@page{size:A4;margin:14mm}*{box-sizing:border-box}
body{font-family:Arial,Helvetica,sans-serif;color:#1b1b22;font-size:12px;line-height:1.45;margin:0;padding:18px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.bar{position:fixed;top:0;left:0;right:0;background:#7a1f2b;color:#fff;padding:10px 16px;display:flex;gap:12px;align-items:center;font-size:13px}.bar button{background:#fff;color:#7a1f2b;border:0;border-radius:8px;padding:8px 14px;font-weight:700;cursor:pointer}
.sheet{max-width:760px;margin:46px auto 0}
.head{display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid #7a1f2b;padding-bottom:10px}.head img{height:46px}
.co{font-weight:800;font-size:15px;letter-spacing:.06em;text-transform:uppercase;color:#7a1f2b}.co small{display:block;font-weight:400;font-size:10px;color:#666;text-transform:none;letter-spacing:0;margin-top:2px}
.ref{text-align:right;font-size:11px;color:#555}.ref b{display:block;font-size:14px;color:#1b1b22}
h1{text-align:center;margin:14px 0 2px;font-size:19px;letter-spacing:.16em;text-transform:uppercase;color:#7a1f2b}.sub{text-align:center;color:#666;margin-bottom:12px}
.who{display:grid;grid-template-columns:1fr 1fr;gap:0 18px;border:1px solid #e0d8db;border-radius:6px;padding:8px 12px}.who div{padding:3px 0}.who span{color:#6a6a74;display:inline-block;min-width:105px}
h2{font-size:11.5px;letter-spacing:.14em;text-transform:uppercase;background:#f4eaec;color:#7a1f2b;padding:5px 9px;margin:14px 0 4px;border-left:4px solid #7a1f2b}
table{width:100%;border-collapse:collapse}td{padding:5px 8px;border-bottom:1px solid #e8e2e4}td.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap;font-weight:700}.muted{color:#888}
tr.tot td{border-top:2px solid #7a1f2b;border-bottom:0;font-weight:800;background:#faf6f7}
.net{margin-top:14px;display:flex;justify-content:space-between;align-items:center;background:#7a1f2b;color:#fff;border-radius:8px;padding:12px 16px;font-size:15px;font-weight:800}.net b{font-size:20px}
.emp{margin-top:10px;font-size:10.5px;color:#777}
.foot{display:flex;justify-content:space-between;align-items:flex-end;margin-top:18px;font-size:10.5px;color:#777}.foot svg{width:84px;height:84px;opacity:.85}
@media print{.bar{display:none}.sheet{margin:0 auto}body{padding:0}}
</style></head><body>
<div class="bar"><button onclick="window.print()">Imprimer / Enregistrer en PDF</button><span>Format A4 · échelle 100 %.</span></div>
<div class="sheet">
<div class="head"><div style="display:flex;gap:12px;align-items:center"><img src="${esc(opts.origin)}/logo-bm-red.png" alt=""><div class="co">Brightened Mind Corporation<small>Kasumbalesa, route Lubumbashi, bâtiment Guy Ceta · bmcorporation-cd.com</small></div></div><div class="ref">Fiche de paie<b>${esc(monthLabel(p.month))}</b></div></div>
<h1>Fiche de paie</h1><div class="sub">Période du 01/${esc(p.month.slice(5, 7))}/${esc(p.month.slice(0, 4))} au ${new Date(Date.UTC(+p.month.slice(0, 4), +p.month.slice(5, 7), 0)).getUTCDate()}/${esc(p.month.slice(5, 7))}/${esc(p.month.slice(0, 4))}</div>
<div class="who"><div><span>Nom</span><b>${esc(p.name)}</b></div><div><span>Matricule</span><b>${esc(p.matricule || "—")}</b></div><div><span>Poste</span><b>${esc(p.jobTitle)}</b></div><div><span>Département</span><b>${esc(DEPT[p.department] || "")}</b></div>${p.dependants ? `<div><span>Personnes à charge</span><b>${p.dependants}</b></div>` : ""}<div><span>Mode de paiement</span><b>${esc(p.paymentMode || "—")}</b></div></div>
<h2>Rémunération</h2><table>${earn}<tr class="tot"><td>Salaire brut</td><td class="n">${money(p.gross, p.currency)}</td></tr></table>
<h2>Retenues</h2><table>${ded}<tr class="tot"><td>Total des retenues</td><td class="n">− ${money(p.totalDeductions, p.currency)}</td></tr></table>
<div class="net"><span>Net à payer</span><b>${money(p.net, p.currency)}</b></div>
${p.employerCnss ? `<p class="emp">Charges patronales (non retenues sur votre salaire) : CNSS ${money(p.employerCnss, p.currency)}.</p>` : ""}
<div class="foot"><div>${p.paidAt ? `Payé le ${esc(frDate(p.paidAt))}${p.paymentRef ? ` · réf. ${esc(p.paymentRef)}` : ""}` : "Fiche non encore payée"}<br>Document confidentiel, établi par le système de gestion de BM Corporation.<br>Conservez-le sans limite de durée.</div>${sealSvg("company", { size: 90, idPrefix: "pay-seal" })}</div>
</div></body></html>`;
}
