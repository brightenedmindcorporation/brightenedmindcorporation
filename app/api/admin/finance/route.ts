import { NextResponse } from "next/server";
import { FieldValue } from "firebase-admin/firestore";
import { isAdminConfigured, getAdminAuth, getAdminDb } from "@/lib/firebase-admin";
import { ACCOUNTS, categoriesFor, isMonthlyCategory, type Account, type Currency, type EntryType, type JournalLine, type PaymentDetails } from "@/lib/finance";
import { clampMonths } from "@/lib/academy/billing";
import { getFees, installmentPatch, monthsPaidPatch, notifyReinstated, revertInstallment, revertMonths } from "@/lib/academy/billingServer";
import { feeFor } from "@/lib/academy/billing";
import { hasPending, installmentError } from "@/lib/academy/installments";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { assertDepartment, canSee, getStaffCaller, type StaffCaller } from "@/lib/staffAuth";
import { logTrail } from "@/lib/auditTrail";
import { getApprovalSettings, needsApproval } from "@/lib/approval";
import { createNotification } from "@/lib/notifications";
import { isDepartment, oversees, can, type Department, type Permission } from "@/lib/roles";

// Live administration data: never cached.
export const dynamic = "force-dynamic";

const TYPES: EntryType[] = ["income", "expense", "withdrawal", "transfer"];
const ACCOUNT_IDS = ACCOUNTS.map((a) => a.id) as Account[];
const MANUAL_ACCOUNTS: Account[] = ACCOUNT_IDS.filter((a) => a !== "online");

class HttpError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

/** Any staff member with the permission; the department rules are applied per operation. */
async function requireStaff(request: Request, permission: Permission): Promise<StaffCaller> {
  if (!isAdminConfigured()) throw new HttpError("Serveur non configuré.", 503);
  return getStaffCaller(bearer(request), permission);
}

/** Only the DG, or the director of the department the entry belongs to, may change or cancel an entry. */
function assertCanAmend(caller: StaffCaller, department: string) {
  if (oversees(caller.role)) return;
  if (caller.role !== "director") throw new HttpError("Seul le directeur du département ou le DG peut modifier ou annuler une opération.", 403);
  assertDepartment(caller, department);
}

const moneyText = (e: { type: string; amount: number; currency: string; category?: string; party?: string }) =>
  `${e.amount} ${e.currency}${e.category ? ` · ${e.category}` : ""}${e.party ? ` · ${e.party}` : ""}`;

const fail = (error: any) => {
  if (!(error instanceof HttpError) && !(error instanceof AuthError)) console.error("Finance API error:", error);
  const status = error instanceof HttpError || error instanceof AuthError ? error.status : 500;
  return NextResponse.json({ error: error?.message || "Erreur serveur." }, { status });
};

const iso = (v: any): string | undefined => {
  if (!v) return undefined;
  if (typeof v.toDate === "function") return v.toDate().toISOString();
  if (v instanceof Date) return v.toISOString();
  return String(v);
};

const text = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);

/** Mobile money / bank details: only the fields that belong to the account, trimmed; nothing for cash. */
function cleanDetails(raw: any, account: Account): PaymentDetails | null {
  if (account !== "mobile" && account !== "bank") return null;
  const source = raw && typeof raw === "object" ? raw : {};
  const keys = account === "mobile" ? ["operator", "phone", "reference"] : ["bankName", "reference", "accountRef"];
  const out: Record<string, string> = {};
  for (const key of keys) {
    const value = text(source[key], 80);
    if (value) out[key] = value;
  }
  return Object.keys(out).length ? (out as PaymentDetails) : null;
}

