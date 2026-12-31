"use client";

import { MOBILE_OPERATORS, type PaymentDetailKey } from "@/lib/engagement";

const label = "block text-sm font-semibold text-ink-soft mb-1";
const field = "w-full min-h-[44px] px-3 rounded-xl border border-line bg-surface-alt text-ink text-sm outline-none focus:border-red-600";

/**
 * The details needed to pay a person, according to the mode of payment: bank account for a transfer,
 * mobile money number for mobile money, nothing for cash.
 */
export default function PaymentDetails({ mode, values, onChange }: { mode: string; values: Partial<Record<PaymentDetailKey, string>>; onChange: (key: PaymentDetailKey, value: string) => void }) {
  const input = (k: PaymentDetailKey, name: string, extra: { placeholder?: string; inputMode?: "tel" | "numeric" | "text" } = {}) => (
    <div><label className={label}>{name}</label><input value={values[k] ?? ""} onChange={(e) => onChange(k, e.target.value)} placeholder={extra.placeholder} inputMode={extra.inputMode} className={field} /></div>
  );
  if (mode === "Virement bancaire") {
    return (
      <div className="rounded-xl border border-line bg-surface-alt/50 p-4 space-y-3">
        <p className="text-sm font-bold text-ink">Coordonnées bancaires</p>
        <div className="grid sm:grid-cols-3 gap-3">
          {input("bankName", "Banque", { placeholder: "ex. Equity BCDC, Rawbank, TMB…" })}
          {input("bankAccount", "Numéro de compte", { inputMode: "text" })}
          {input("accountHolder", "Titulaire du compte")}
        </div>
      </div>
    );
  }
  if (mode === "Mobile money") {
    return (
      <div className="rounded-xl border border-line bg-surface-alt/50 p-4 space-y-3">
        <p className="text-sm font-bold text-ink">Coordonnées du mobile money</p>
        <div className="grid sm:grid-cols-3 gap-3">
          <div>
            <label className={label}>Opérateur</label>
            <select value={values.mobileOperator ?? ""} onChange={(e) => onChange("mobileOperator", e.target.value)} className={field}>
              <option value="">—</option>
              {MOBILE_OPERATORS.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          </div>
          {input("mobileNumber", "Numéro de téléphone", { placeholder: "+243 …", inputMode: "tel" })}
          {input("mobileHolder", "Nom du titulaire du compte")}
        </div>
      </div>
    );
  }
  return null;
}
