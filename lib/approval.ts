import "server-only";
import { getAdminDb } from "@/lib/firebase-admin";

/**
 * Spending above a threshold needs the DG's approval. Until approved, the
 * expense is recorded (and visible) but does NOT count in the balances.
 */
export interface ApprovalSettings {
  /** Expenses and withdrawals of at least this many US dollars wait for the DG. */
  thresholdUsd: number;
  /** Used to compare Congolese francs with the threshold. */
  cdfPerUsd: number;
}

export const DEFAULT_APPROVAL: ApprovalSettings = { thresholdUsd: 50, cdfPerUsd: 2800 };

const ref = () => getAdminDb().collection("settings").doc("expenseApproval");

export async function getApprovalSettings(): Promise<ApprovalSettings> {
  const data = (await ref().get()).data() || {};
  const threshold = Number(data.thresholdUsd);
  const rate = Number(data.cdfPerUsd);
  return {
    thresholdUsd: Number.isFinite(threshold) && threshold >= 0 ? threshold : DEFAULT_APPROVAL.thresholdUsd,
    cdfPerUsd: Number.isFinite(rate) && rate > 0 ? rate : DEFAULT_APPROVAL.cdfPerUsd,
  };
}

export async function saveApprovalSettings(input: any, by: string): Promise<ApprovalSettings> {
  const current = await getApprovalSettings();
  const threshold = input?.thresholdUsd === undefined ? current.thresholdUsd : Math.round(Number(input.thresholdUsd) * 100) / 100;
  const rate = input?.cdfPerUsd === undefined ? current.cdfPerUsd : Math.round(Number(input.cdfPerUsd));
  if (!Number.isFinite(threshold) || threshold < 0 || threshold > 1_000_000) throw new Error("Seuil invalide.");
  if (!Number.isFinite(rate) || rate < 1 || rate > 100_000) throw new Error("Taux invalide.");
  const next = { thresholdUsd: threshold, cdfPerUsd: rate };
  await ref().set({ ...next, updatedAt: new Date().toISOString(), updatedBy: by }, { merge: true });
  return next;
}

/** Money going out (expense or withdrawal) at or above the threshold. Income and transfers never wait. */
export function needsApproval(settings: ApprovalSettings, entry: { type: string; amount: number; currency: string }): boolean {
  if (entry.type !== "expense" && entry.type !== "withdrawal") return false;
  const usd = entry.currency === "CDF" ? entry.amount / settings.cdfPerUsd : entry.amount;
  return usd >= settings.thresholdUsd;
}