/** The same transaction reference twice on one account is almost always a double entry. */
async function assertNewReference(details: PaymentDetails | null, account: Account, exceptId?: string) {
  const reference = details?.reference;
  if (!reference) return;
  const snap = await getAdminDb().collection("ledger").where("details.reference", "==", reference).get();
  const clash = snap.docs.find((d) => d.id !== exceptId && d.data().account === account && !d.data().voided);
  if (clash) throw new HttpError(`Cette référence est déjà enregistrée (${clash.data().receiptNo || "une autre opération"}). Vérifiez qu'il ne s'agit pas d'un doublon.`, 409);
}

/** Validates the fields of a manual entry (shared by create and edit). */
function cleanEntry(body: any) {
  const type = body.type as EntryType;
  if (!TYPES.includes(type)) throw new HttpError("Type d'opération invalide.");
  const account = body.account as Account;
  if (!MANUAL_ACCOUNTS.includes(account)) throw new HttpError("Choisissez le compte (caisse, mobile money ou banque).");
  let toAccount: Account | undefined;
  if (type === "transfer") {
    toAccount = body.toAccount as Account;
    if (!MANUAL_ACCOUNTS.includes(toAccount)) throw new HttpError("Choisissez le compte de destination.");
    if (toAccount === account) throw new HttpError("Les deux comptes du transfert doivent être différents.");
  }
  const amount = Math.round(Number(body.amount) * 100) / 100;
  if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000) throw new HttpError("Montant invalide.");
  const currency = body.currency as Currency;
  if (currency !== "USD" && currency !== "CDF") throw new HttpError("Devise invalide.");
  const date = text(body.date, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isNaN(new Date(`${date}T12:00:00`).getTime())) throw new HttpError("Date invalide.");
  const category = text(body.category, 80) || categoriesFor(type)[0];
  const description = text(body.description, 300);
  const party = text(body.party, 120);
  if (type === "income" && !party && !body.studentUid) throw new HttpError("Indiquez qui a payé.");
  return { type, account, toAccount: toAccount ?? null, amount, currency, date, category, description, party, details: cleanDetails(body.details, account) };
}

function ledgerLine(id: string, d: any): JournalLine {
  return {
    id,
    source: "manual",
    type: d.type,
    account: d.account,
    ...(d.toAccount ? { toAccount: d.toAccount } : {}),
    amount: Number(d.amount) || 0,
    currency: d.currency === "CDF" ? "CDF" : "USD",
    category: d.category || "",
    description: d.description || "",
    party: d.party || "",
    date: d.date || (iso(d.createdAt) || "").slice(0, 10),
    receiptNo: d.receiptNo || undefined,
    studentUid: d.studentUid || undefined,
    langCode: d.langCode || undefined,
    matricule: d.matricule || undefined,
    details: d.details || undefined,
    months: d.months || undefined,
    paidUntil: d.paidUntilAfter || undefined,
    cycleStart: d.cycleStart || undefined,
    voided: Boolean(d.voided),
    voidReason: d.voidReason || undefined,
    createdAt: iso(d.createdAt),
    department: d.department || "academia",
    createdByName: d.createdByName || undefined,
    createdByUid: d.createdByUid || undefined,
    approval: d.approval || undefined,
    approvalNote: d.approvalNote || undefined,
  };
}

/** An online payment that never went through the real gateway (simulation during tests). */
const isTestPayment = (d: any) => d.simulated === true || d.test === true || (d.status === "paid" && !d.transactionId);

function paymentLine(id: string, d: any): JournalLine {
  const when = iso(d.confirmedAt) || iso(d.createdAt) || "";
  return {
    id,
    source: "online",
    type: "income",
    account: "online",
    amount: Number(d.amount) || 0,
    currency: d.currency === "CDF" ? "CDF" : "USD",
    category: "Frais d'inscription",
    description: `${d.langCode ? `Paiement en ligne (${d.langCode})` : "Paiement en ligne"}${d.months > 1 ? ` · ${d.months} mois` : ""}`,
    months: d.months || undefined,
    paidUntil: d.paidUntilAfter || undefined,
    details: d.operator || d.phone || d.transactionId ? { operator: d.operator || undefined, phone: d.phone || undefined, reference: d.transactionId || undefined } : undefined,
    party: d.studentName || "",
    date: when.slice(0, 10),
    studentUid: d.uid || undefined,
    langCode: d.langCode || undefined,
    matricule: d.matricule || undefined,
    status: d.status,
    test: isTestPayment(d),
    createdAt: iso(d.createdAt),
    department: "academia",
  };
}

