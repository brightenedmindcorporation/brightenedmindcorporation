import "server-only";
import { Resend } from "resend";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase-admin";
import { createNotification } from "@/lib/notifications";
import { mailFrom } from "@/lib/mailFrom";
import { sendWithText } from "@/lib/mailText";
import { greeting } from "@/lib/salutation";
import { findProgramByCode } from "@/content/curriculum";
import { DEFAULT_FEES, addDays, addMonths, billingOf, cleanFees, clampMonths, daysBetween, feeFor, newPaidUntil, prettyIso, todayIso, type Billing, type Fees } from "@/lib/academy/billing";
import { applyInstallment, type CycleState } from "@/lib/academy/installments";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://bmcorporation-cd.com";

/** Fees and delays chosen by the administration (settings/fees), with the defaults for anything not set yet. */
export async function getFees(): Promise<Fees> {
  const snap = await getAdminDb().collection("settings").doc("fees").get();
  return cleanFees(snap.data() ?? {}, DEFAULT_FEES);
}

export async function saveFees(input: Partial<Record<keyof Fees, unknown>>): Promise<Fees> {
  const current = await getFees();
  const next = cleanFees(input, current);
  await getAdminDb().collection("settings").doc("fees").set({ ...next, updatedAt: new Date().toISOString() });
  return next;
}

const programLabel = (code?: string) => findProgramByCode(code ?? "")?.label ?? code ?? "";

/**
 * Fields to write on an enrolment when `months` months have been paid: the payment itself, the new due date and,
 * when the access had been suspended for non-payment, the reinstatement. A suspension decided by the
 * administration for another reason is never lifted by a payment.
 */
export function monthsPaidPatch(
  enrollment: Record<string, any> | undefined,
  opts: { months: number; fees: Fees; paymentRef: string; method?: string; now?: Date; by?: string; from?: string }
) {
  const now = opts.now ?? new Date();
  const today = now.toISOString().slice(0, 10);
  const months = clampMonths(opts.months);
  const before: string | undefined = typeof enrollment?.paidUntil === "string" ? enrollment.paidUntil : undefined;
  // `from` = the date the months are counted from (the day the course started), chosen by the administration
  // when the student pays later than they started: the due date then follows the start, not the payment day.
  const after = opts.from ? addMonths(opts.from, months) : newPaidUntil(before, months, today, opts.fees.graceDays);
  // A due date already past its grace period would shut the access again at the next sign-in: no reinstatement then.
  const stillBlocked = billingOf({ paidUntil: after, studyDays: enrollment?.studyDays }, opts.fees, today).state === "blocked";
  const reinstated = enrollment?.status === "Suspended" && enrollment?.suspendedFor === "payment" && !stillBlocked;
  const patch: Record<string, any> = {
    paid: true,
    paidAt: now.toISOString(),
    paymentRef: opts.paymentRef,
    paidUntil: after,
    monthsPaid: FieldValue.increment(months),
    billingReminder: FieldValue.delete(),
    ...(opts.method ? { paidMethod: opts.method } : {}),
    ...(reinstated
      ? {
          status: "Approved",
          statusReason: FieldValue.delete(),
          suspendedAt: FieldValue.delete(),
          suspendedFor: FieldValue.delete(),
          history: FieldValue.arrayUnion({ at: now.toISOString(), by: opts.by || "paiement", action: "reactivated", reason: "Mensualité payée" }),
        }
      : {}),
  };
  return { patch, before, after, months, reinstated, stillBlocked };
}

/** What is stored about the month in progress. */
const stateOf = (e: Record<string, any> | undefined): CycleState => ({
  paidUntil: typeof e?.paidUntil === "string" ? e.paidUntil : undefined,
  cycleStart: typeof e?.cycleStart === "string" ? e.cycleStart : undefined,
  cyclePaid: Number(e?.cyclePaid) > 0 ? Number(e?.cyclePaid) : undefined,
});

/**
 * Fields to write on an enrolment when `amountUsd` dollars have been paid, in part or in whole: the access follows the
 * money (see lib/academy/installments.ts). Reinstatement after a suspension for non-payment works as for whole months.
 */
