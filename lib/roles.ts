/**
 * Roles and departments of the BM team. Pure data, safe to import from both
 * the browser and the server (no secrets here).
 *
 * - dg       : Directeur Général. Sees and can do everything.
 * - director : heads ONE department; sees only that department.
 * - agent    : works in ONE department; sees only their own actions.
 * - auditor  : external audit firm; read-only on money, invoices and the trail.
 */
export type StaffRole = "dg" | "director" | "agent" | "auditor";

export const DEPARTMENTS = [
  { id: "academia", label: "BM Academia" },
  { id: "communication", label: "BM Communication" },
  { id: "domestica", label: "BM Domestica" },
  { id: "events", label: "BM Events" },
] as const;

export type Department = (typeof DEPARTMENTS)[number]["id"];

export const departmentLabel = (id?: string | null) => DEPARTMENTS.find((d) => d.id === id)?.label ?? "—";

export const ROLE_LABELS: Record<StaffRole, string> = {
  dg: "Directeur Général",
  director: "Directeur de département",
  agent: "Agent",
  auditor: "Cabinet d'audit",
};

/** Roles an account can be given from the "Équipe" tab (the DG is the site owner, not created there). */
export const ASSIGNABLE_ROLES: StaffRole[] = ["director", "agent", "auditor"];

export function isDepartment(value: unknown): value is Department {
  return DEPARTMENTS.some((d) => d.id === value);
}

export function isAssignableRole(value: unknown): value is StaffRole {
  return ASSIGNABLE_ROLES.includes(value as StaffRole);
}

/** What a person may do. Checked on the server for every request. */
export type Permission =
  | "team.manage" // create/modify/disable staff accounts
  | "audit.all" // read the trail of every department
  | "audit.department" // read the trail of one's own department
  | "audit.self" // read one's own trail
  | "finance.read" // read the money journal
  | "finance.write" // record income/expense in one's department
  | "expense.approve" // approve or refuse expenses
  | "students.manage" // register and follow students (BM Academia)
  | "invoices.read" // read normalized invoices (scoped like the trail)
  | "invoices.write" // register an invoice with its file
  | "audit.review" // mark an invoice as checked / to justify, with a note
  | "cards.request" // fill in and submit a service card request
  | "cards.manage"; // approve, create, print, revoke service cards (the administration only)

const PERMISSIONS: Record<StaffRole, Permission[]> = {
  dg: ["team.manage", "audit.all", "audit.department", "audit.self", "finance.read", "finance.write", "expense.approve", "invoices.read", "invoices.write", "audit.review", "students.manage", "cards.request", "cards.manage"],
  director: ["audit.department", "audit.self", "finance.read", "finance.write", "students.manage", "invoices.read", "invoices.write", "cards.request"],
  agent: ["audit.self", "finance.read", "finance.write", "students.manage", "invoices.read", "invoices.write", "cards.request"],
  auditor: ["audit.all", "audit.self", "finance.read", "invoices.read", "audit.review"],
};

export function can(role: StaffRole | undefined | null, permission: Permission): boolean {
  return !!role && PERMISSIONS[role].includes(permission);
}