export async function GET(request: Request) {
  try {
    const caller = await requireStaff(request, "finance.read");
    const db = getAdminDb();
    const [ledgerSnap, paySnap] = await Promise.all([db.collection("ledger").limit(3000).get(), db.collection("payments").limit(1000).get()]);
    // DG and auditors: everything. Director: their department. Agent: only what they recorded themselves.
    const lines: JournalLine[] = [
      ...ledgerSnap.docs.filter((doc) => canSee(caller, { department: doc.data().department, actorUid: doc.data().createdByUid })).map((doc) => ledgerLine(doc.id, doc.data())),
      ...(caller.role === "agent" ? [] : paySnap.docs.filter((doc) => canSee(caller, { department: "academia", actorUid: null }) || oversees(caller.role))
        .filter((doc) => ["paid", "pending"].includes(doc.data().status))
        .map((doc) => paymentLine(doc.id, doc.data()))),
    ];
    lines.sort((a, b) => (b.date || "").localeCompare(a.date || "") || (b.createdAt || "").localeCompare(a.createdAt || ""));
    return NextResponse.json({ lines });
  } catch (error) {
    return fail(error);
  }
}

/** Next receipt number: REC-2026-0001, REC-2026-0002… (never reused). */
async function nextReceiptNo(): Promise<string> {
  const db = getAdminDb();
  const ref = db.collection("counters").doc("ledgerReceipts");
  const year = new Date().getFullYear();
  const n = await db.runTransaction(async (tx) => {
    const snap = await tx.get(ref);
    const data = (snap.data() || {}) as { year?: number; n?: number };
    const next = data.year === year ? (data.n || 0) + 1 : 1;
    tx.set(ref, { year, n: next }, { merge: true });
    return next;
  });
  return `REC-${year}-${String(n).padStart(4, "0")}`;
}

