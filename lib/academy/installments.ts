// Part payments of the monthly tuition ("acomptes"). Pure rules shared by the server and the screens.
//
// A payment buys access in proportion: with a fee of 50 $, paying 20 $ covers 40 % of the month (about 12 days) and leaves
// 30 $ to pay to finish it. Paying the 30 $ later covers the rest of the month. A payment larger than the balance finishes
// the month and starts the next one. Amounts are counted in cents so nothing drifts.
import { addDays, addMonths, daysBetween, MAX_MONTHS } from "@/lib/academy/billing";

/** What is kept on the enrolment. `cyclePaid` > 0 means a month is being paid in several times. */
export interface CycleState {
  paidUntil?: string;
  /** First day of the monthly period being paid. Only meaningful while `cyclePaid` > 0. */
  cycleStart?: string;
  /** Dollars already paid towards that period (less than the fee). */
  cyclePaid?: number;
}

const cents = (n: number) => Math.round(n * 100);

export const hasPending = (s: CycleState): boolean => cents(s.cyclePaid || 0) > 0 && typeof s.cycleStart === "string";

/** Dollars still to pay to finish the month in progress (0 when nothing is pending). */
export function balanceOf(s: CycleState, fee: number): number {
  return hasPending(s) ? Math.max(0, (cents(fee) - cents(s.cyclePaid || 0)) / 100) : 0;
}

/** Smallest part payment accepted: 10 % of the fee (at least 1 $), unless it finishes the balance. */
export const minInstallment = (fee: number): number => Math.max(1, Math.round(fee * 10) / 100);

/** Checks an amount in dollars; returns an error message or null. */
export function installmentError(amountUsd: number, s: CycleState, fee: number): string | null {
  if (!Number.isFinite(amountUsd) || amountUsd <= 0) return "Montant invalide.";
  if (cents(amountUsd) > cents(fee) * MAX_MONTHS) return `Un paiement ne peut pas dépasser ${MAX_MONTHS} mensualités (${fee * MAX_MONTHS} $).`;
  const balance = balanceOf(s, fee);
  const finishesBalance = balance > 0 && Math.abs(cents(amountUsd) - cents(balance)) <= 1;
  if (!finishesBalance && cents(amountUsd) < cents(minInstallment(fee)) && cents(amountUsd) < cents(fee)) return `Le paiement partiel minimum est de ${minInstallment(fee)} $ (10 % de la mensualité).`;
  return null;
}

export interface InstallmentResult {
  cycleStart: string;
  cyclePaid: number;
  paidUntil: string;
  /** Whole months finished by this payment. */
  completed: number;
  /** Dollars left to pay to finish the month now in progress (0 when a month has just been finished exactly). */
  balance: number;
}

/**
 * Applies a payment of `amountUsd` dollars. `from` is the day the months are counted from (course start), chosen by the
 * administration; without it a student who pays on time keeps their date and one who was away restarts from today.
 */
export function applyInstallment(state: CycleState, amountUsd: number, fee: number, today: string, graceDays: number, from?: string): InstallmentResult {
  const feeC = cents(fee);
  let start: string;
  let total: number;
  if (hasPending(state)) {
    start = state.cycleStart as string;
    total = cents(state.cyclePaid || 0);
  } else {
    start = from ?? (state.paidUntil && state.paidUntil >= addDays(today, -graceDays) ? state.paidUntil : today);
    total = 0;
  }
  total += cents(amountUsd);
  let completed = 0;
  while (total >= feeC && completed < 60) {
    start = addMonths(start, 1);
    total -= feeC;
    completed++;
  }
  const period = daysBetween(start, addMonths(start, 1));
  const paidUntil = total > 0 ? addDays(start, Math.round((total / feeC) * period)) : start;
  return { cycleStart: start, cyclePaid: total / 100, paidUntil, completed, balance: total > 0 ? (feeC - total) / 100 : 0 };
}
