"use client";

import { useEffect, useState } from "react";
import { Banknote } from "lucide-react";
import { auth } from "@/lib/firebase";
import { monthLabel, payslipHtml, type PayCurrency, type Payslip } from "@/lib/payroll";

const fmt = (n: number, c: PayCurrency) => (c === "CDF" ? `${Math.round(n).toLocaleString("fr-FR")} FC` : `${n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`);

/** My payslips, newest first. Each one opens as a printable A4 page (print or save as PDF). Nobody else sees them. */
export default function MyPay() {
  const [slips, setSlips] = useState<Payslip[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    (async () => {
      try {
        const idToken = await auth.currentUser?.getIdToken();
        const r = await fetch("/api/staff/payslips", { headers: { Authorization: `Bearer ${idToken}` }, cache: "no-store" });
        const body = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(body.error || "Erreur serveur");
        setSlips(body.payslips || []);
      } catch (e: any) {
        setError(e.message);
      }
    })();
  }, []);

  const open = (s: Payslip) => {
    const w = window.open("", "_blank");
    if (!w) {
      setError("Autorisez l'ouverture de fenêtres pour voir votre fiche.");
      return;
    }
    w.document.write(payslipHtml(s, { origin: window.location.origin }));
    w.document.close();
  };

  return (
    <div className="space-y-5 max-w-3xl">
      <p className="text-sm text-ink-soft">Vos fiches de paie apparaissent ici dès que votre salaire est payé. Elles sont confidentielles : vous seul (et l&apos;administration) les voyez.</p>
      {error && <div role="alert" className="rounded-xl border border-red-600/40 bg-red-500/10 px-4 py-3 text-sm text-ink">{error}</div>}
      {!slips && !error ? (
        <div className="p-4 rounded-2xl border border-line bg-surface text-ink-soft">Chargement…</div>
      ) : slips && slips.length === 0 ? (
        <div className="p-6 rounded-2xl border border-line bg-surface text-ink-soft text-sm flex items-center gap-3"><Banknote size={22} /> Aucune fiche de paie pour le moment.</div>
      ) : (
        <ul className="space-y-2">
          {slips?.map((s) => (
            <li key={s.id} className="rounded-2xl border border-line bg-surface p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-bold text-ink first-letter:uppercase">{monthLabel(s.month)}</p>
                <p className="text-sm text-ink-soft">Payée le {s.paidAt ? `${s.paidAt.slice(8, 10)}/${s.paidAt.slice(5, 7)}/${s.paidAt.slice(0, 4)}` : "—"}{s.paymentMode ? ` · ${s.paymentMode}` : ""}</p>
              </div>
              <div className="flex items-center gap-4">
                <p className="text-lg font-black text-ink tabular-nums">{fmt(s.net, s.currency)}</p>
                <button onClick={() => open(s)} className="px-4 min-h-[44px] rounded-xl bg-red-700 hover:bg-red-600 text-white text-sm font-bold">Voir la fiche</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