export async function POST(request: Request) {
  try {
    const caller = await requireStaff(request, "finance.write");
    const admin = caller.email;
    const body = await request.json();
    const entry = cleanEntry(body);
    // The money belongs to a department: the person's own, or (DG) the one they pick, Academia by default.
    const department: Department = oversees(caller.role) ? (isDepartment(body.department) ? body.department : "academia") : (caller.department as Department);
    // Students and their tuition belong to BM Academia only.
    if (department !== "academia" && (body.studentUid || body.langCode)) throw new HttpError("Les étudiants et leurs mensualités concernent BM Academia uniquement.");
    await assertNewReference(entry.details, entry.account);
    const db = getAdminDb();

    const studentUid = text(body.studentUid, 128);
    const langCode = text(body.langCode, 20);
    const matricule = text(body.matricule, 40);
    const link = entry.type === "income" && studentUid ? { studentUid, ...(langCode ? { langCode } : {}), ...(matricule ? { matricule } : {}) } : {};

    const receiptNo = entry.type === "income" ? await nextReceiptNo() : null;
    const ref = db.collection("ledger").doc();

    // A tuition payment taken at the desk counts like an online one: the enrolment is marked as paid and its due
    // date moves forward by the months paid (it is never approved by it). Other fees only mark it as paid.
    let enrollmentMarked = false;
    let tuition: { months: number; before?: string; after: string; reinstated: boolean; stillBlocked: boolean; cycleStart?: string } | null = null;
    let installment: { amountUsd: number; completed: number; balance: number; before: any; after: any; paidUntil: string; reinstated: boolean; stillBlocked: boolean } | null = null;
    // Optional: the day the months are counted from (the course start), when the student pays later than they started.
    const cycleRaw = text(body.cycleStart, 10);
    const cycleStart = /^\d{4}-\d{2}-\d{2}$/.test(cycleRaw) && !isNaN(new Date(`${cycleRaw}T12:00:00`).getTime()) ? cycleRaw : undefined;
    if (entry.type === "income" && studentUid && langCode && /^(Frais|Mensualité)/.test(entry.category)) {
      const enrollmentRef = db.collection("enrollments").doc(`${studentUid}_${langCode}`);
      const snap = await enrollmentRef.get();
      if (snap.exists) {
        const enrollmentData = snap.data() as Record<string, any>;
        const pendingNow = hasPending({ cycleStart: enrollmentData.cycleStart, cyclePaid: Number(enrollmentData.cyclePaid) || undefined });
        if (isMonthlyCategory(entry.category) && (body.partial === true || pendingNow)) {
          // Part payment (acompte), or a payment made while a month is being paid in several times: the access follows the money.
          const fees = await getFees();
          const fee = feeFor(enrollmentData.studyDays, fees);
          const rate = (await getApprovalSettings()).cdfPerUsd;
          const raw = body.partial === true ? (entry.currency === "CDF" ? entry.amount / rate : entry.amount) : clampMonths(body.months) * fee;
          const amountUsd = Math.round(raw * 100) / 100;
          const problem = installmentError(amountUsd, { cycleStart: enrollmentData.cycleStart, cyclePaid: Number(enrollmentData.cyclePaid) || undefined }, fee);
          if (problem) throw new HttpError(problem);
          const r = installmentPatch(enrollmentData, { amountUsd, fees, paymentRef: ref.id, method: entry.account, by: admin, from: cycleStart });
          await enrollmentRef.set(r.patch, { merge: true });
          installment = { amountUsd, completed: r.completed, balance: r.balance, before: r.before, after: r.after, paidUntil: r.after.paidUntil as string, reinstated: r.reinstated, stillBlocked: r.stillBlocked };
          if (r.reinstated) await notifyReinstated(studentUid, langCode, r.after.paidUntil as string);
        } else if (isMonthlyCategory(entry.category)) {
          const result = monthsPaidPatch(snap.data(), { months: clampMonths(body.months), fees: await getFees(), paymentRef: ref.id, method: entry.account, by: admin, from: cycleStart });
          await enrollmentRef.set(result.patch, { merge: true });
          tuition = { months: result.months, before: result.before, after: result.after, reinstated: result.reinstated, stillBlocked: result.stillBlocked, cycleStart };
          if (result.reinstated) await notifyReinstated(studentUid, langCode, result.after);
        } else {
          await enrollmentRef.set({ paid: true, paidAt: new Date().toISOString(), paymentRef: ref.id, paidMethod: entry.account }, { merge: true });
        }
        enrollmentMarked = true;
      }
    }

    const monthsInfo = tuition ? { months: tuition.months, paidUntilBefore: tuition.before ?? null, paidUntilAfter: tuition.after, ...(tuition.cycleStart ? { cycleStart: tuition.cycleStart } : {}) } : {};
    const installmentInfo = installment ? { installment: { amountUsd: installment.amountUsd, completed: installment.completed, balance: installment.balance, before: JSON.parse(JSON.stringify(installment.before)), after: JSON.parse(JSON.stringify(installment.after)) } } : {};
    const description = entry.description || (installment ? (installment.balance > 0 ? `Acompte de ${installment.amountUsd} $ · il reste ${installment.balance} $ à payer` : `Mensualité complétée (${installment.amountUsd} $)`) : tuition ? `${tuition.months} mois payé${tuition.months > 1 ? "s" : ""}` : "");
    // An expense or withdrawal at or above the threshold, recorded by anyone but the DG, waits for the DG's approval.
    const pending = !can(caller.role, "expense.approve") && needsApproval(await getApprovalSettings(), entry);
    const doc = { ...entry, description, ...link, ...monthsInfo, ...installmentInfo, receiptNo, voided: false, createdAt: new Date(), createdBy: admin, createdByUid: caller.uid, createdByName: caller.name, department, ...(pending ? { approval: "pending" } : {}) };
    await ref.set(doc);
    if (pending) {
      try {
        await createNotification({ audience: "admin", type: "expense-approval", title: "Dépense à approuver", message: `${caller.name} : ${moneyText(entry)}`, link: "/admin?tab=payments" });
      } catch (error) {
        console.error("Approval notification failed (non-fatal):", error);
      }
    }
    await logTrail(caller, {
      action: `money.${entry.type}`,
      summary: `${pending ? "[À approuver par le DG] " : ""}A enregistré ${entry.type === "income" ? "une entrée" : entry.type === "expense" ? "une dépense" : entry.type === "withdrawal" ? "un retrait" : "un transfert"} (${moneyText(entry)})${receiptNo ? ` — reçu ${receiptNo}` : ""}`,
      department,
      target: { type: "ledger", id: ref.id, label: receiptNo || entry.category },
      amount: { value: entry.amount, currency: entry.currency },
      details: { account: entry.account, ...(entry.toAccount ? { toAccount: entry.toAccount } : {}), ...(tuition ? { months: tuition.months } : {}) },
    });

    const line = ledgerLine(ref.id, doc);
    return NextResponse.json({ line, enrollmentMarked, paidUntil: tuition?.after ?? installment?.paidUntil ?? null, reinstated: tuition?.reinstated ?? installment?.reinstated ?? false, stillBlocked: tuition?.stillBlocked ?? installment?.stillBlocked ?? false, installment: installment ? { balance: installment.balance, completed: installment.completed, amountUsd: installment.amountUsd } : null });
  } catch (error) {
    return fail(error);
  }
}