export function installmentPatch(
  enrollment: Record<string, any> | undefined,
  opts: { amountUsd: number; fees: Fees; paymentRef: string; method?: string; now?: Date; by?: string; from?: string }
) {
  const now = opts.now ?? new Date();
  const today = now.toISOString().slice(0, 10);
  const fee = feeFor(enrollment?.studyDays, opts.fees);
  const before = stateOf(enrollment);
  const res = applyInstallment(before, opts.amountUsd, fee, today, opts.fees.graceDays, opts.from);
  const stillBlocked = billingOf({ paidUntil: res.paidUntil, studyDays: enrollment?.studyDays }, opts.fees, today).state === "blocked";
  const reinstated = enrollment?.status === "Suspended" && enrollment?.suspendedFor === "payment" && !stillBlocked;
  const open = res.cyclePaid > 0;
  const patch: Record<string, any> = {
    paid: true,
    paidAt: now.toISOString(),
    paymentRef: opts.paymentRef,
    paidUntil: res.paidUntil,
    cycleStart: open ? res.cycleStart : FieldValue.delete(),
    cyclePaid: open ? res.cyclePaid : FieldValue.delete(),
    ...(res.completed > 0 ? { monthsPaid: FieldValue.increment(res.completed) } : {}),
    billingReminder: FieldValue.delete(),
    ...(opts.method ? { paidMethod: opts.method } : {}),
    ...(reinstated
      ? {
          status: "Approved",
          statusReason: FieldValue.delete(),
          suspendedAt: FieldValue.delete(),
          suspendedFor: FieldValue.delete(),
          history: FieldValue.arrayUnion({ at: now.toISOString(), by: opts.by || "paiement", action: "reactivated", reason: "Mensualité payée" }),
        }
      : {}),
  };
  const after: CycleState = { paidUntil: res.paidUntil, cycleStart: open ? res.cycleStart : undefined, cyclePaid: open ? res.cyclePaid : undefined };
  return { patch, before, after, fee, completed: res.completed, balance: res.balance, reinstated, stillBlocked };
}

/** Takes back a part payment, only if nothing else has moved the enrolment since (same guard as for whole months). */
export async function revertInstallment(enrollmentId: string, before: CycleState, after: CycleState, completed = 0): Promise<boolean> {
  const ref = getAdminDb().collection("enrollments").doc(enrollmentId);
  const snap = await ref.get();
  const d = snap.data();
  if (!snap.exists || d?.paidUntil !== after.paidUntil || (Number(d?.cyclePaid) || 0) !== (after.cyclePaid || 0) || (d?.cycleStart || "") !== (after.cycleStart || "")) return false;
  await ref.update({
    paidUntil: before.paidUntil || FieldValue.delete(),
    cycleStart: before.cycleStart || FieldValue.delete(),
    cyclePaid: before.cyclePaid || FieldValue.delete(),
    ...(completed > 0 ? { monthsPaid: FieldValue.increment(-completed) } : {}),
  });
  return true;
}

/** Tells the student their access is back (best effort). */
export async function notifyReinstated(uid: string, langCode: string, paidUntil: string) {
  try {
    await createNotification({
      audience: uid,
      type: "enrollment-access",
      title: "Accès rétabli",
      message: `Merci pour votre paiement. Votre accès à la formation ${programLabel(langCode)} est rétabli jusqu'au ${prettyIso(paidUntil)}.`,
      link: "/academia/dashboard",
    });
  } catch (error) {
    console.error("Reinstatement notification failed (non-fatal):", error);
  }
}

/**
 * Cancels the extension a payment gave (the payment was voided or deleted): the due date goes back to what it was,
 * but only if nothing else has moved it since.
 */
export async function revertMonths(enrollmentId: string, before: string | undefined | null, after: string | undefined | null, months = 0): Promise<boolean> {
  if (!after) return false;
  const ref = getAdminDb().collection("enrollments").doc(enrollmentId);
  const snap = await ref.get();
  if (!snap.exists || snap.data()?.paidUntil !== after) return false;
  await ref.update({ paidUntil: before || FieldValue.delete(), ...(months > 0 ? { monthsPaid: FieldValue.increment(-months) } : {}) });
  return true;
}

/* ------------------------------------------------------------------ suspension */

/** Suspends an enrolment whose grace period is over. The student is told; the access comes back with the payment. */
async function suspendForPayment(ref: FirebaseFirestore.DocumentReference, data: Record<string, any>, billing: Billing) {
  const now = new Date().toISOString();
  await ref.update({
    status: "Suspended",
    suspendedFor: "payment",
    statusReason: "Mensualité non payée",
    suspendedAt: now,
    history: FieldValue.arrayUnion({ at: now, by: "automatique", action: "suspended", reason: `Mensualité impayée depuis le ${billing.paidUntil}` }),
  });
  try {
    await createNotification({
      audience: data.uid,
      type: "enrollment-access",
      title: "Accès suspendu : mensualité non payée",
      message: `Votre accès à la formation ${programLabel(data.langCode)} est suspendu faute de paiement. Payez votre mensualité (${billing.fee} $) pour le rétablir immédiatement.`,
      link: `/paiement?lang=${data.langCode}`,
    });
  } catch (error) {
    console.error("Suspension notification failed (non-fatal):", error);
  }
}

