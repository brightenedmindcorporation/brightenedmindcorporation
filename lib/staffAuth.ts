import "server-only";
import { getAdminAuth, getAdminDb } from "@/lib/firebase-admin";
import { ADMIN_EMAIL, AuthError } from "@/lib/teacherAuth";
import { can, isAssignableRole, isDepartment, oversees, type Department, type Permission, type StaffRole } from "@/lib/roles";

/** Someone who works for BM with an account of their own. */
export interface StaffCaller {
  uid: string;
  email: string;
  name: string;
  role: StaffRole;
  /** null for the DG and the auditors: they are not tied to one department. */
  department: Department | null;
  /** Free-text post ("Responsable des inscriptions"…); the role only decides what the person may do. */
  jobTitle: string;
}

/**
 * Verifies the Firebase ID token and works out which staff member is calling.
 * The site owner (ADMIN_EMAIL) is always the DG. Everybody else needs an
 * active `staff/{uid}` profile created by the DG. A student or a teacher has
 * none, so they are refused.
 *
 * Pass a permission to also require it (403 otherwise).
 */
export async function getStaffCaller(idToken: string | null | undefined, permission?: Permission): Promise<StaffCaller> {
  if (!idToken) throw new AuthError("idToken requis.", 400);
  let decoded;
  try {
    decoded = await getAdminAuth().verifyIdToken(idToken);
  } catch {
    throw new AuthError("Session expirée, reconnectez-vous.", 401);
  }

  let caller: StaffCaller | null = null;
  if (decoded.email === ADMIN_EMAIL) {
    caller = { uid: decoded.uid, email: decoded.email, name: decoded.name || "Administration", role: "dg", department: null, jobTitle: "Administration" };
  } else {
    const snap = await getAdminDb().collection("staff").doc(decoded.uid).get();
    const data = snap.data();
    if (snap.exists && data?.active !== false && isAssignableRole(data?.role)) {
      const department = isDepartment(data?.department) ? data.department : null;
      // A director or an agent without a department could see nothing useful, and must never see "everything".
      if ((data.role === "director" || data.role === "agent") && !department) throw new AuthError("Compte sans département : contactez le DG.", 403);
      caller = {
        uid: decoded.uid,
        email: decoded.email || data?.email || "",
        name: data?.name || decoded.name || decoded.email || "Équipe BM",
        role: data.role,
        department: data.role === "auditor" || data.role === "general" ? null : department,
        jobTitle: typeof data?.jobTitle === "string" ? data.jobTitle : "",
      };
    }
  }
  if (!caller) throw new AuthError("Non autorisé.", 403);
  if (permission && !can(caller.role, permission, caller.department)) throw new AuthError("Vous n'avez pas accès à cette fonction.", 403);
  return caller;
}

/**
 * Can this person see something that belongs to `department` and was done by `actorUid`?
 * DG and auditors see everything, a director sees their department, an agent only their own work.
 */
export function canSee(caller: StaffCaller, item: { department?: string | null; actorUid?: string | null }): boolean {
  if (oversees(caller.role) || caller.role === "auditor") return true;
  if ((item.department || "academia") !== caller.department) return false;
  return caller.role === "director" || item.actorUid === caller.uid;
}

/** Throws 403 unless the person belongs to (or, for the DG, oversees) this department. */
export function assertDepartment(caller: StaffCaller, department: string): void {
  if (oversees(caller.role)) return;
  if (caller.role === "auditor" || caller.department !== department) throw new AuthError("Cette fonction n'appartient pas à votre département.", 403);
}

/**
 * The students work of BM Academia: the DG and the Academia team. Approving, refusing and changing an
 * enrolment is for the DG and the Academia director; agents register students but do not decide on them.
 * Permanent deletion is for the DG alone (`dgOnly`).
 */
export async function requireAcademia(idToken: string | null | undefined, opts: { dgOnly?: boolean } = {}): Promise<StaffCaller> {
  const caller = await getStaffCaller(idToken, "students.manage");
  assertDepartment(caller, "academia");
  if (opts.dgOnly && caller.role !== "dg") throw new AuthError("Seule l'administration peut supprimer définitivement.", 403);
  if (caller.role === "agent") throw new AuthError("Cette décision revient au directeur d'Academia ou au DG.", 403);
  return caller;
}