/** Edit an entry, cancel it (kept in the journal, ignored in the totals) or restore it. */
export async function PATCH(request: Request) {
  try {
    const caller = await requireStaff(request, "finance.write");
    const body = await request.json();
    const id = text(body.id, 128);
    if (!id) throw new HttpError("Identifiant requis.");
    const ref = getAdminDb().collection("ledger").doc(id);
    const snap = await ref.get();
    if (!snap.exists) throw new HttpError("Opération introuvable.", 404);
    const current = snap.data() as any;
    const entryDepartment = current.department || "academia";

    // The DG decides on a waiting expense. The decision is final for that line and is written in the trail.
    if (body.action === "approve" || body.action === "refuse") {
      const dg = await requireStaff(request, "expense.approve");
      if (current.approval !== "pending") throw new HttpError("Cette dépense n'est pas en attente d'approbation.");
      const note = text(body.reason, 200);
      if (body.action === "refuse" && !note) throw new HttpError("Indiquez le motif du refus.");
      const decision = body.action === "approve" ? { approval: "approved", approvedAt: new Date(), approvedBy: dg.email } : { approval: "refused", approvalNote: note, approvedAt: new Date(), approvedBy: dg.email };
      await ref.update(decision);
      await logTrail(dg, {
        action: body.action === "approve" ? "expense.approve" : "expense.refuse",
        summary: `${body.action === "approve" ? "A approuvé" : "A refusé"} la dépense de ${current.createdByName || "—"} (${moneyText(current)})${note ? ` — motif : ${note}` : ""}`,
        department: entryDepartment,
        target: { type: "ledger", id, label: current.receiptNo || current.category },
        amount: { value: Number(current.amount) || 0, currency: current.currency || "USD" },
      });
      return NextResponse.json({ line: ledgerLine(id, (await ref.get()).data()) });
    }

    assertCanAmend(caller, entryDepartment);

    let patch: Record<string, any>;
    if (body.action === "void") {
      patch = { voided: true, voidReason: text(body.reason, 200), voidedAt: new Date() };
    } else if (body.action === "restore") {
      patch = { voided: false, voidReason: FieldValue.delete(), voidedAt: FieldValue.delete() };
    } else {
      patch = { ...cleanEntry({ ...current, ...body }), editedAt: new Date() };
      // A director who raises an expense above the threshold sends it back to the DG.
      const changedAmount = Number(patch.amount) !== Number(current.amount) || patch.currency !== current.currency;
      if (!can(caller.role, "expense.approve") && (changedAmount || current.approval !== "approved") && needsApproval(await getApprovalSettings(), patch as any)) patch.approval = "pending";
      await assertNewReference(patch.details, patch.account, id);
      if (current.type !== patch.type) throw new HttpError("Le type d'une opération ne peut pas être changé : annulez-la et recréez-la.");
    }

    // A cancelled tuition payment takes its months back; a restored one gives them again.
    const enrollmentId = current.studentUid && current.langCode ? `${current.studentUid}_${current.langCode}` : "";
    if (enrollmentId && current.installment) {
      if (body.action === "void" && !current.voided) {
        await revertInstallment(enrollmentId, current.installment.before || {}, current.installment.after || {}, current.installment.completed || 0);
      } else if (body.action === "restore" && current.voided) {
        const enrollmentRef = getAdminDb().collection("enrollments").doc(enrollmentId);
        const enrollment = await enrollmentRef.get();
        if (enrollment.exists) {
          const r = installmentPatch(enrollment.data(), { amountUsd: current.installment.amountUsd, fees: await getFees(), paymentRef: id, method: current.account });
          await enrollmentRef.set(r.patch, { merge: true });
          patch.installment = { amountUsd: current.installment.amountUsd, completed: r.completed, balance: r.balance, before: JSON.parse(JSON.stringify(r.before)), after: JSON.parse(JSON.stringify(r.after)) };
          if (r.reinstated) await notifyReinstated(current.studentUid, current.langCode, r.after.paidUntil as string);
        }
      }
    } else if (enrollmentId && current.months) {
      if (body.action === "void" && !current.voided) {
        await revertMonths(enrollmentId, current.paidUntilBefore, current.paidUntilAfter, current.months);
      } else if (body.action === "restore" && current.voided) {
        const enrollmentRef = getAdminDb().collection("enrollments").doc(enrollmentId);
        const enrollment = await enrollmentRef.get();
        if (enrollment.exists) {
          const result = monthsPaidPatch(enrollment.data(), { months: current.months, fees: await getFees(), paymentRef: id, method: current.account, from: current.cycleStart });
          await enrollmentRef.set(result.patch, { merge: true });
          patch.paidUntilBefore = result.before ?? null;
          patch.paidUntilAfter = result.after;
          if (result.reinstated) await notifyReinstated(current.studentUid, current.langCode, result.after);
        }
      }
    }
    await ref.update(patch);
    await logTrail(caller, {
      action: body.action === "void" ? "money.void" : body.action === "restore" ? "money.restore" : "money.edit",
      summary: `${body.action === "void" ? "A annulé" : body.action === "restore" ? "A rétabli" : "A modifié"} l'opération ${current.receiptNo || id} (${moneyText(current)})${body.action === "void" && patch.voidReason ? ` — motif : ${patch.voidReason}` : ""}`,
      department: entryDepartment,
      target: { type: "ledger", id, label: current.receiptNo || current.category },
      amount: { value: Number(current.amount) || 0, currency: current.currency || "USD" },
      ...(body.action ? {} : { details: { before: { amount: current.amount, category: current.category, account: current.account, date: current.date }, after: { amount: patch.amount, category: patch.category, account: patch.account, date: patch.date } } }),
    });
    const fresh = await ref.get();
    return NextResponse.json({ line: ledgerLine(id, fresh.data()) });
  } catch (error) {
    return fail(error);
  }
}

