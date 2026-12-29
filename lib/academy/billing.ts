// Monthly tuition: shared rules (used by the payment page, the student space, the admin Finances tab and the server).
// No server-only import here: everything is pure and works in the browser too.

export interface Fees {
  /** Monthly fee of the "Formation standard" (3 study days a week), in USD. */
  standard: number;
  /** Monthly fee of the "Formation intensive" (5 study days a week), in USD. */
  intensive: number;
  /** Days of delay after the due date before the access is suspended. */
  graceDays: number;
  /** Days before the due date at which the student is reminded. */
  remindDays: number;
}

export const DEFAULT_FEES: Fees = { standard: 50, intensive: 80, graceDays: 7, remindDays: 3 };

/** Most months a single payment can cover. */
export const MAX_MONTHS = 12;
export const MONTH_CHOICES = [1, 2, 3, 6, 12];

export type Plan = "standard" | "intensive";
export const planOf = (studyDays?: number): Plan => (studyDays === 5 ? "intensive" : "standard");
export const PLAN_LABEL: Record<Plan, string> = { standard: "Formation standard", intensive: "Formation intensive" };
export const PLAN_HINT: Record<Plan, string> = { standard: "3 jours par semaine", intensive: "5 jours par semaine" };

export const feeFor = (studyDays: number | undefined, fees: Fees): number => (planOf(studyDays) === "intensive" ? fees.intensive : fees.standard);

export const clampMonths = (value: unknown): number => {
  const n = Math.round(Number(value));
  return Number.isFinite(n) && n >= 1 ? Math.min(MAX_MONTHS, n) : 1;
};

const pad = (n: number) => String(n).padStart(2, "0");
const DAY = 86_400_000;
const at = (iso: string) => Date.parse(`${iso}T12:00:00Z`);

export const todayIso = (): string => new Date().toISOString().slice(0, 10);

export function addDays(iso: string, days: number): string {
  return new Date(at(iso) + days * DAY).toISOString().slice(0, 10);
}

/** Whole days from `a` to `b` (positive when b is after a). */
export const daysBetween = (a: string, b: string): number => Math.round((at(b) - at(a)) / DAY);

/** Adds calendar months and keeps the day of the month (31 January + 1 month = 28/29 February). */
export function addMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const total = m - 1 + months;
  const year = y + Math.floor(total / 12);
  const month = ((total % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return `${year}-${pad(month + 1)}-${pad(Math.min(d, lastDay))}`;
}

/**
 * New due date after paying `months` months. A student who pays on time (or only a few days late, still inside the
 * grace period) keeps their monthly date; one who was away for longer restarts from today.
 */
export function newPaidUntil(current: string | undefined, months: number, today: string, graceDays: number): string {
  const base = current && current >= addDays(today, -graceDays) ? current : today;
  return addMonths(base, clampMonths(months));
}

export const prettyIso = (iso?: string) => {
  if (!iso) return "";
  const d = new Date(`${iso.slice(0, 10)}T12:00:00Z`);
  return isNaN(d.getTime()) ? iso : d.toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
};

/** untracked: no monthly follow-up (free programs, older students) · ok · soon: due in a few days · late: past due, still inside the grace period · blocked: grace period over. */
export type BillingState = "untracked" | "ok" | "soon" | "late" | "blocked";

export interface Billing {
  state: BillingState;
  plan: Plan;
  /** Monthly fee of this student's plan. */
  fee: number;
  /** Due date of the next payment (the student is covered up to and including this day). */
  paidUntil?: string;
  /** Days left before the due date (state ok / soon). */
  daysLeft?: number;
  /** Days past the due date (state late / blocked). */
  daysLate?: number;
  /** First day the access is suspended if nothing is paid. */
  blockOn?: string;
  /** Part payment in progress: dollars still to pay to finish the month (0 or absent when none). */
  balance?: number;
  /** Dollars already paid towards that month. */
  partPaid?: number;
}

export function billingOf(enrollment: { paidUntil?: string; studyDays?: number; cyclePaid?: number; cycleStart?: string }, fees: Fees, today: string): Billing {
  const plan = planOf(enrollment.studyDays);
  const fee = feeFor(enrollment.studyDays, fees);
  const paidUntil = typeof enrollment.paidUntil === "string" && /^\d{4}-\d{2}-\d{2}$/.test(enrollment.paidUntil) ? enrollment.paidUntil : undefined;
  if (!paidUntil) return { state: "untracked", plan, fee };
  const partPaid = Number(enrollment.cyclePaid) > 0 && enrollment.cycleStart ? Number(enrollment.cyclePaid) : 0;
  const balance = partPaid > 0 ? Math.max(0, Math.round((fee - partPaid) * 100) / 100) : 0;
  const extra = partPaid > 0 ? { balance, partPaid } : {};

  const left = daysBetween(today, paidUntil);
  const blockOn = addDays(paidUntil, fees.graceDays + 1);
  if (left > fees.remindDays) return { state: "ok", plan, fee, paidUntil, daysLeft: left, blockOn, ...extra };
  if (left >= 0) return { state: "soon", plan, fee, paidUntil, daysLeft: left, blockOn, ...extra };
  const late = -left;
  return { state: late > fees.graceDays ? "blocked" : "late", plan, fee, paidUntil, daysLate: late, blockOn, ...extra };
}

/** One-line status for the student or the administration. */
export function billingText(b: Billing): string {
  const rest = b.balance && b.balance > 0 ? ` · payé ${b.partPaid} $ sur ${b.fee} $ : il reste ${b.balance} $ à payer pour finir la mensualité` : "";
  return billingBase(b) + rest;
}

function billingBase(b: Billing): string {
  if (b.state === "untracked") return "Pas de suivi mensuel";
  if (b.state === "ok") return `À jour · prochaine échéance le ${prettyIso(b.paidUntil)}`;
  if (b.state === "soon") return b.daysLeft === 0 ? "Mensualité à payer aujourd'hui" : `Mensualité à payer dans ${b.daysLeft} jour${(b.daysLeft ?? 0) > 1 ? "s" : ""} (${prettyIso(b.paidUntil)})`;
  if (b.state === "late") return `En retard de ${b.daysLate} jour${(b.daysLate ?? 0) > 1 ? "s" : ""} · accès suspendu le ${prettyIso(b.blockOn)} sans paiement`;
  return `Impayé depuis ${b.daysLate} jours · accès suspendu`;
}

/** Normalises fees typed by the administration. */
export function cleanFees(input: Partial<Record<keyof Fees, unknown>>, base: Fees = DEFAULT_FEES): Fees {
  const amount = (v: unknown, fallback: number) => {
    const n = Math.round(Number(v) * 100) / 100;
    return Number.isFinite(n) && n > 0 && n <= 100000 ? n : fallback;
  };
  const days = (v: unknown, min: number, max: number, fallback: number) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) && n >= min && n <= max ? n : fallback;
  };
  return {
    standard: amount(input.standard, base.standard),
    intensive: amount(input.intensive, base.intensive),
    graceDays: days(input.graceDays, 0, 60, base.graceDays),
    remindDays: days(input.remindDays, 0, 30, base.remindDays),
  };
}
