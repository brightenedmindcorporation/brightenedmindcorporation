/** Team reports (day / week / month). Types and small helpers shared by the server and the browser. */
export type ReportPeriod = "day" | "week" | "month";

export interface Money {
  USD: number;
  CDF: number;
}

export interface DeptStats {
  income: Money;
  expense: Money; // expenses + withdrawals that count (approved or under the threshold)
  operations: number;
  pendingApprovals: number;
  refused: number;
  studentsRegistered: number;
  invoicesSale: number;
  invoicesPurchase: number;
  actions: number;
}

export interface ActorStats {
  uid: string;
  name: string;
  role: string;
  title?: string;
  department: string | null;
  actions: number;
  income: Money;
  expense: Money;
  operations: number;
  studentsRegistered: number;
  invoices: number;
  byAction: Record<string, number>;
}

export interface TeamReport {
  id: string; // e.g. day_2026-12-28
  period: ReportPeriod;
  from: string; // YYYY-MM-DD, inclusive
  to: string; // YYYY-MM-DD, inclusive
  generatedAt: string;
  departments: Record<string, DeptStats>;
  actors: ActorStats[];
  attention: { pendingApprovals: number; invoicesToJustify: number; invoicesUnchecked: number };
}

export const PERIOD_LABELS: Record<ReportPeriod, string> = { day: "Journalier", week: "Hebdomadaire", month: "Mensuel" };

export const ACTION_LABELS: Record<string, string> = {
  "student.register": "Inscriptions d'étudiants",
  "money.income": "Entrées d'argent",
  "money.expense": "Dépenses",
  "money.withdrawal": "Retraits",
  "money.transfer": "Transferts",
  "money.edit": "Modifications d'opérations",
  "money.void": "Annulations d'opérations",
  "money.restore": "Rétablissements",
  "money.delete": "Suppressions d'opérations",
  "expense.approve": "Dépenses approuvées",
  "expense.refuse": "Dépenses refusées",
  "invoice.register": "Factures enregistrées",
  "invoice.audit": "Contrôles de factures",
  "invoice.void": "Factures annulées",
  "staff.create": "Comptes créés",
  "staff.update": "Comptes modifiés",
};