/**
 * ?id=…                       permanently deletes a manual entry
 * ?payment=…[&reset=1]        deletes one online payment record (e.g. a test); reset=1 also un-marks the enrolment as paid
 * ?tests=1[&reset=1]          deletes every online payment recognised as a test
 */
export async function DELETE(request: Request) {
  try {
    const caller = await requireStaff(request, "finance.write");
    const db = getAdminDb();
    const url = new URL(request.url);
    const reset = url.searchParams.get("reset") === "1";

    const unmark = async (paymentId: string, d: any) => {
      if (!reset || !d.uid || !d.langCode) return;
      // The months this payment gave are taken back too (only if no later payment has moved the due date since).
      if (d.months && d.paidUntilAfter) await revertMonths(`${d.uid}_${d.langCode}`, d.paidUntilBefore, d.paidUntilAfter, d.months);
      const enrollmentRef = db.collection("enrollments").doc(`${d.uid}_${d.langCode}`);
      const snap = await enrollmentRef.get();
      if (snap.exists && snap.data()?.paymentRef === paymentId) {
        await enrollmentRef.update({ paid: FieldValue.delete(), paidAt: FieldValue.delete(), paymentRef: FieldValue.delete() });
      }
    };

    const entryId = url.searchParams.get("id");
    if (entryId) {
      const ref = db.collection("ledger").doc(entryId);
      const entry = await ref.get();
      if (!entry.exists) throw new HttpError("Opération introuvable.", 404);
      const d = entry.data() as any;
      assertCanAmend(caller, d.department || "academia");
      if (!d.voided && d.installment && d.studentUid && d.langCode) await revertInstallment(`${d.studentUid}_${d.langCode}`, d.installment.before || {}, d.installment.after || {}, d.installment.completed || 0);
      if (!d.voided && d.months && d.studentUid && d.langCode) await revertMonths(`${d.studentUid}_${d.langCode}`, d.paidUntilBefore, d.paidUntilAfter, d.months);
      await ref.delete();
      await logTrail(caller, { action: "money.delete", summary: `A supprimé l'opération ${d.receiptNo || entryId} (${moneyText(d)})`, department: d.department || "academia", target: { type: "ledger", id: entryId, label: d.receiptNo || d.category }, amount: { value: Number(d.amount) || 0, currency: d.currency || "USD" }, details: { snapshot: { type: d.type, account: d.account, category: d.category, party: d.party, date: d.date, voided: Boolean(d.voided) } } });
      return NextResponse.json({ ok: true });
    }

    // Online payment records and test clean-up are DG-only.
    if (caller.role !== "dg") throw new HttpError("Seul le DG peut supprimer des paiements en ligne.", 403);
    const paymentId = url.searchParams.get("payment");
    if (paymentId) {
      const ref = db.collection("payments").doc(paymentId);
      const snap = await ref.get();
      if (!snap.exists) throw new HttpError("Paiement introuvable.", 404);
      await unmark(paymentId, snap.data());
      await ref.delete();
      await logTrail(caller, { action: "payment.delete", summary: `A supprimé le paiement en ligne ${paymentId} (${snap.data()?.amount ?? "?"} ${snap.data()?.currency ?? ""})`, department: "academia", target: { type: "payment", id: paymentId } });
      return NextResponse.json({ ok: true });
    }

    if (url.searchParams.get("tests") === "1") {
      const snap = await db.collection("payments").limit(1000).get();
      let removed = 0;
      for (const doc of snap.docs) {
        if (!isTestPayment(doc.data())) continue;
        await unmark(doc.id, doc.data());
        await doc.ref.delete();
        removed++;
      }
      await logTrail(caller, { action: "payment.delete-tests", summary: `A supprimé ${removed} paiement(s) de test`, department: "academia" });
      return NextResponse.json({ ok: true, removed });
    }

    throw new HttpError("Paramètre manquant.");
  } catch (error) {
    return fail(error);
  }
}
