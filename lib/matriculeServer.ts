import "server-only";
import { getAdminDb } from "@/lib/firebase-admin";

/**
 * Matricules of the staff: BM-0001, BM-0002… one number per person, given automatically and never reused or changed
 * (changing department or post does not change it). Numbers are taken from one counter, so two people can never share one.
 */
const format = (n: number) => `BM-${String(n).padStart(4, "0")}`;

/** A fresh matricule, for someone who has no account (a card made for an outside person). */
export async function nextMatricule(): Promise<string> {
  const db = getAdminDb();
  const ref = db.collection("counters").doc("staffMatricule");
  const n = await db.runTransaction(async (tx) => {
    const next = (((await tx.get(ref)).data() || {}) as { n?: number }).n || 0;
    tx.set(ref, { n: next + 1 }, { merge: true });
    return next + 1;
  });
  return format(n);
}

/** The matricule of a staff account; given now if it has none yet. Null when the account does not exist (e.g. the owner's own account). */
export async function ensureStaffMatricule(uid: string): Promise<string | null> {
  const db = getAdminDb();
  const staffRef = db.collection("staff").doc(uid);
  const counterRef = db.collection("counters").doc("staffMatricule");
  return db.runTransaction(async (tx) => {
    const [staff, counter] = await Promise.all([tx.get(staffRef), tx.get(counterRef)]);
    if (!staff.exists) return null;
    const current = staff.data()?.matricule;
    if (typeof current === "string" && current) return current;
    const n = (((counter.data() || {}) as { n?: number }).n || 0) + 1;
    tx.set(counterRef, { n }, { merge: true });
    tx.update(staffRef, { matricule: format(n) });
    return format(n);
  });
}
