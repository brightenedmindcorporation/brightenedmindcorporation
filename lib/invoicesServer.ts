import "server-only";
import type { Invoice } from "@/lib/invoices";

const iso = (v: any): string => (v?.toDate ? v.toDate().toISOString() : v ? String(v) : "");

export function toInvoice(id: string, d: any): Invoice {
  return {
    id,
    number: d.number || "",
    kind: d.kind === "purchase" ? "purchase" : "sale",
    date: d.date || "",
    party: d.party || "",
    partyTaxId: d.partyTaxId || undefined,
    amount: Number(d.amount) || 0,
    vat: d.vat !== undefined && d.vat !== null ? Number(d.vat) : undefined,
    currency: d.currency === "CDF" ? "CDF" : "USD",
    description: d.description || "",
    department: d.department || "academia",
    ledgerRef: d.ledgerRef || undefined,
    fileUrl: d.fileUrl || undefined,
    fileName: d.fileName || undefined,
    createdAt: iso(d.createdAt),
    createdByUid: d.createdByUid || "",
    createdByName: d.createdByName || "",
    voided: Boolean(d.voided),
    voidReason: d.voidReason || undefined,
    auditStatus: d.auditStatus === "checked" || d.auditStatus === "to_justify" ? d.auditStatus : "none",
    auditNote: d.auditNote || undefined,
    auditedBy: d.auditedBy || undefined,
    auditedAt: iso(d.auditedAt) || undefined,
  };
}

