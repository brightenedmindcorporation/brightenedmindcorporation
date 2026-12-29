import "server-only";
import { getAdminDb } from "@/lib/firebase-admin";
import type { Department, StaffRole } from "@/lib/roles";
import type { StaffCaller } from "@/lib/staffAuth";

/**
 * The trail: one line per important action, who did it, when, where.
 *
 * Append-only by design: this module can only ADD lines. There is no update
 * or delete anywhere, so nobody (DG included) can rewrite history from the
 * site. Firestore rules should also deny client writes to `auditTrail`.
 */
export interface TrailEntry {
  at: string;
  actorUid: string;
  actorName: string;
  actorEmail: string;
  actorRole: StaffRole;
  /** The post the person held when they acted. */
  actorTitle?: string;
  department: Department | null;
  /** Short machine key, e.g. "staff.create", "student.register", "payment.record". */
  action: string;
  /** Human sentence in French: "A créé le compte de Marie (agent, BM Academia)". */
  summary: string;
  target?: { type: string; id: string; label?: string };
  /** Money involved, when relevant. */
  amount?: { value: number; currency: string };
  /** Small before/after or extra facts. Never passwords or tokens. */
  details?: Record<string, unknown>;
}

export async function logTrail(
  actor: StaffCaller,
  entry: Pick<TrailEntry, "action" | "summary" | "target" | "amount" | "details"> & { department?: Department | null }
): Promise<void> {
  const line: TrailEntry = {
    at: new Date().toISOString(),
    actorUid: actor.uid,
    actorName: actor.name,
    actorEmail: actor.email,
    actorRole: actor.role,
    ...(actor.jobTitle ? { actorTitle: actor.jobTitle } : {}),
    department: entry.department !== undefined ? entry.department : actor.department,
    action: entry.action,
    summary: entry.summary,
    ...(entry.target ? { target: entry.target } : {}),
    ...(entry.amount ? { amount: entry.amount } : {}),
    ...(entry.details ? { details: entry.details } : {}),
  };
  try {
    await getAdminDb().collection("auditTrail").add(line);
  } catch (error) {
    // The action already happened; losing the line must be loud in the server log, never silent.
    console.error("AUDIT TRAIL WRITE FAILED:", JSON.stringify(line), error);
  }
}
