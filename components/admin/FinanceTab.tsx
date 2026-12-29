"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowRightLeft,
  Ban,
  Banknote,
  BellRing,
  CalendarClock,
  ChevronDown,
  Download,
  FlaskConical,
  Globe,
  HandCoins,
  Landmark,
  Pencil,
  Plus,
  Receipt,
  RefreshCw,
  Search,
  Settings2,
  Smartphone,
  Trash2,
  TrendingDown,
  TrendingUp,
  Undo2,
  Wallet,
  X,
} from "lucide-react";
import { auth } from "@/lib/firebase";
import { departmentLabel } from "@/lib/roles";
import {
  ACCOUNTS,
  CURRENCIES,
  TYPES,
  accountLabel,
  balances,
  categoriesFor,
  BANK_SUGGESTIONS,
  MOBILE_OPERATORS,
  counts,
  detailRows,
  detailsSummary,
  isMonthlyCategory,
  money,
  periodTotals,
  prettyDate,
  receiptHtml,
  today,
  toCsv,
  typeLabel,
  type Account,
  type Currency,
  type EntryType,
  type JournalLine,
} from "@/lib/finance";
import {
  DEFAULT_FEES,
  MONTH_CHOICES,
  PLAN_LABEL,
  addMonths,
  billingOf,
  billingText,
  feeFor,
  newPaidUntil,
  planOf,
  prettyIso,
  todayIso,
  type Billing,
  type Fees,
} from "@/lib/academy/billing";

type StudentRow = {
  id?: string;
  kind?: string;
  uid: string;
  name?: string;
  email?: string;
  langCode?: string;
  matricule?: string;
  status?: string;
  studyDays?: number;
  paidUntil?: string;
  suspendedFor?: string;
};
type Period = "month" | "30d" | "year" | "all" | "custom";