/** Used when a student signs in: an access past its grace period is suspended right away, without waiting for the daily job. */
export async function suspendIfOverdue(ref: FirebaseFirestore.DocumentReference, data: Record<string, any>, fees: Fees): Promise<boolean> {
  if (data.status !== "Approved") return false;
  const billing = billingOf(data, fees, todayIso());
  if (billing.state !== "blocked") return false;
  await suspendForPayment(ref, data, billing);
  return true;
}

/* ------------------------------------------------------------------- reminders */

interface Message {
  subject: string;
  title: string;
  body: string;
}

function reminderMessage(state: "soon" | "late" | "blocked", data: Record<string, any>, billing: Billing): Message {
  const label = programLabel(data.langCode);
  const due = prettyIso(billing.paidUntil);
  // A month already paid in part: the student is asked for what is left, not for the whole fee.
  const amount = billing.balance && billing.balance > 0 ? `il reste ${billing.balance} $ à payer sur ${billing.fee} $` : `${billing.fee} $`;
  if (state === "soon") {
    const when = billing.daysLeft === 0 ? "aujourd'hui" : billing.daysLeft === 1 ? "demain" : `dans ${billing.daysLeft} jours (${due})`;
    return {
      subject: "Votre mensualité arrive à échéance",
      title: "Mensualité à payer bientôt",
      body: `Votre mensualité de la formation ${label} (${amount}) est à payer ${when}. Réglez-la en ligne ou au bureau pour continuer sans interruption.`,
    };
  }
  if (state === "late") {
    return {
      subject: "Mensualité en retard",
      title: "Mensualité en retard",
      body: `Votre mensualité de la formation ${label} (${amount}) était due le ${due}. Sans paiement, votre accès sera suspendu le ${prettyIso(billing.blockOn)}.`,
    };
  }
  return {
    subject: "Votre accès est suspendu",
    title: "Accès suspendu : mensualité non payée",
    body: `Votre accès à la formation ${label} est suspendu faute de paiement. Payez votre mensualité (${amount}) : il est rétabli dès que le paiement est reçu.`,
  };
}

async function sendReminderEmail(resend: Resend | null, data: Record<string, any>, message: Message): Promise<boolean> {
  if (!resend || !data.email) return false;
  const { error } = await sendWithText(resend, {
    from: mailFrom("BM Academia"),
    to: String(data.email),
    replyTo: "info@bmcorporation-cd.com",
    subject: message.subject,
    html: `<div style="font-family: sans-serif; max-width: 560px; color: #333;">
      <h2 style="color: #7a1f2b; margin: 0 0 12px;">${greeting(data.name, data.gender)}</h2>
      <p>${message.body}</p>
      <p style="margin: 24px 0;"><a href="${SITE_URL}/paiement?lang=${encodeURIComponent(data.langCode)}" style="background: #7a1f2b; color: #fff; padding: 12px 24px; border-radius: 10px; text-decoration: none; font-weight: bold;">Payer ma mensualité</a></p>
      <p style="font-size: 13px; color: #666;">Vous avez déjà payé au bureau ? Répondez simplement à ce message et nous vérifions votre dossier.</p>
    </div>`,
  });
  if (error) console.error("Billing e-mail refused (non-fatal):", error);
  return !error;
}

/** Reminds ONE student now (the "Rappeler" button), whatever the automatic rules say. */
export async function remindNow(enrollmentId: string): Promise<{ emailSent: boolean; state: string }> {
  const ref = getAdminDb().collection("enrollments").doc(enrollmentId);
  const snap = await ref.get();
  if (!snap.exists) throw new Error("Inscription introuvable.");
  const data = snap.data()!;
  const fees = await getFees();
  const billing = billingOf(data, fees, todayIso());
  if (billing.state === "untracked") throw new Error("Cet étudiant n'a pas d'échéance mensuelle : fixez d'abord sa date d'échéance.");
  const state = billing.state === "ok" ? "soon" : billing.state;
  const message = reminderMessage(state, data, billing);
  const emailSent = await sendReminderEmail(process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null, data, message);
  await createNotification({ audience: data.uid, type: "billing", title: message.title, message: message.body, link: `/paiement?lang=${data.langCode}` });
  await ref.update({ billingReminder: { key: `${state}:${billing.paidUntil}`, at: new Date().toISOString(), manual: true } });
  return { emailSent, state };
}

