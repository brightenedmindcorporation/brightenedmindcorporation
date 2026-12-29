/**
 * Roles and departments of the BM team. Pure data, safe to import from both
 * the browser and the server (no secrets here).
 *
 * - dg       : the ADMINISTRATION (the site owner's own account). Sees and can do everything, and is the only
 *              one who creates and manages accounts (including the Directeur Général's). Keeps the "dg" code
 *              for historical reasons; it is shown as "Administration".
 * - general  : the DIRECTEUR GÉNÉRAL, a person with an account created like any other, so it can be handed over.
 *              Sees every department, approves expenses and service cards. Does not manage accounts.
 * - director : heads ONE department; sees only that department.
 * - agent    : works in ONE department; sees only their own actions.
 * - auditor  : external audit firm; read-only on money, invoices and the trail.
 */
export type StaffRole = "dg" | "general" | "director" | "agent" | "auditor";

/** The administration and the Directeur Général: they see every department and belong to none. */
export const oversees = (role: StaffRole | undefined | null): boolean => role === "dg" || role === "general";

export const DEPARTMENTS = [
  { id: "academia", label: "BM Academia" },
  { id: "communication", label: "BM Communication" },
  { id: "domestica", label: "BM Domestica" },
  { id: "events", label: "BM Events" },
  { id: "rh", label: "Ressources Humaines" },
] as const;

export type Department = (typeof DEPARTMENTS)[number]["id"];

export const departmentLabel = (id?: string | null) => (id === "direction" ? "Direction Générale" : DEPARTMENTS.find((d) => d.id === id)?.label ?? "—");

export const ROLE_LABELS: Record<StaffRole, string> = {
  dg: "Administration",
  general: "Directeur Général",
  director: "Directeur de département",
  agent: "Agent",
  auditor: "Cabinet d'audit",
};

/** Roles an account can be given from the "Équipe" tab (the administration is the site owner's own account, not created there). */
export const ASSIGNABLE_ROLES: StaffRole[] = ["general", "director", "agent", "auditor"];

export function isDepartment(value: unknown): value is Department {
  return DEPARTMENTS.some((d) => d.id === value);
}

export function isAssignableRole(value: unknown): value is StaffRole {
  return ASSIGNABLE_ROLES.includes(value as StaffRole);
}

/** What a person may do. Checked on the server for every request. */
export type Permission =
  | "team.manage" // create/modify/disable staff accounts
  | "team.create" // create director / agent / auditor accounts only (the Directeur Général), nothing else on the team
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
  | "cards.manage" // approve, create, print, revoke service cards (the administration and the Directeur Général)
  | "hr.manage" // decide in HR: sign/end engagements, validate and pay the payroll, decide on leave, issue work certificates
  | "hr.prepare"; // HR work: see the whole personnel, prepare engagement forms and payslips, see leave requests

const PERMISSIONS: Record<StaffRole, Permission[]> = {
  dg: ["team.manage", "team.create", "audit.all", "audit.department", "audit.self", "finance.read", "finance.write", "expense.approve", "invoices.read", "invoices.write", "audit.review", "students.manage", "cards.request", "cards.manage", "hr.manage", "hr.prepare"],
  general: ["team.create", "audit.all", "audit.department", "audit.self", "finance.read", "finance.write", "expense.approve", "invoices.read", "invoices.write", "students.manage", "cards.request", "cards.manage", "hr.manage", "hr.prepare"],
  director: ["audit.department", "audit.self", "finance.read", "finance.write", "students.manage", "invoices.read", "invoices.write", "cards.request"],
  agent: ["audit.self", "finance.read", "finance.write", "students.manage", "invoices.read", "invoices.write", "cards.request"],
  auditor: ["audit.all", "audit.self", "finance.read", "invoices.read", "audit.review"],
};

/**
 * The Ressources Humaines department carries the HR powers: its director decides (hr.manage), its agents prepare
 * (hr.prepare), so the person who prepares a payroll is never the one who validates and pays it.
 */
export function permissionsFor(role: StaffRole | undefined | null, department?: string | null): Permission[] {
  if (!role) return [];
  const base = PERMISSIONS[role];
  if (department !== "rh") return base;
  const extra: Permission[] = role === "director" ? ["hr.manage", "hr.prepare"] : role === "agent" ? ["hr.prepare"] : [];
  return Array.from(new Set([...base, ...extra]));
}

export function can(role: StaffRole | undefined | null, permission: Permission, department?: string | null): boolean {
  return permissionsFor(role, department).includes(permission);
}
