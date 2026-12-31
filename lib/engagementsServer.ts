import "server-only";
import { getAdminDb } from "@/lib/firebase-admin";
import { CONTRACT_TYPES, DOCUMENTS_RECEIVED, MARITAL_STATUS, MOBILE_OPERATORS, PAYMENT_MODES, engagementMissing, paymentDetailsFor, type Engagement } from "@/lib/engagement";
import { isDepartment } from "@/lib/roles";
import { isPhone } from "@/lib/staffProfile";

const iso = (v: any): string => (v?.toDate ? v.toDate().toISOString() : v ? String(v) : "");
const text = (v: unknown, max: number) => String(v ?? "").replace(/[ \t]+/g, " ").trim().slice(0, max);
const isDate = (v: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(v)) && !isNaN(new Date(`${v}T12:00:00`).getTime());

export function toEngagement(id: string, d: any): Engagement {
  return {
    id,
    number: d.number || undefined,
    status: d.status || "draft",
    lastName: d.lastName || "", middleName: d.middleName || "", firstName: d.firstName || "",
    gender: d.gender === "M" || d.gender === "F" ? d.gender : "",
    dateOfBirth: d.dateOfBirth || "", placeOfBirth: d.placeOfBirth || "", nationality: d.nationality || "", maritalStatus: d.maritalStatus || "",
    address: d.address || "", phone: d.phone || "", email: d.email || "", idType: d.idType || "", idNumber: d.idNumber || "",
    jobTitle: d.jobTitle || "", department: d.department || "", supervisor: d.supervisor || "", workplace: d.workplace || "",
    contractType: d.contractType || "", startDate: d.startDate || "", endDate: d.endDate || "", probationMonths: d.probationMonths || "", schedule: d.schedule || "",
    salaryAmount: d.salaryAmount || "", salaryCurrency: d.salaryCurrency === "CDF" ? "CDF" : "USD", paymentMode: d.paymentMode || "", bankName: d.bankName || "", bankAccount: d.bankAccount || "", accountHolder: d.accountHolder || "", mobileOperator: d.mobileOperator || "", mobileNumber: d.mobileNumber || "", mobileHolder: d.mobileHolder || "", benefits: d.benefits || "",
    documents: Array.isArray(d.documents) ? d.documents : [], particularClauses: d.particularClauses || "",
    staffUid: d.staffUid || undefined, employeeNo: d.employeeNo || undefined, salaryHistory: Array.isArray(d.salaryHistory) ? d.salaryHistory : [], createdByName: d.createdByName || undefined, createdAt: iso(d.createdAt) || undefined,
    signedAt: d.signedAt || undefined, endedAt: d.endedAt || undefined, endReason: d.endReason || undefined,
  };
}

/** What the administration typed, cleaned. Returns an error message or the values to store. */
export function cleanEngagement(body: any): { error: string } | { fields: Record<string, unknown> } {
  const department = isDepartment(body.department) || body.department === "direction" ? String(body.department) : "";
  const f: Record<string, unknown> = {
    lastName: text(body.lastName, 40).toUpperCase(), middleName: text(body.middleName, 40).toUpperCase(), firstName: text(body.firstName, 40),
    gender: body.gender === "M" || body.gender === "F" ? body.gender : "",
    dateOfBirth: isDate(body.dateOfBirth) ? String(body.dateOfBirth) : "", placeOfBirth: text(body.placeOfBirth, 60), nationality: text(body.nationality, 40),
    maritalStatus: (MARITAL_STATUS as readonly string[]).includes(body.maritalStatus) ? body.maritalStatus : "",
    address: text(body.address, 200), phone: text(body.phone, 24), email: text(body.email, 120).toLowerCase(), idType: text(body.idType, 40), idNumber: text(body.idNumber, 40),
    jobTitle: text(body.jobTitle, 80), department, supervisor: text(body.supervisor, 80), workplace: text(body.workplace, 80),
    contractType: (CONTRACT_TYPES as readonly string[]).includes(body.contractType) ? body.contractType : "",
    startDate: isDate(body.startDate) ? String(body.startDate) : "", endDate: isDate(body.endDate) ? String(body.endDate) : "",
    probationMonths: /^\d{1,2}$/.test(String(body.probationMonths ?? "")) ? String(body.probationMonths) : "", schedule: text(body.schedule, 120),
    salaryAmount: Number.isFinite(Number(body.salaryAmount)) && Number(body.salaryAmount) > 0 && Number(body.salaryAmount) < 1e9 ? String(Math.round(Number(body.salaryAmount) * 100) / 100) : "",
    salaryCurrency: body.salaryCurrency === "CDF" ? "CDF" : "USD",
    paymentMode: (PAYMENT_MODES as readonly string[]).includes(body.paymentMode) ? body.paymentMode : "",
    ...paymentDetailsFor(PAYMENT_MODES.includes(body.paymentMode) ? body.paymentMode : "", {
      bankName: text(body.bankName, 60), bankAccount: text(body.bankAccount, 40), accountHolder: text(body.accountHolder, 80),
      mobileOperator: (MOBILE_OPERATORS as readonly string[]).includes(body.mobileOperator) ? body.mobileOperator : "", mobileNumber: text(body.mobileNumber, 24), mobileHolder: text(body.mobileHolder, 80),
    }),
    benefits: text(body.benefits, 200),
    documents: Array.isArray(body.documents) ? body.documents.filter((d: unknown) => (DOCUMENTS_RECEIVED as readonly string[]).includes(String(d))) : [],
    particularClauses: String(body.particularClauses ?? "").trim().slice(0, 1200),
    staffUid: text(body.staffUid, 128),
  };
  const missing = engagementMissing(f as Partial<Engagement>);
  if (missing.length) return { error: `Il manque : ${missing.join(", ")}.` };
  if (!department) return { error: "Choisissez le département." };
  if (f.phone && !isPhone(String(f.phone))) return { error: "Numéro de téléphone invalide." };
  if (f.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(f.email))) return { error: "Adresse e-mail invalide." };
  if (f.contractType === "Contrat à durée déterminée" && !f.endDate) return { error: "Un contrat à durée déterminée a une date de fin." };
  if (f.endDate && String(f.endDate) <= String(f.startDate)) return { error: "La date de fin doit suivre la date de début." };
  return { fields: f };
}

/** ENG-2026-0001, ENG-2026-0002… never reused. */
export async function nextEngagementNumber(): Promise<string> {
  const db = getAdminDb();
  const ref = db.collection("counters").doc("engagements");
  const year = new Date().getFullYear();
  const n = await db.runTransaction(async (tx) => {
    const data = ((await tx.get(ref)).data() || {}) as { year?: number; n?: number };
    const next = data.year === year ? (data.n || 0) + 1 : 1;
    tx.set(ref, { year, n: next }, { merge: true });
    return next;
  });
  return `ENG-${year}-${String(n).padStart(4, "0")}`;
}
