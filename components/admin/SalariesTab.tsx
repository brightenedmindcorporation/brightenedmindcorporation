"use client";

import PaymentDetails from "@/components/admin/PaymentDetails";
import { useCallback, useEffect, useMemo, useState } from "react";
import { auth } from "@/lib/firebase";
import { CONTRACT_TYPES, PAYMENT_MODES, emptyEngagement } from "@/lib/engagement";
import { DEPARTMENTS, departmentLabel } from "@/lib/roles";

interface Row {
  uid: string;
  name: string;
  jobTitle: string;
  department: string;
  matricule: string;
  active: boolean;
  nameParts: { firstName: string; lastName: string; middleName: string };
  engagement: { id: string; status: "draft" | "signed" | "ended"; contractType: string; startDate: string; endDate: string; number: string; salaryAmount: string; salaryCurrency: "USD" | "CDF"; paymentMode: string; changes: number } | null;
}

interface Form {
  lastName: string; middleName: string; firstName: string; jobTitle: string; department: string;
  contractType: string; startDate: string; salaryAmount: string; salaryCurrency: "USD" | "CDF"; paymentMode: string;
  bankName: string; bankAccount: string; accountHolder: string; mobileOperator: string; mobileNumber: string; mobileHolder: string;
}

const field = "w-full bg-surface-alt border border-line rounded-xl px-3 py-2.5 text-base text-ink placeholder:text-ink-faint focus:outline-none focus:border-red-600/60 min-h-[44px]";
const label = "block text-xs font-semibold text-ink-soft mb-1";

