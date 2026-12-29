/** Shared by the invoices API and the invoices tab (no secrets here). */
export type InvoiceKind = "sale" | "purchase";
export type AuditStatus = "none" | "checked" | "to_justify";

export interface Invoice {
  id: string;
  number: string; // the normalized invoice number printed on the invoice
  kind: InvoiceKind; // sale = issued to a customer, purchase = received from a supplier
  date: string; // YYYY-MM-DD
  party: string; // customer or supplier
  partyTaxId?: string; // NIF
  amount: number; // total, all taxes included
  vat?: number;
  currency: "USD" | "CDF";
  description: string;
  department: string;
  ledgerRef?: string; // receipt number of the matching money operation, when there is one
  fileUrl?: string;
  fileName?: string;
  createdAt: string;
  createdByUid: string;
  createdByName: string;
  voided?: boolean;
  voidReason?: string;
  auditStatus: AuditStatus;
  auditNote?: string;
  auditedBy?: string;
  auditedAt?: string;
}

export const KIND_LABELS: Record<InvoiceKind, string> = { sale: "Vente (émise)", purchase: "Achat (reçue)" };
export const AUDIT_LABELS: Record<AuditStatus, string> = { none: "Pas encore contrôlée", checked: "Contrôlée", to_justify: "À justifier" };