async function api(url: string, init: RequestInit = {}) {
  const idToken = await auth.currentUser?.getIdToken();
  const response = await fetch(url, { ...init, headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}`, ...(init.headers || {}) } });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Erreur serveur");
  return result;
}

const ACCOUNT_ICON: Record<Account, typeof Wallet> = { cash: Banknote, mobile: Smartphone, bank: Landmark, online: Globe };
const MANUAL_ACCOUNTS = ACCOUNTS.filter((a) => a.id !== "online");

const inputBase = "bg-surface-alt border border-line rounded-xl px-3 py-2.5 text-base text-ink placeholder:text-ink-faint focus:outline-none focus:border-red-600/60 min-h-[44px]";
const inputCls = `w-full ${inputBase}`;
const btnGhost = "inline-flex items-center justify-center gap-1.5 rounded-xl border border-line bg-surface text-ink-soft hover:text-ink hover:border-red-600/50 text-sm font-semibold px-3.5 min-h-[44px] transition";
const btnPrimary = "glow-accent bg-gradient-to-br from-red-600 to-red-900 hover:from-red-500 hover:to-red-800 disabled:opacity-50 text-white text-sm font-bold px-4 rounded-xl transition inline-flex items-center justify-center gap-2 min-h-[44px]";

/** The window opens at once (browsers block it otherwise); the signature of the person who established the receipt is then added when there is one. */
async function openReceipt(line: JournalLine) {
  const w = window.open("", "_blank");
  if (!w) {
    alert("Autorisez l'ouverture de fenêtres pour imprimer le reçu.");
    return;
  }
  let signature: string | undefined;
  if (line.createdByUid) {
    try {
      const idToken = await auth.currentUser?.getIdToken();
      const response = await fetch(`/api/staff/signature?uid=${encodeURIComponent(line.createdByUid)}`, { headers: { Authorization: `Bearer ${idToken}` }, cache: "no-store" });
      if (response.ok) {
        const blob = await response.blob();
        signature = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result));
          reader.onerror = reject;
          reader.readAsDataURL(blob);
        });
      }
    } catch {
      // no signature: the receipt is printed as before
    }
  }
  w.document.write(receiptHtml(line, signature));
  w.document.close();
}

function periodRange(period: Period, from: string, to: string): [string, string] {
  const now = new Date();
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  if (period === "month") return [iso(new Date(now.getFullYear(), now.getMonth(), 1, 12)), "9999-12-31"];
  if (period === "30d") return [iso(new Date(now.getTime() - 30 * 86400_000)), "9999-12-31"];
  if (period === "year") return [`${now.getFullYear()}-01-01`, "9999-12-31"];
  if (period === "custom") return [from || "0000-01-01", to || "9999-12-31"];
  return ["0000-01-01", "9999-12-31"];
}

interface FormState {
  type: EntryType;
  account: Account;
  toAccount: Account;
  amount: string;
  currency: Currency;
  date: string;
  category: string;
  description: string;
  party: string;
  student: StudentRow | null;
  /** Tuition payments: number of months covered. */
  months: number;
  /** Tuition payments: day the months are counted from (course start); empty = automatic. */
  cycleStart: string;
  /** Tuition payment made in part (acompte): the amount typed is what the student pays now. */
  partial: boolean;
  /** Mobile money / bank details. */
  operator: string;
  phone: string;
  reference: string;
  bankName: string;
  accountRef: string;
}

function Field({ label, children, hint }: { label: string; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="block text-sm font-semibold text-ink-soft mb-1.5">{label}</span>
      {children}
      {hint && <span className="block text-xs text-ink-faint mt-1">{hint}</span>}
    </label>
  );
}

function Segmented<T extends string>({ value, options, onChange }: { value: T; options: { id: T; label: string; icon?: typeof Wallet }[]; onChange: (v: T) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {options.map((o) => {
        const Icon = o.icon;
        const active = value === o.id;
        return (
          <button
            key={o.id}
            type="button"
            onClick={() => onChange(o.id)}
            className={`inline-flex items-center gap-2 px-3.5 rounded-xl border text-sm font-semibold min-h-[44px] transition ${
              active ? "bg-red-600 border-red-600 text-white" : "bg-surface-alt border-line text-ink-soft hover:text-ink"
            }`}
          >
            {Icon && <Icon size={15} />} {o.label}
          </button>
        );
      })}
    </div>
  );
}

/** The category a payment of this student most likely is: the first payment is the registration, the next ones are monthly fees. */
const defaultCategoryFor = (s: StudentRow) => (s.paidUntil ? "Mensualité" : "Frais d'inscription");

function EntryModal({
  initial,
  students,
  fees,
  languageLabel,
  onClose,
  onSaved,
}: {
  initial: { type: EntryType; line?: JournalLine; student?: StudentRow };
  students: StudentRow[];
  fees: Fees;
  languageLabel: (code?: string) => string;
  onClose: () => void;
  onSaved: (line: JournalLine, note?: string) => void;
}) {
  const editing = initial.line;
  const [form, setForm] = useState<FormState>(() => ({
    type: initial.type,
    account: editing?.account && editing.account !== "online" ? editing.account : "cash",
    toAccount: editing?.toAccount ?? "bank",
    amount: editing ? String(editing.amount) : "",
    currency: editing?.currency ?? "USD",
    date: editing?.date ?? today(),
    category: editing?.category ?? (initial.student ? defaultCategoryFor(initial.student) : categoriesFor(initial.type)[0]),
    description: editing?.description ?? "",
    party: editing?.party ?? initial.student?.name ?? initial.student?.email ?? "",
    student: initial.student ?? null,
    months: 1,
    cycleStart: "",
    partial: false,
    operator: editing?.details?.operator ?? "",
    phone: editing?.details?.phone ?? "",
    reference: editing?.details?.reference ?? "",
    bankName: editing?.details?.bankName ?? "",
    accountRef: editing?.details?.accountRef ?? "",
  }));
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  // Once the amount is typed by hand it is no longer recalculated from the fee and the number of months.
  const [amountTouched, setAmountTouched] = useState(Boolean(editing));
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((f) => ({ ...f, [key]: value }));

  const tuition = form.type === "income" && !editing && form.student !== null && isMonthlyCategory(form.category);
  const monthlyFee = form.student ? feeFor(form.student.studyDays, fees) : 0;
  useEffect(() => {
    if (!tuition || amountTouched || form.partial) return;
    setForm((f) => ({ ...f, amount: String(monthlyFee * f.months), currency: "USD" }));
  }, [tuition, amountTouched, monthlyFee, form.months, form.partial]);

  const matches = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q.length < 2) return [];
    return students.filter((s) => `${s.name || ""} ${s.email || ""} ${s.matricule || ""}`.toLowerCase().includes(q)).slice(0, 6);
  }, [search, students]);

  const pickStudent = (s: StudentRow) => {
    setForm((f) => ({ ...f, student: s, party: s.name || s.email || "", category: isMonthlyCategory(f.category) ? f.category : defaultCategoryFor(s) }));
    setSearch("");
  };

  const labels: Record<EntryType, string> = { income: "Enregistrer une entrée d'argent", expense: "Enregistrer une dépense", withdrawal: "Enregistrer un retrait", transfer: "Transférer entre deux comptes" };
  const partyLabel = form.type === "income" ? "Reçu de" : form.type === "expense" ? "Payé à (facultatif)" : form.type === "withdrawal" ? "Retiré par (facultatif)" : "Remarque";

  const submit = async () => {
    setError("");
    if (!(Number(form.amount.replace(",", ".")) > 0)) return setError("Entrez un montant supérieur à zéro.");
    if (form.type === "income" && !form.party.trim()) return setError("Indiquez qui a payé.");
    setSaving(true);
    try {
      const payload = {
        type: form.type,
        account: form.account,
        ...(form.type === "transfer" ? { toAccount: form.toAccount } : {}),
        amount: Number(form.amount.replace(",", ".")),
        currency: form.currency,
        date: form.date,
        category: form.category,
        description: form.description,
        party: form.party,
        ...(form.student ? { studentUid: form.student.uid, langCode: form.student.langCode, matricule: form.student.matricule } : {}),
        ...(tuition ? { months: form.months, ...(form.partial ? { partial: true } : {}), ...(form.cycleStart ? { cycleStart: form.cycleStart } : {}) } : {}),
        // Only the details of the chosen account are kept by the server (none for cash).
        details: { operator: form.operator, phone: form.phone, reference: form.reference, bankName: form.bankName, accountRef: form.accountRef },
      };
      const result = editing
        ? await api("/api/admin/finance", { method: "PATCH", body: JSON.stringify({ id: editing.id, ...payload }) })
        : await api("/api/admin/finance", { method: "POST", body: JSON.stringify(payload) });
      onSaved(
        result.line,
        result.installment
          ? `${result.installment.balance > 0 ? `Acompte de ${result.installment.amountUsd} $ enregistré : il reste ${result.installment.balance} $ à payer pour finir la mensualité. ` : "Mensualité complétée. "}Accès de l'étudiant jusqu'au ${prettyIso(result.paidUntil)}${result.reinstated ? " · son accès est rétabli" : ""}.`
          : result.paidUntil
          ? `Prochaine échéance de l'étudiant : ${prettyIso(result.paidUntil)}${result.reinstated ? " · son accès est rétabli" : ""}.${result.stillBlocked ? " Attention : cette échéance est déjà dépassée de plus que le délai de grâce, l'accès reste fermé. Choisissez une date de début plus récente." : ""}`
          : result.enrollmentMarked
            ? "L'inscription de l'étudiant est marquée comme payée."
            : undefined
      );
    } catch (e: any) {
      setError(e.message || "Erreur");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[70] bg-black/70 flex items-start sm:items-center justify-center overflow-y-auto p-3 sm:p-4" onClick={onClose}>
      <div className="bg-surface border border-line rounded-2xl w-full max-w-xl shadow-2xl my-4" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-line">
          <h3 className="text-lg font-black text-ink">{editing ? "Modifier l'opération" : labels[form.type]}</h3>
          <button onClick={onClose} aria-label="Fermer" className="w-10 h-10 rounded-lg text-ink-soft hover:text-ink hover:bg-surface-alt inline-flex items-center justify-center">
            <X size={18} />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {form.type === "income" && !editing && (
            <div className="rounded-xl border border-line bg-surface-alt/50 p-3 space-y-2">
              <p className="text-sm font-semibold text-ink">Étudiant inscrit ? Retrouvez-le pour lier le paiement à son dossier</p>
              {form.student ? (
                <div className="flex items-center justify-between gap-3 rounded-lg bg-surface border border-line px-3 py-2">
                  <p className="text-sm text-ink min-w-0">
                    <b>{form.student.name || form.student.email}</b>
                    <span className="text-ink-faint"> · {languageLabel(form.student.langCode)}{form.student.matricule ? ` · ${form.student.matricule}` : ""}</span>
                  </p>
                  <button type="button" onClick={() => set("student", null)} className="text-ink-faint hover:text-red-500 shrink-0" aria-label="Retirer l'étudiant"><X size={16} /></button>
                </div>
              ) : (
                <div className="relative">
                  <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" />
                  <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Nom, e-mail ou Student ID…" className={`${inputCls} pl-9`} />
                  {matches.length > 0 && (
                    <div className="mt-2 rounded-xl border border-line overflow-hidden bg-surface">
                      {matches.map((s, i) => (
                        <button key={`${s.uid}-${s.langCode}-${i}`} type="button" onClick={() => pickStudent(s)} className="w-full text-left px-3 py-2.5 border-b border-line/60 last:border-0 hover:bg-surface-alt text-sm">
                          <b className="text-ink">{s.name || s.email}</b>
                          <span className="text-ink-faint"> · {languageLabel(s.langCode)}{s.matricule ? ` · ${s.matricule}` : ""}</span>
                        </button>
                      ))}
                    </div>
                  )}
                  <p className="text-xs text-ink-faint mt-1.5">Pas encore inscrit sur le site ? Saisissez simplement son nom plus bas.</p>
                </div>
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <Field label="Montant">
              <input
                inputMode="decimal"
                value={form.amount}
                onChange={(e) => {
                  setAmountTouched(true);
                  set("amount", e.target.value);
                }}
                placeholder="0"
                className={inputCls}
                autoFocus
              />
            </Field>
            <Field label="Devise">
              <Segmented value={form.currency} options={CURRENCIES.map((c) => ({ id: c, label: c === "USD" ? "Dollars ($)" : "Francs (FC)" }))} onChange={(v) => set("currency", v)} />
            </Field>
          </div>

          {tuition && form.student && (
            <Field
              label="Type de paiement"
              hint={(() => {
                const paid = Number((form.student as any).cyclePaid) || 0;
                const owed = paid > 0 ? Math.max(0, Math.round((monthlyFee - paid) * 100) / 100) : 0;
                const typed = Number(form.amount.replace(",", ".")) || 0;
                const days = form.partial && typed > 0 && typed < monthlyFee ? Math.round((typed / monthlyFee) * 30) : 0;
                return `${owed > 0 ? `Cet étudiant a déjà payé ${paid} $ sur ${monthlyFee} $ : il reste ${owed} $ à payer pour finir sa mensualité. ` : ""}${form.partial ? `Le paiement partiel (acompte) donne un accès proportionnel${days ? ` : environ ${days} jours pour ${typed} $` : ""}, et le reste à payer est suivi automatiquement. Minimum : 10 % de la mensualité.` : "Une ou plusieurs mensualités entières."}`;
              })()}
            >
              <Segmented value={form.partial ? "partial" : "full"} options={[{ id: "full", label: "Mensualité complète" }, { id: "partial", label: "Paiement partiel (acompte)" }]} onChange={(v) => { set("partial", v === "partial"); if (v === "partial") { setAmountTouched(true); set("amount", ""); } else setAmountTouched(false); }} />
              {Number((form.student as any).cyclePaid) > 0 && <button type="button" onClick={() => { setAmountTouched(true); setForm((f) => ({ ...f, partial: true, currency: "USD", amount: String(Math.max(0, Math.round((monthlyFee - Number((f.student as any).cyclePaid)) * 100) / 100)) })); }} className="mt-2 text-sm font-bold text-red-500 hover:text-red-400">Payer le reste ({Math.max(0, Math.round((monthlyFee - Number((form.student as any).cyclePaid)) * 100) / 100)} $)</button>}
            </Field>
          )}

          {tuition && form.student && !form.partial && (
            <Field
              label="Nombre de mois payés"
              hint={`${PLAN_LABEL[planOf(form.student.studyDays)]} : ${monthlyFee} $ par mois. Nouvelle échéance : ${prettyIso(form.cycleStart ? addMonths(form.cycleStart, form.months) : newPaidUntil(form.student.paidUntil, form.months, todayIso(), fees.graceDays))}${form.student.paidUntil ? ` (actuelle : ${prettyIso(form.student.paidUntil)})` : ""}.`}
            >
              <Segmented value={String(form.months)} options={MONTH_CHOICES.map((m) => ({ id: String(m), label: `${m} mois` }))} onChange={(v) => set("months", Number(v))} />
            </Field>
          )}

          {tuition && form.student && (
            <Field
              label={form.student.paidUntil ? "Compter les mois à partir du… (facultatif)" : "Date de début des cours (facultatif)"}
              hint="Laissez vide : l'échéance se calcule depuis le jour du paiement. Si l'étudiant a commencé plus tôt et paie plus tard, mettez ici le jour où il a commencé : la prochaine échéance (et les rappels) suivront cette date, pas le jour du paiement."
            >
              <input type="date" value={form.cycleStart} onChange={(e) => set("cycleStart", e.target.value)} className={inputCls} />
            </Field>
          )}

          {form.type === "transfer" ? (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Field label="Depuis le compte">
                <Segmented value={form.account} options={MANUAL_ACCOUNTS.map((a) => ({ id: a.id, label: a.label.split(" (")[0], icon: ACCOUNT_ICON[a.id] }))} onChange={(v) => set("account", v)} />
              </Field>
              <Field label="Vers le compte">
                <Segmented value={form.toAccount} options={MANUAL_ACCOUNTS.map((a) => ({ id: a.id, label: a.label.split(" (")[0], icon: ACCOUNT_ICON[a.id] }))} onChange={(v) => set("toAccount", v)} />
              </Field>
            </div>
          ) : (
            <Field label={form.type === "income" ? "Reçu dans quel compte ?" : "Sorti de quel compte ?"}>
              <Segmented value={form.account} options={MANUAL_ACCOUNTS.map((a) => ({ id: a.id, label: a.label, icon: ACCOUNT_ICON[a.id] }))} onChange={(v) => set("account", v)} />
            </Field>
          )}

          {form.type !== "transfer" && form.account === "mobile" && (
            <div className="rounded-xl border border-line bg-surface-alt/50 p-3 space-y-3">
              <p className="text-sm font-semibold text-ink">Détails du mobile money <span className="font-normal text-ink-faint">· à noter pour retrouver le paiement</span></p>
              <Field label="Opérateur">
                <Segmented value={form.operator} options={MOBILE_OPERATORS.map((o) => ({ id: o, label: o }))} onChange={(v) => set("operator", v)} />
              </Field>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label={form.type === "income" ? "Numéro du payeur" : "Numéro du bénéficiaire"}>
                  <input inputMode="tel" value={form.phone} onChange={(e) => set("phone", e.target.value)} placeholder="+243 99 000 00 00" className={inputCls} />
                </Field>
                <Field label="Référence de la transaction" hint="Le code (ID) reçu par SMS après le paiement">
                  <input value={form.reference} onChange={(e) => set("reference", e.target.value)} placeholder="Ex. PP261130.1234.A56789" className={inputCls} />
                </Field>
              </div>
            </div>
          )}

          {form.type !== "transfer" && form.account === "bank" && (
            <div className="rounded-xl border border-line bg-surface-alt/50 p-3 space-y-3">
              <p className="text-sm font-semibold text-ink">Détails de la banque <span className="font-normal text-ink-faint">· à noter pour retrouver le paiement</span></p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <Field label="Banque">
                  <input list="bm-banks" value={form.bankName} onChange={(e) => set("bankName", e.target.value)} placeholder="Ex. Rawbank" className={inputCls} />
                  <datalist id="bm-banks">{BANK_SUGGESTIONS.map((b) => <option key={b} value={b} />)}</datalist>
                </Field>
                <Field label="Référence ou n° de bordereau" hint="Le numéro du virement ou du dépôt">
                  <input value={form.reference} onChange={(e) => set("reference", e.target.value)} placeholder="Ex. VIR-2026-004512" className={inputCls} />
                </Field>
              </div>
              <Field label={form.type === "income" ? "Compte du payeur (facultatif)" : "Compte du bénéficiaire (facultatif)"}>
                <input value={form.accountRef} onChange={(e) => set("accountRef", e.target.value)} placeholder="Numéro de compte ou nom du titulaire" className={inputCls} />
              </Field>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {form.type !== "transfer" && (
              <Field label="Catégorie">
                <select value={form.category} onChange={(e) => set("category", e.target.value)} className={inputCls}>
                  {categoriesFor(form.type).map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </Field>
            )}
            <Field label="Date">
              <input type="date" value={form.date} onChange={(e) => set("date", e.target.value)} className={inputCls} />
            </Field>
          </div>

          {form.type !== "transfer" && (
            <Field label={partyLabel}>
              <input value={form.party} onChange={(e) => set("party", e.target.value)} placeholder={form.type === "income" ? "Nom de la personne qui paie" : "Nom"} className={inputCls} />
            </Field>
          )}
          <Field label="Description (facultatif)">
            <input value={form.description} onChange={(e) => set("description", e.target.value)} placeholder="Ex. inscription anglais niveau 1, location de sono…" className={inputCls} />
          </Field>

          {error && <p className="text-sm font-semibold text-red-500">{error}</p>}
        </div>

        <div className="flex justify-end gap-3 px-5 py-4 border-t border-line">
          <button onClick={onClose} className={btnGhost}>Annuler</button>
          <button onClick={submit} disabled={saving} className={btnPrimary}>{saving ? "Enregistrement…" : editing ? "Enregistrer les changements" : "Enregistrer"}</button>
        </div>
      </div>
    </div>
  );
}

const STATE_BADGE: Record<string, string> = {
  ok: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
  soon: "bg-amber-500/15 text-amber-600 dark:text-amber-400",
  late: "bg-red-500/15 text-red-600 dark:text-red-400",
  blocked: "bg-red-600 text-white",
  untracked: "bg-surface-alt text-ink-soft border border-line",
};
const STATE_TITLE: Record<string, string> = { ok: "À jour", soon: "À payer bientôt", late: "En retard", blocked: "Suspendu", untracked: "Sans suivi" };
const STATE_ORDER: Record<string, number> = { blocked: 0, late: 1, soon: 2, ok: 3, untracked: 4 };

type MonthlyFilter = "due" | "ok" | "untracked";

/** Monthly tuition: who owes a month, reminders, due dates, and the fees/delays set by the administration. */
function MonthlyPanel({
  students,
  fees,
  setFees,
  languageLabel,
  onPayment,
  onChanged,
  setNotice,
}: {
  students: StudentRow[];
  fees: Fees;
  setFees: (f: Fees) => void;
  languageLabel: (code?: string) => string;
  onPayment: (s: StudentRow) => void;
  onChanged: () => void;
  setNotice: (n: { text: string }) => void;
}) {
  const [open, setOpen] = useState(true);
  const [filter, setFilter] = useState<MonthlyFilter>("due");
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [draft, setDraft] = useState({ standard: String(fees.standard), intensive: String(fees.intensive), graceDays: String(fees.graceDays), remindDays: String(fees.remindDays) });
  const [busy, setBusy] = useState("");
  useEffect(() => setDraft({ standard: String(fees.standard), intensive: String(fees.intensive), graceDays: String(fees.graceDays), remindDays: String(fees.remindDays) }), [fees]);

  const rows = useMemo(() => {
    const t = todayIso();
    return students
      .filter((s) => s.kind === "enrollment" && (s.status === "Approved" || (s.status === "Suspended" && s.suspendedFor === "payment")))
      .map((s) => ({ s, b: billingOf(s, fees, t) as Billing }));
  }, [students, fees]);
  const n = (states: string[]) => rows.filter((r) => states.includes(r.b.state)).length;
  const dueCount = n(["soon", "late", "blocked"]);

  const shown = useMemo(() => {
    const pick = filter === "due" ? ["soon", "late", "blocked"] : filter === "ok" ? ["ok"] : ["untracked"];
    return rows
      .filter((r) => pick.includes(r.b.state))
      .sort((a, b) => STATE_ORDER[a.b.state] - STATE_ORDER[b.b.state] || (a.b.paidUntil || "").localeCompare(b.b.paidUntil || ""))
      .slice(0, 60);
  }, [rows, filter]);

  const enrollmentId = (s: StudentRow) => s.id || `${s.uid}_${s.langCode}`;
  const act = async (key: string, body: Record<string, unknown>, done: (result: any) => string) => {
    setBusy(key);
    try {
      const result = await api("/api/admin/billing", { method: "POST", body: JSON.stringify(body) });
      setNotice({ text: done(result) });
      onChanged();
    } catch (e: any) {
      alert(`Erreur : ${e.message || e}`);
    } finally {
      setBusy("");
    }
  };

  const remind = (s: StudentRow) =>
    act(`remind-${enrollmentId(s)}`, { action: "remind", enrollmentId: enrollmentId(s) }, (r) => `Rappel envoyé à ${s.name || s.email}${r.emailSent ? " (notification et e-mail)" : " (notification seulement : pas d'e-mail envoyé)"}.`);
  const setDue = (s: StudentRow, current?: string) => {
    const value = window.prompt(
      `Date d'échéance de ${s.name || s.email} (AAAA-MM-JJ).\nC'est le dernier jour couvert : après cette date (et le délai de grâce), l'accès est suspendu.\nLaissez vide pour ne plus suivre cet étudiant.`,
      current || addMonths(todayIso(), 1)
    );
    if (value === null) return;
    act(`due-${enrollmentId(s)}`, { action: "setPaidUntil", enrollmentId: enrollmentId(s), paidUntil: value.trim() }, (r) => (value.trim() ? `Échéance fixée au ${prettyIso(value.trim())}${r.reinstated ? " · accès rétabli" : ""}.` : "Suivi mensuel retiré pour cet étudiant."));
  };
  const sweep = () => act("sweep", { action: "sweep" }, (r) => `Vérification terminée : ${r.reminded} rappel(s) envoyé(s), ${r.suspended} accès suspendu(s), ${r.checked} étudiant(s) à surveiller.`);

  const saveFees = async () => {
    setBusy("fees");
    try {
      const result = await api("/api/admin/billing", { method: "PATCH", body: JSON.stringify(draft) });
      setFees(result.fees);
      setSettingsOpen(false);
      setNotice({ text: "Tarifs et délais enregistrés." });
    } catch (e: any) {
      alert(`Erreur : ${e.message || e}`);
    } finally {
      setBusy("");
    }
  };

  const filters: { id: MonthlyFilter; label: string; count: number }[] = [
    { id: "due", label: "À relancer", count: dueCount },
    { id: "ok", label: "À jour", count: n(["ok"]) },
    { id: "untracked", label: "Sans suivi", count: n(["untracked"]) },
  ];

  return (
    <section className="rounded-2xl border border-line bg-surface overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <button onClick={() => setOpen((v) => !v)} className="flex items-center gap-3 text-left min-h-[44px]" aria-expanded={open}>
          <span className="w-10 h-10 rounded-xl bg-red-500/15 text-red-500 flex items-center justify-center shrink-0"><CalendarClock size={18} /></span>
          <span>
            <span className="block text-base font-black text-ink">Mensualités des étudiants</span>
            <span className="block text-xs text-ink-faint">
              {n(["late", "blocked"])} en retard · {n(["soon"])} à payer bientôt · {n(["ok"])} à jour · {n(["untracked"])} sans suivi
            </span>
          </span>
          <ChevronDown size={18} className={`text-ink-faint transition-transform ${open ? "rotate-180" : ""}`} />
        </button>
        <div className="flex flex-wrap gap-2">
          <button onClick={() => setSettingsOpen((v) => !v)} className={btnGhost}><Settings2 size={15} /> Tarifs et délais</button>
          <button onClick={sweep} disabled={busy === "sweep"} className={btnGhost} title="Envoie les rappels dus et suspend les accès impayés (se fait déjà automatiquement chaque jour)">
            <RefreshCw size={15} className={busy === "sweep" ? "animate-spin" : ""} /> Vérifier maintenant
          </button>
        </div>
      </div>

      {settingsOpen && (
        <div className="border-t border-line bg-surface-alt/40 p-4 space-y-3">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Field label="Formation standard ($ / mois)" hint="3 jours par semaine">
              <input inputMode="decimal" value={draft.standard} onChange={(e) => setDraft({ ...draft, standard: e.target.value })} className={inputCls} />
            </Field>
            <Field label="Formation intensive ($ / mois)" hint="5 jours par semaine">
              <input inputMode="decimal" value={draft.intensive} onChange={(e) => setDraft({ ...draft, intensive: e.target.value })} className={inputCls} />
            </Field>
            <Field label="Délai avant suspension (jours)" hint="Après l'échéance, l'étudiant a encore ces jours pour payer">
              <input inputMode="numeric" value={draft.graceDays} onChange={(e) => setDraft({ ...draft, graceDays: e.target.value })} className={inputCls} />
            </Field>
            <Field label="Premier rappel (jours avant)" hint="Rappel envoyé avant l'échéance">
              <input inputMode="numeric" value={draft.remindDays} onChange={(e) => setDraft({ ...draft, remindDays: e.target.value })} className={inputCls} />
            </Field>
          </div>
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-ink-faint">Le nouveau tarif s&apos;applique aux prochains paiements ; ceux déjà faits ne changent pas.</p>
            <button onClick={saveFees} disabled={busy === "fees"} className={btnPrimary}>{busy === "fees" ? "Enregistrement…" : "Enregistrer"}</button>
          </div>
        </div>
      )}

      {open && (
        <>
          <div className="flex flex-wrap gap-2 px-4 pb-3">
            {filters.map((f) => (
              <button
                key={f.id}
                onClick={() => setFilter(f.id)}
                className={`inline-flex items-center gap-2 px-3.5 rounded-xl border text-sm font-semibold min-h-[44px] transition ${filter === f.id ? "bg-red-600 border-red-600 text-white" : "bg-surface-alt border-line text-ink-soft hover:text-ink"}`}
              >
                {f.label} <span className={`text-xs font-black px-1.5 rounded-full ${filter === f.id ? "bg-white/20" : "bg-surface"}`}>{f.count}</span>
              </button>
            ))}
          </div>

          {shown.length === 0 ? (
            <p className="px-4 pb-5 text-sm text-ink-soft">
              {filter === "due"
                ? "Personne n'a de mensualité à relancer. 🎉"
                : filter === "ok"
                  ? "Aucun étudiant suivi n'est à jour pour le moment."
                  : "Tous les étudiants approuvés ont déjà une échéance mensuelle."}
            </p>
          ) : (
            <ul className="divide-y divide-line/60 border-t border-line">
              {filter === "untracked" && (
                <li className="px-4 py-3 text-xs text-ink-faint bg-surface-alt/30">
                  Ces étudiants (inscrits avant les mensualités, ou formations gratuites) ne sont pas suivis : fixez leur échéance, ou enregistrez leur prochain paiement, pour les suivre.
                </li>
              )}
              {shown.map(({ s, b }) => (
                <li key={enrollmentId(s)} className="px-4 py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                  <div className="min-w-0 flex-1 basis-60">
                    <p className="text-sm font-bold text-ink truncate">
                      {s.name || s.email}
                      <span className="font-medium text-ink-soft"> · {languageLabel(s.langCode)}</span>
                    </p>
                    <p className="text-xs text-ink-faint truncate">
                      {PLAN_LABEL[b.plan]} · {b.fee} $ par mois{s.matricule ? ` · ${s.matricule}` : ""}
                    </p>
                    <p className="flex flex-wrap items-center gap-1.5 mt-1">
                      <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full ${STATE_BADGE[b.state]}`}>{STATE_TITLE[b.state]}</span>
                      {b.state !== "untracked" && <span className="text-xs text-ink-soft">{billingText(b)}</span>}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 ml-auto">
                    {b.state !== "untracked" && b.state !== "ok" && (
                      <button onClick={() => remind(s)} disabled={busy === `remind-${enrollmentId(s)}`} className={btnGhost} title="Envoyer un rappel maintenant (notification et e-mail)">
                        <BellRing size={15} /> Rappeler
                      </button>
                    )}
                    <button onClick={() => onPayment(s)} className={btnGhost} title="Enregistrer un paiement reçu au bureau"><Plus size={15} /> Paiement</button>
                    <button onClick={() => setDue(s, b.paidUntil)} className={btnGhost} title="Fixer ou corriger la date d'échéance"><CalendarClock size={15} /> <span className="hidden sm:inline">Échéance</span></button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {rows.length > 0 && filter === "due" && dueCount > shown.length && <p className="px-4 py-2.5 text-xs text-ink-faint border-t border-line">{dueCount - shown.length} autre(s) non affichés.</p>}
        </>
      )}
    </section>
  );
}

export default function FinanceTab({
  students,
  languageLabel,
  onStudentsChanged,
  role,
}: {
  students: StudentRow[];
  languageLabel: (code?: string) => string;
  /** Called after something changed a student's due date, so the list of students is reloaded. */
  onStudentsChanged?: () => void;
  /** Who is looking: the DG decides on expenses, directors amend, agents only record. */
  role?: "dg" | "general" | "director" | "agent" | "auditor";
}) {
  // The administration and the Directeur Général decide on expenses, set the threshold and amend any entry.
  const isDG = role === "dg" || role === "general";
  const canEdit = isDG || role === "director" || role === undefined;
  const canRecord = role !== "auditor";
  const [threshold, setThreshold] = useState<{ thresholdUsd: number; cdfPerUsd: number } | null>(null);
  const [thresholdDraft, setThresholdDraft] = useState("");
  useEffect(() => {
    api("/api/admin/approval-settings")
      .then((r) => {
        setThreshold(r.settings);
        setThresholdDraft(String(r.settings.thresholdUsd));
      })
      .catch(() => {});
  }, []);
  const [fees, setFees] = useState<Fees>(DEFAULT_FEES);
  useEffect(() => {
    api("/api/admin/billing")
      .then((r) => r.fees && setFees(r.fees))
      .catch((e) => console.error("Tarifs mensuels non chargés (valeurs par défaut utilisées):", e));
  }, []);
  const [lines, setLines] = useState<JournalLine[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [period, setPeriod] = useState<Period>("month");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [currency, setCurrency] = useState<Currency>("USD");
  const [typeFilter, setTypeFilter] = useState<"all" | EntryType>("all");
  const [accountFilter, setAccountFilter] = useState<"all" | Account>("all");
  const [q, setQ] = useState("");
  const [modal, setModal] = useState<{ type: EntryType; line?: JournalLine; student?: StudentRow } | null>(null);
  const [notice, setNotice] = useState<{ text: string; receipt?: JournalLine } | null>(null);
  const [shown, setShown] = useState(40);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const result = await api("/api/admin/finance");
      setLines(result.lines || []);
    } catch (e: any) {
      setError(e.message || "Impossible de charger les finances.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const [rangeFrom, rangeTo] = periodRange(period, from, to);
  const inPeriod = useMemo(() => lines.filter((l) => l.date >= rangeFrom && l.date <= rangeTo), [lines, rangeFrom, rangeTo]);
  const totals = useMemo(() => periodTotals(inPeriod, currency), [inPeriod, currency]);
  const bal = useMemo(() => balances(lines, currency), [lines, currency]);
  const totalBalance = ACCOUNTS.reduce((sum, a) => sum + bal[a.id], 0);
  const tests = useMemo(() => lines.filter((l) => l.source === "online" && l.test), [lines]);
  const otherCurrency = lines.some((l) => l.currency !== currency && counts(l));

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return inPeriod.filter((l) => {
      if (typeFilter !== "all" && l.type !== typeFilter) return false;
      if (accountFilter !== "all" && l.account !== accountFilter && l.toAccount !== accountFilter) return false;
      if (needle && !`${l.party} ${l.description} ${l.category} ${l.receiptNo || ""} ${l.matricule || ""} ${detailRows(l).map(([, v]) => v).join(" ")}`.toLowerCase().includes(needle)) return false;
      return true;
    });
  }, [inPeriod, typeFilter, accountFilter, q]);

  useEffect(() => setShown(40), [period, from, to, typeFilter, accountFilter, q, currency]);

  const saved = (line: JournalLine, note?: string) => {
    setModal(null);
    setNotice({ text: note ? `Opération enregistrée. ${note}` : "Opération enregistrée.", receipt: line.type === "income" && line.receiptNo ? line : undefined });
    load();
    onStudentsChanged?.();
  };

  const run = async (url: string, init: RequestInit, okText: string) => {
    try {
      await api(url, init);
      setNotice({ text: okText });
      await load();
    } catch (e: any) {
      alert(`Erreur : ${e.message || e}`);
    }
  };

  const voidLine = (l: JournalLine) => {
    const reason = window.prompt("Pourquoi annuler cette opération ? (elle restera visible mais ne comptera plus)", "");
    if (reason === null) return;
    run("/api/admin/finance", { method: "PATCH", body: JSON.stringify({ id: l.id, action: "void", reason }) }, "Opération annulée.");
  };
  const decide = (l: JournalLine, action: "approve" | "refuse") => {
    if (action === "approve") {
      if (!window.confirm(`Approuver cette dépense de ${money(l.amount, l.currency)} (${l.category}) saisie par ${l.createdByName || "—"} ?`)) return;
      run("/api/admin/finance", { method: "PATCH", body: JSON.stringify({ id: l.id, action }) }, "Dépense approuvée.");
      return;
    }
    const reason = window.prompt("Motif du refus (obligatoire, il sera visible dans la traçabilité) :", "");
    if (!reason || !reason.trim()) return;
    run("/api/admin/finance", { method: "PATCH", body: JSON.stringify({ id: l.id, action, reason }) }, "Dépense refusée.");
  };
  const saveThreshold = async () => {
    try {
      const r = await api("/api/admin/approval-settings", { method: "PATCH", body: JSON.stringify({ thresholdUsd: Number(thresholdDraft) }) });
      setThreshold(r.settings);
      setNotice({ text: `Seuil d'approbation réglé à ${r.settings.thresholdUsd} $.` });
    } catch (e: any) {
      alert(`Erreur : ${e.message || e}`);
    }
  };
  const waiting = lines.filter((l) => l.approval === "pending");
  const restoreLine = (l: JournalLine) => run("/api/admin/finance", { method: "PATCH", body: JSON.stringify({ id: l.id, action: "restore" }) }, "Opération rétablie.");
  const deleteLine = (l: JournalLine) => {
    const what = l.source === "online" ? "ce paiement en ligne" : "cette opération";
    if (!window.confirm(`Supprimer définitivement ${what} (${money(l.amount, l.currency)}${l.party ? `, ${l.party}` : ""}) ?\n\nCette action est irréversible. Pour garder une trace, utilisez plutôt « Annuler ».`)) return;
    const url = l.source === "online" ? `/api/admin/finance?payment=${encodeURIComponent(l.id)}&reset=1` : `/api/admin/finance?id=${encodeURIComponent(l.id)}`;
    run(url, { method: "DELETE" }, "Opération supprimée.");
  };
  const deleteTests = () => {
    if (!window.confirm(`Supprimer les ${tests.length} paiement(s) en ligne de test ?\n\nCe sont des paiements simulés (aucun argent reçu). Les inscriptions concernées ne seront plus marquées « payées ». Cette action est irréversible.`)) return;
    run("/api/admin/finance?tests=1&reset=1", { method: "DELETE" }, "Paiements de test supprimés.");
  };

  const exportCsv = () => {
    const blob = new Blob([toCsv(visible)], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `finances-bm-${today()}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const periodOptions: { id: Period; label: string }[] = [
    { id: "month", label: "Ce mois" },
    { id: "30d", label: "30 jours" },
    { id: "year", label: "Cette année" },
    { id: "all", label: "Tout" },
    { id: "custom", label: "Dates…" },
  ];

  return (
    <div className="space-y-6">
      {/* Actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {canRecord && <button onClick={() => setModal({ type: "income" })} className={btnPrimary}><Plus size={16} /> Paiement reçu</button>}
          {canRecord && <button onClick={() => setModal({ type: "expense" })} className={btnGhost}><TrendingDown size={15} /> Dépense</button>}
          {canRecord && <button onClick={() => setModal({ type: "withdrawal" })} className={btnGhost}><HandCoins size={15} /> Retrait</button>}
          {canRecord && <button onClick={() => setModal({ type: "transfer" })} className={btnGhost}><ArrowRightLeft size={15} /> Transfert</button>}
          {role === "auditor" && <span className="text-sm text-ink-soft self-center">Lecture seule : le cabinet d&apos;audit ne peut rien enregistrer ni modifier.</span>}
        </div>
        <div className="flex gap-2">
          <Segmented value={currency} options={CURRENCIES.map((c) => ({ id: c, label: c === "USD" ? "$ USD" : "FC CDF" }))} onChange={setCurrency} />
          <button onClick={exportCsv} className={btnGhost} title="Télécharger le journal affiché (Excel)"><Download size={15} /> <span className="hidden sm:inline">Exporter</span></button>
        </div>
      </div>

      {waiting.length > 0 && (
        <div role="status" className="rounded-xl border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-sm text-ink">
          <b>{waiting.length} dépense{waiting.length > 1 ? "s" : ""} en attente d&apos;approbation du DG</b>
          {threshold ? ` (à partir de ${threshold.thresholdUsd} $)` : ""} : {isDG ? "approuvez ou refusez-les dans la liste ci-dessous." : "elles ne comptent dans les soldes qu'une fois approuvées."}
        </div>
      )}

      {isDG && threshold && (
        <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-surface px-4 py-3">
          <span className="text-sm font-semibold text-ink">Approbation des dépenses : à partir de</span>
          <input value={thresholdDraft} onChange={(e) => setThresholdDraft(e.target.value)} inputMode="decimal" aria-label="Seuil en dollars" className="w-24 bg-surface-alt border border-line rounded-lg px-3 py-2 text-base text-ink min-h-[40px]" />
          <span className="text-sm text-ink-soft">$ (les francs sont convertis à {threshold.cdfPerUsd} FC/$)</span>
          <button onClick={saveThreshold} disabled={Number(thresholdDraft) === threshold.thresholdUsd || thresholdDraft.trim() === "" || isNaN(Number(thresholdDraft))} className="px-3 min-h-[40px] rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-bold">Enregistrer</button>
        </div>
      )}

      {notice && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-600/30 bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-emerald-800 dark:text-emerald-300">
          <span>{notice.text}</span>
          <span className="flex items-center gap-2">
            {notice.receipt && <button onClick={() => openReceipt(notice.receipt!)} className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 text-white px-3 min-h-[40px]"><Receipt size={15} /> Imprimer le reçu {notice.receipt.receiptNo}</button>}
            <button onClick={() => setNotice(null)} aria-label="Fermer" className="w-10 h-10 inline-flex items-center justify-center"><X size={16} /></button>
          </span>
        </div>
      )}

      {tests.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-600/30 bg-amber-500/10 px-4 py-3">
          <p className="text-sm text-amber-800 dark:text-amber-300 flex items-start gap-2">
            <FlaskConical size={16} className="mt-0.5 shrink-0" />
            <span><b>{tests.length} paiement(s) en ligne de test</b> (simulés, aucun argent reçu) sont exclus des totaux et des soldes.</span>
          </p>
          <button onClick={deleteTests} className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-sm font-bold px-3.5 min-h-[44px]"><Trash2 size={15} /> Supprimer les tests</button>
        </div>
      )}

      {/* Balances */}
      <section>
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
          <div className="col-span-2 lg:col-span-1 rounded-2xl border border-red-700/30 bg-gradient-to-br from-red-950/40 to-surface p-4">
            <p className="text-xs font-bold uppercase tracking-wide text-ink-soft flex items-center gap-1.5"><Wallet size={13} /> Solde total</p>
            <p className={`text-2xl font-black mt-1 ${totalBalance < 0 ? "text-red-500" : "text-ink"}`}>{money(totalBalance, currency)}</p>
            <p className="text-xs text-ink-faint mt-1">Tous comptes, depuis le début</p>
          </div>
          {ACCOUNTS.map((a) => {
            const Icon = ACCOUNT_ICON[a.id];
            return (
              <div key={a.id} className="rounded-2xl border border-line bg-surface p-4">
                <p className="text-xs font-bold uppercase tracking-wide text-ink-soft flex items-center gap-1.5"><Icon size={13} /> {a.label.split(" (")[0]}</p>
                <p className={`text-xl font-black mt-1 ${bal[a.id] < 0 ? "text-red-500" : "text-ink"}`}>{money(bal[a.id], currency)}</p>
                <p className="text-xs text-ink-faint mt-1 truncate">{a.hint}</p>
              </div>
            );
          })}
        </div>
        {otherCurrency && <p className="text-xs text-ink-faint mt-2">Les montants dans l&apos;autre devise sont comptés à part : changez de devise ci-dessus pour les voir.</p>}
      </section>

      {/* Period */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap p-0.5 rounded-xl bg-surface-alt border border-line">
            {periodOptions.map((o) => (
              <button key={o.id} onClick={() => setPeriod(o.id)} className={`text-sm font-bold px-3.5 min-h-[40px] rounded-lg transition ${period === o.id ? "bg-surface text-ink shadow-sm" : "text-ink-soft hover:text-ink"}`}>{o.label}</button>
            ))}
          </div>
          {period === "custom" && (
            <div className="flex items-center gap-2">
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={`${inputBase}`} aria-label="Du" />
              <span className="text-ink-faint text-sm">au</span>
              <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={`${inputBase}`} aria-label="Au" />
            </div>
          )}
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="rounded-2xl border border-line bg-surface p-4">
            <p className="text-xs font-bold uppercase tracking-wide text-ink-soft flex items-center gap-1.5"><TrendingUp size={13} className="text-emerald-500" /> Entrées</p>
            <p className="text-xl font-black text-emerald-500 mt-1">{money(totals.income, currency)}</p>
          </div>
          <div className="rounded-2xl border border-line bg-surface p-4">
            <p className="text-xs font-bold uppercase tracking-wide text-ink-soft flex items-center gap-1.5"><TrendingDown size={13} className="text-red-500" /> Dépenses</p>
            <p className="text-xl font-black text-red-500 mt-1">{money(totals.expense, currency)}</p>
          </div>
          <div className="rounded-2xl border border-line bg-surface p-4">
            <p className="text-xs font-bold uppercase tracking-wide text-ink-soft flex items-center gap-1.5"><HandCoins size={13} className="text-amber-500" /> Retraits</p>
            <p className="text-xl font-black text-amber-500 mt-1">{money(totals.withdrawal, currency)}</p>
          </div>
          <div className="rounded-2xl border border-line bg-surface p-4">
            <p className="text-xs font-bold uppercase tracking-wide text-ink-soft">Résultat de la période</p>
            <p className={`text-xl font-black mt-1 ${totals.net < 0 ? "text-red-500" : "text-ink"}`}>{money(totals.net, currency)}</p>
          </div>
        </div>
      </section>

      {/* Monthly tuition */}
      <MonthlyPanel
        students={students}
        fees={fees}
        setFees={setFees}
        languageLabel={languageLabel}
        onPayment={(s) => setModal({ type: "income", student: s })}
        onChanged={() => onStudentsChanged?.()}
        setNotice={setNotice}
      />

      {/* Journal */}
      <section className="rounded-2xl border border-line bg-surface overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 p-3 border-b border-line bg-surface-alt/40">
          <div className="relative flex-1 min-w-[200px]">
            <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-ink-faint" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher (nom, description, n° de reçu)…" className={`${inputCls} pl-9`} />
          </div>
          <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as any)} className={`${inputBase}`} aria-label="Type">
            <option value="all">Tous les types</option>
            {TYPES.map((t) => <option key={t.id} value={t.id}>{t.plural}</option>)}
          </select>
          <select value={accountFilter} onChange={(e) => setAccountFilter(e.target.value as any)} className={`${inputBase}`} aria-label="Compte">
            <option value="all">Tous les comptes</option>
            {ACCOUNTS.map((a) => <option key={a.id} value={a.id}>{a.label}</option>)}
          </select>
        </div>

        {loading ? (
          <div className="divide-y divide-line/60">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="p-4 animate-pulse flex justify-between gap-4"><span className="h-4 w-1/2 rounded bg-surface-alt" /><span className="h-4 w-20 rounded bg-surface-alt" /></div>
            ))}
          </div>
        ) : error ? (
          <div className="p-6 text-sm text-red-500 font-semibold">{error} <button onClick={load} className="underline ml-2">Réessayer</button></div>
        ) : visible.length === 0 ? (
          <div className="p-10 text-center text-ink-soft">
            <Wallet size={32} className="mx-auto text-ink-faint mb-3" />
            <p className="font-semibold text-ink">Aucune opération sur cette période</p>
            <p className="text-sm mt-1">Utilisez « Paiement reçu » pour enregistrer un paiement encaissé au bureau, ou « Dépense » pour une sortie d&apos;argent.</p>
          </div>
        ) : (
          <ul className="divide-y divide-line/60">
            {visible.slice(0, shown).map((l) => {
              const Icon = ACCOUNT_ICON[l.account];
              const ignored = l.voided || l.test || l.approval === "pending" || l.approval === "refused";
              const sign = l.type === "income" ? "+" : l.type === "transfer" ? "" : "−";
              const color = ignored ? "text-ink-faint" : l.type === "income" ? "text-emerald-500" : l.type === "transfer" ? "text-ink" : "text-red-500";
              return (
                <li key={`${l.source}-${l.id}`} className={`px-4 py-3.5 flex flex-wrap items-center gap-x-4 gap-y-2 ${ignored ? "opacity-60" : ""}`}>
                  <span className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${l.type === "income" ? "bg-emerald-500/15 text-emerald-500" : l.type === "transfer" ? "bg-sky-500/15 text-sky-500" : l.type === "withdrawal" ? "bg-amber-500/15 text-amber-500" : "bg-red-500/15 text-red-500"}`}>
                    {l.type === "transfer" ? <ArrowRightLeft size={18} /> : <Icon size={18} />}
                  </span>
                  <div className="min-w-0 flex-1 basis-56">
                    <p className={`text-sm font-bold text-ink truncate ${l.voided ? "line-through" : ""}`}>
                      {l.party || l.category}
                      {l.party && <span className="font-medium text-ink-soft"> · {l.category}</span>}
                    </p>
                    <p className="text-xs text-ink-faint truncate">
                      {prettyDate(l.date)} · {l.type === "transfer" ? `${accountLabel(l.account)} → ${accountLabel(l.toAccount)}` : accountLabel(l.account)}
                      {l.description ? ` · ${l.description}` : ""}
                    </p>
                    <p className="flex flex-wrap gap-1.5 mt-1">
                      {l.receiptNo && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-surface-alt border border-line text-ink-soft">{l.receiptNo}</span>}
                      {detailsSummary(l) && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-sky-500/10 text-sky-600 dark:text-sky-400">{detailsSummary(l)}</span>}
                      {l.source === "online" && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-500">En ligne</span>}
                      {l.status === "pending" && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-500">En attente</span>}
                      {l.test && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-500">Test · non compté</span>}
                      {l.approval === "pending" && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-500">À approuver par le DG · non compté</span>}
                      {l.approval === "refused" && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-500/15 text-red-500">Refusé par le DG{l.approvalNote ? ` : ${l.approvalNote}` : ""}</span>}
                      {l.department && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-surface-alt border border-line text-ink-soft">{departmentLabel(l.department)}{l.createdByName ? ` · ${l.createdByName}` : ""}</span>}
                      {l.voided && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-surface-alt border border-line text-ink-soft">Annulé{l.voidReason ? ` : ${l.voidReason}` : ""}</span>}
                    </p>
                  </div>
                  <p className={`text-base font-black tabular-nums ${color} ${l.voided ? "line-through" : ""}`}>{sign}{money(l.amount, l.currency)}</p>
                  <div className="flex items-center gap-0.5 ml-auto">
                    {isDG && l.approval === "pending" && (
                      <>
                        <button onClick={() => decide(l, "approve")} className="px-3 min-h-[40px] rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold">Approuver</button>
                        <button onClick={() => decide(l, "refuse")} className="px-3 min-h-[40px] rounded-lg border border-red-600/50 text-red-500 hover:bg-red-500/10 text-sm font-bold ml-1">Refuser</button>
                      </>
                    )}
                    {canRecord && l.source === "manual" && l.type === "income" && l.receiptNo && !l.voided && (
                      <button onClick={() => openReceipt(l)} title="Imprimer le reçu" aria-label="Imprimer le reçu" className="w-10 h-10 rounded-lg text-ink-soft hover:text-ink hover:bg-surface-alt inline-flex items-center justify-center"><Receipt size={16} /></button>
                    )}
                    {canEdit && l.source === "manual" && !l.voided && (
                      <button onClick={() => setModal({ type: l.type, line: l })} title="Modifier" aria-label="Modifier" className="w-10 h-10 rounded-lg text-ink-soft hover:text-ink hover:bg-surface-alt inline-flex items-center justify-center"><Pencil size={16} /></button>
                    )}
                    {canEdit && l.source === "manual" && (l.voided ? (
                      <button onClick={() => restoreLine(l)} title="Rétablir" aria-label="Rétablir" className="w-10 h-10 rounded-lg text-ink-soft hover:text-ink hover:bg-surface-alt inline-flex items-center justify-center"><Undo2 size={16} /></button>
                    ) : (
                      <button onClick={() => voidLine(l)} title="Annuler (garde une trace)" aria-label="Annuler l'opération" className="w-10 h-10 rounded-lg text-ink-soft hover:text-ink hover:bg-surface-alt inline-flex items-center justify-center"><Ban size={16} /></button>
                    ))}
                    {canEdit && (l.source !== "online" || isDG) && <button onClick={() => deleteLine(l)} title="Supprimer définitivement" aria-label="Supprimer définitivement" className="w-10 h-10 rounded-lg text-ink-faint hover:text-red-500 hover:bg-red-500/10 inline-flex items-center justify-center"><Trash2 size={16} /></button>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {visible.length > shown && (
          <button onClick={() => setShown((n) => n + 40)} className="w-full py-3.5 text-sm font-bold text-red-500 hover:bg-surface-alt border-t border-line">Afficher plus ({visible.length - shown} restantes)</button>
        )}
        {!loading && !error && visible.length > 0 && (
          <p className="px-4 py-2.5 text-xs text-ink-faint border-t border-line bg-surface-alt/30">{visible.length} opération(s) · {typeLabel(typeFilter === "all" ? undefined : typeFilter) || "tous types"}</p>
        )}
      </section>

      {modal && (
        <EntryModal initial={modal} students={students} fees={fees} languageLabel={languageLabel} onClose={() => setModal(null)} onSaved={saved} />
      )}
    </div>
  );
}