async function api(url: string, init: RequestInit = {}) {
  const idToken = await auth.currentUser?.getIdToken();
  const r = await fetch(url, { ...init, headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}`, ...(init.headers || {}) }, cache: "no-store" });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || "Erreur serveur");
  return body;
}
const key = (r: Row) => r.engagement?.id || r.uid || r.name;
const money = (a: string, c: string) => (a ? `${Number(a).toLocaleString("fr-FR")} ${c === "CDF" ? "FC" : "$"} par mois` : "—");

/**
 * The quick way to put EVERY person of the company on the payroll: one card per person (with or without an account), the
 * base salary and the contract typed in place, saved as an engagement form. Only people on this list are paid.
 */
export default function SalariesTab({ canManage }: { canManage: boolean }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [show, setShow] = useState<"todo" | "all">("todo");
  const [forms, setForms] = useState<Record<string, Form>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const today = new Date().toISOString().slice(0, 10);

  const load = useCallback(async () => {
    try {
      const people: Row[] = ((await api("/api/hr/personnel")).people || []).filter((p: Row) => p.active);
      setRows(people);
      setForms((prev) => {
        const next: Record<string, Form> = { ...prev };
        for (const p of people) {
          const k = key(p);
          if (next[k]) continue;
          const e = p.engagement;
          next[k] = {
            lastName: p.nameParts.lastName, middleName: p.nameParts.middleName, firstName: p.nameParts.firstName,
            jobTitle: p.jobTitle, department: p.department || "direction",
            contractType: e?.contractType || CONTRACT_TYPES[0], startDate: e?.startDate || today,
            salaryAmount: e?.salaryAmount || "", salaryCurrency: e?.salaryCurrency || "USD", paymentMode: e?.paymentMode || "",
            bankName: (e as any)?.bankName || "", bankAccount: (e as any)?.bankAccount || "", accountHolder: (e as any)?.accountHolder || "", mobileOperator: (e as any)?.mobileOperator || "", mobileNumber: (e as any)?.mobileNumber || "", mobileHolder: (e as any)?.mobileHolder || "",
          };
        }
        return next;
      });
    } catch (e: any) {
      setNotice({ ok: false, text: e.message });
    } finally {
      setLoading(false);
    }
  }, [today]);
  useEffect(() => {
    load();
  }, [load]);

  const hasSalary = (r: Row) => Boolean(r.engagement && Number(r.engagement.salaryAmount) > 0 && r.engagement.status !== "draft");
  const counts = useMemo(() => ({ total: rows.length, paid: rows.filter(hasSalary).length }), [rows]);
  const shown = rows.filter((r) => (show === "all" ? true : !hasSalary(r)));
  const set = (k: string, f: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setForms((m) => ({ ...m, [k]: { ...m[k], [f]: e.target.value } }));

  const save = async (r: Row, andSign: boolean) => {
    const k = key(r);
    const f = forms[k];
    setBusy(k);
    setNotice(null);
    try {
      const fields = { ...f, staffUid: r.uid, salaryAmount: f.salaryAmount };
      let id = r.engagement?.id;
      if (id) {
        await api(`/api/admin/engagements/${id}`, { method: "PATCH", body: JSON.stringify({ action: "update", ...fields }) });
      } else {
        id = (await api("/api/admin/engagements", { method: "POST", body: JSON.stringify({ ...emptyEngagement(), ...fields }) })).engagement.id as string;
      }
      if (andSign) await api(`/api/admin/engagements/${id}`, { method: "PATCH", body: JSON.stringify({ action: "sign", signedAt: today }) });
      setNotice({ ok: true, text: `${r.name} : ${andSign ? "salaire enregistré et engagement signé, la personne est sur la liste de paie." : "salaire enregistré en brouillon. Il faut maintenant enregistrer la signature de l'engagement pour qu'elle soit payée."}` });
      await load();
    } catch (e: any) {
      setNotice({ ok: false, text: `${r.name} : ${e.message}` });
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="max-w-3xl space-y-2">
        <p className="text-sm text-ink-soft">C&apos;est ici que vous attribuez à chacun son <b>salaire de base</b>. Une carte par personne, avec ou sans compte sur la plateforme. <b>Seules les personnes enregistrées avec un engagement signé et un salaire sont payées</b> : celui qui n&apos;est pas sur la liste n&apos;est pas rémunéré.</p>
        <p className="text-sm text-ink-soft">Une personne sans compte (qui n&apos;aura jamais d&apos;accès) est ajoutée par « Nouveau formulaire d&apos;engagement » dans l&apos;onglet Engagements ; elle apparaît ensuite ici. Pour augmenter un salaire déjà signé, utilisez « Avenant de salaire » dans Engagements.</p>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-line bg-surface p-4">
        <p className="font-bold text-ink">{counts.paid} sur {counts.total} personnes ont un salaire enregistré et signé.</p>
        <div className="h-2.5 flex-1 min-w-[140px] rounded-full bg-surface-alt overflow-hidden"><div className="h-full rounded-full bg-emerald-500 transition-all" style={{ width: `${counts.total ? (counts.paid / counts.total) * 100 : 0}%` }} /></div>
        <div className="flex gap-2">
          {([["todo", "À compléter"], ["all", "Toutes"]] as const).map(([id, text]) => (
            <button key={id} onClick={() => setShow(id)} className={`px-4 min-h-[40px] rounded-xl border text-sm font-bold ${show === id ? "bg-red-700 text-white border-red-700" : "border-line text-ink-soft hover:text-ink"}`}>{text}</button>
          ))}
        </div>
      </div>

      {notice && <div role={notice.ok ? "status" : "alert"} className={`rounded-xl border px-4 py-3 text-sm ${notice.ok ? "border-emerald-600/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "border-red-600/40 bg-red-500/10 text-ink"}`}>{notice.text}</div>}

      {loading ? (
        <div className="p-4 rounded-2xl border border-line bg-surface text-ink-soft">Chargement…</div>
      ) : shown.length === 0 ? (
        <div className="p-6 rounded-2xl border border-line bg-surface text-ink-soft text-sm">{show === "todo" ? "Tout le monde a un salaire enregistré et signé." : "Aucune personne."}</div>
      ) : (
        <ul className="space-y-3">
          {shown.map((r) => {
            const k = key(r);
            const f = forms[k];
            const locked = r.engagement && r.engagement.status !== "draft"; // signed or ended: read only here
            if (!f) return null;
            return (
              <li key={k} className="rounded-2xl border border-line bg-surface p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-bold text-ink">{r.name} <span className="font-normal text-ink-soft">· {r.jobTitle || "poste à préciser"} · {departmentLabel(r.department)}{r.matricule ? ` · ${r.matricule}` : ""}</span></p>
                    <p className="text-xs text-ink-faint">{r.uid ? "A un compte sur la plateforme" : "Sans compte (enregistré par engagement seulement)"}</p>
                  </div>
                  <span className={`text-xs font-bold px-2.5 py-1 rounded-full border ${!r.engagement ? "bg-red-500/10 text-red-500 border-red-600/30" : r.engagement.status === "draft" ? "bg-amber-500/15 text-amber-600 border-amber-600/30" : "bg-emerald-500/10 text-emerald-600 border-emerald-600/30"}`}>
                    {!r.engagement ? "Pas de salaire enregistré" : r.engagement.status === "draft" ? "Brouillon : à signer" : r.engagement.status === "ended" ? "Engagement terminé" : "Signé"}
                  </span>
                </div>

                {locked ? (
                  <p className="text-sm text-ink">Salaire de base : <b>{money(r.engagement!.salaryAmount, r.engagement!.salaryCurrency)}</b>{r.engagement!.changes ? ` · ${r.engagement!.changes} avenant(s)` : ""} · {r.engagement!.contractType} · depuis le {r.engagement!.startDate.slice(8, 10)}/{r.engagement!.startDate.slice(5, 7)}/{r.engagement!.startDate.slice(0, 4)}</p>
                ) : (
                  <>
                    <div className="grid sm:grid-cols-3 gap-3">
                      <div><label className={label}>Nom</label><input value={f.lastName} onChange={set(k, "lastName")} className={field} /></div>
                      <div><label className={label}>Postnom</label><input value={f.middleName} onChange={set(k, "middleName")} className={field} /></div>
                      <div><label className={label}>Prénom</label><input value={f.firstName} onChange={set(k, "firstName")} className={field} /></div>
                    </div>
                    <div className="grid sm:grid-cols-4 gap-3">
                      <div className="sm:col-span-2"><label className={label}>Poste</label><input value={f.jobTitle} onChange={set(k, "jobTitle")} className={field} /></div>
                      <div><label className={label}>Département</label><select value={f.department} onChange={set(k, "department")} className={field}>{DEPARTMENTS.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}<option value="direction">Direction Générale</option></select></div>
                      <div><label className={label}>Contrat</label><select value={f.contractType} onChange={set(k, "contractType")} className={field}>{CONTRACT_TYPES.map((c) => <option key={c} value={c}>{c}</option>)}</select></div>
                    </div>
                    <div className="grid sm:grid-cols-4 gap-3">
                      <div><label className={label}>Début du contrat</label><input type="date" value={f.startDate} onChange={set(k, "startDate")} className={field} /></div>
                      <div><label className={label}>Salaire de base mensuel</label><input inputMode="decimal" value={f.salaryAmount} onChange={set(k, "salaryAmount")} className={field} placeholder="ex. 300" /></div>
                      <div><label className={label}>Devise</label><select value={f.salaryCurrency} onChange={set(k, "salaryCurrency")} className={field}><option value="USD">$ USD</option><option value="CDF">FC CDF</option></select></div>
                      <div><label className={label}>Mode de paiement</label><select value={f.paymentMode} onChange={set(k, "paymentMode")} className={field}><option value="">—</option>{PAYMENT_MODES.map((m) => <option key={m} value={m}>{m}</option>)}</select></div>
                    </div>
                    <PaymentDetails mode={f.paymentMode} values={f} onChange={(field, value) => setForms((m) => ({ ...m, [k]: { ...m[k], [field]: value } }))} />
                    <div className="flex flex-wrap gap-2">
                      <button onClick={() => save(r, false)} disabled={busy === k || !f.salaryAmount} className="px-4 min-h-[44px] rounded-xl border border-line text-sm font-bold text-ink hover:border-red-600/50 disabled:opacity-50">{busy === k ? "Enregistrement…" : "Enregistrer en brouillon"}</button>
                      {canManage && <button onClick={() => save(r, true)} disabled={busy === k || !f.salaryAmount} className="px-4 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-bold">Enregistrer et marquer signé</button>}
                    </div>
                    {canManage && <p className="text-xs text-ink-faint">« Marquer signé » : à utiliser quand le contrat papier est déjà signé par l&apos;agent. La personne entre alors dans la paie.</p>}
                  </>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
