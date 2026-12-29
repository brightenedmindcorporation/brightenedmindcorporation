/** Leave and authorised absences: types, the way days are counted, and the shape shared by the screens and the server. */
export type LeaveType = "annual" | "sick" | "maternity" | "paternity" | "unpaid" | "other";
export type LeaveStatus = "pending" | "approved" | "refused" | "cancelled";

export const LEAVE_LABELS: Record<LeaveType, string> = {
  annual: "Congé annuel",
  sick: "Congé de maladie",
  maternity: "Congé de maternité",
  paternity: "Congé de paternité",
  unpaid: "Congé sans solde",
  other: "Autre absence autorisée",
};
export const LEAVE_STATUS_LABELS: Record<LeaveStatus, string> = { pending: "En attente", approved: "Accordé", refused: "Refusé", cancelled: "Annulé" };

export interface LeaveRequest {
  id: string;
  uid: string;
  name: string;
  department: string;
  jobTitle: string;
  type: LeaveType;
  startDate: string;
  endDate: string;
  days: number;
  reason: string;
  status: LeaveStatus;
  createdAt: string;
  decidedByName?: string;
  decidedAt?: string;
  decisionNote?: string;
}

/** Working days between two dates, both included: Monday to Friday (weekends are not counted; public holidays are not subtracted). */
export function workingDays(start: string, end: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(start) || !/^\d{4}-\d{2}-\d{2}$/.test(end) || end < start) return 0;
  let d = new Date(`${start}T12:00:00Z`).getTime();
  const last = new Date(`${end}T12:00:00Z`).getTime();
  let n = 0;
  for (; d <= last; d += 86_400_000) {
    const dow = new Date(d).getUTCDay();
    if (dow !== 0 && dow !== 6) n++;
  }
  return n;
}

export const overlaps = (aStart: string, aEnd: string, bStart: string, bEnd: string) => aStart <= bEnd && bStart <= aEnd;