export interface BillingSweepResult {
  checked: number;
  reminded: number;
  suspended: number;
}

/**
 * The daily check: suspends the accesses whose grace period is over and sends the reminders (a first one a few days
 * before the due date, then one every two days while the student is late). Called by the daily job and by the
 * "Vérifier maintenant" button.
 */
export async function runBillingSweep(): Promise<BillingSweepResult> {
  const db = getAdminDb();
  const fees = await getFees();
  const today = todayIso();
  const snap = await db.collection("enrollments").where("status", "==", "Approved").get();
  const resend = process.env.RESEND_API_KEY ? new Resend(process.env.RESEND_API_KEY) : null;
  const result: BillingSweepResult = { checked: 0, reminded: 0, suspended: 0 };
  const suspendedNames: string[] = [];

  for (const doc of snap.docs) {
    const data = doc.data();
    const billing = billingOf(data, fees, today);
    if (billing.state === "untracked" || billing.state === "ok") continue;
    result.checked++;

    try {
      if (billing.state === "blocked") {
        await suspendForPayment(doc.ref, data, billing);
        await sendReminderEmail(resend, data, reminderMessage("blocked", data, billing));
        result.suspended++;
        suspendedNames.push(String(data.name || data.email || data.uid));
        continue;
      }

      if (result.reminded >= 60) continue; // the rest goes out on the next run
      const key = `${billing.state}:${billing.paidUntil}`;
      const last = data.billingReminder as { key?: string; at?: string } | undefined;
      const lastDay = last?.at ? last.at.slice(0, 10) : "";
      const due = last?.key !== key || (billing.state === "late" && lastDay !== "" && daysBetween(lastDay, today) >= 2);
      if (!due) continue;

      const message = reminderMessage(billing.state, data, billing);
      await sendReminderEmail(resend, data, message);
      if (resend && data.email) await new Promise((r) => setTimeout(r, 600)); // below the provider's rate limit
      await createNotification({ audience: data.uid, type: "billing", title: message.title, message: message.body, link: `/paiement?lang=${data.langCode}` });
      await doc.ref.update({ billingReminder: { key, at: new Date().toISOString() } });
      result.reminded++;
    } catch (error) {
      console.error("Billing check failed for one enrolment (non-fatal):", doc.id, error);
    }
  }

  if (suspendedNames.length > 0) {
    try {
      await createNotification({
        audience: "admin",
        type: "billing",
        title: `${suspendedNames.length} accès suspendu(s) pour mensualité impayée`,
        message: suspendedNames.slice(0, 8).join(", ") + (suspendedNames.length > 8 ? "…" : ""),
        link: "/admin?tab=payments",
      });
    } catch (error) {
      console.error("Admin billing notification failed (non-fatal):", error);
    }
  }
  return result;
}

/** Sets (or removes) the due date of one enrolment by hand: the way to start following an older student. */
export async function setPaidUntil(enrollmentId: string, paidUntil: string, by: string): Promise<{ reinstated: boolean }> {
  const ref = getAdminDb().collection("enrollments").doc(enrollmentId);
  const snap = await ref.get();
  if (!snap.exists) throw new Error("Inscription introuvable.");
  const data = snap.data()!;
  if (paidUntil && !/^\d{4}-\d{2}-\d{2}$/.test(paidUntil)) throw new Error("Date invalide (AAAA-MM-JJ).");
  const now = new Date().toISOString();
  const patch: Record<string, any> = {
    paidUntil: paidUntil || FieldValue.delete(),
    billingReminder: FieldValue.delete(),
    history: FieldValue.arrayUnion({ at: now, by, action: "due-date", ...(paidUntil ? { paidUntil } : {}) }),
  };
  let reinstated = false;
  if (data.status === "Suspended" && data.suspendedFor === "payment" && (!paidUntil || paidUntil >= addDays(todayIso(), -(await getFees()).graceDays))) {
    Object.assign(patch, { status: "Approved", statusReason: FieldValue.delete(), suspendedAt: FieldValue.delete(), suspendedFor: FieldValue.delete() });
    reinstated = true;
  }
  await ref.update(patch);
  if (reinstated) await notifyReinstated(data.uid, data.langCode, paidUntil);
  return { reinstated };
}
