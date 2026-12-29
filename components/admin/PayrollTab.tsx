"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { auth } from "@/lib/firebase";
import { PAYMENT_MODES } from "@/lib/engagement";
import { PAYROLL_STATUS_LABELS, computePayslip, monthLabel, payslipHtml, type PayLine, type PayCurrency, type PayrollSettings, type PayrollStatus, type Payslip } from "@/lib/payroll";
import { departmentLabel } from "@/lib/roles";

const field = "w-full bg-surface-alt border border-line rounded-xl px-3 py-2.5 text-base text-ink placeholder:text-ink-faint focus:outline-none focus:border-red-600/60 min-h-[44px]";
const ghost = "px-3 min-h-[40px] rounded-lg border border-line text-sm font-semibold text-ink-soft hover:text-ink hover:border-red-600/50";
const fmt = (n: number, c: PayCurrency) => (c === "CDF" ? `${Math.round(n).toLocaleString("fr-FR")} FC` : `${n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} $`);

async function api(url: string, init: RequestInit = {}) {
  const idToken = await auth.currentUser?.getIdToken();
  const response = await fetch(url, { ...init, headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}`, ...(init.headers || {}) }, cache: "no-store" });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Erreur serveur");
  return result;
}

interface Run {
  month: string;
  status: PayrollStatus;
  preparedBy: string;
  validatedBy: string;
  paidBy: string;
  payDate: string;
}

const currentMonth = () => new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 7);

/**
 * The payroll of the month, the way a company runs it: prepare from the engagement forms, adjust (bonuses, advances),
 * validate (locks the payslips), then record the payment: the salaries go to the money journal and each employee is told.
 */
interface RosterRow {
  key: string;
  name: string;
  jobTitle: string;
  department: string;
  hasAccount: boolean;
  state: "payslip" | "ready" | "missing";
  reason: string;
  salary?: { amount: number; currency: PayCurrency };
}

export default function PayrollTab({ canManage = true, onGo }: { canManage?: boolean; onGo?: (section: string) => void }) {
  const [month, setMonth] = useState(currentMonth());
  const [run, setRun] = useState<Run | null>(null);
  const [slips, setSlips] = useState<Payslip[]>([]);
  const [roster, setRoster] = useState<RosterRow[]>([]);
  const [settings, setSettings] = useState<PayrollSettings | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [editing, setEditing] = useState<Payslip | null>(null);
  const [paying, setPaying] = useState(false);
  const [showSettings, setShowSettings] = useState(false);

  const apply = (r: any) => {
    setRun(r.run);
    setSlips(r.payslips || []);
    setRoster(r.roster || []);
    if (r.settings) setSettings(r.settings);
  };
  const load = useCallback(async () => {
    setLoading(true);
    try {
      apply(await api(`/api/admin/payroll?month=${month}`));
    } catch (e: any) {
      setNotice({ ok: false, text: e.message });
    } finally {
      setLoading(false);
    }
  }, [month]);
  useEffect(() => {
    load();
  }, [load]);

  const call = async (init: RequestInit, ok: (r: any) => string) => {
    setBusy(true);
    setNotice(null);
    try {
      const r = await api("/api/admin/payroll", init);
      apply(r);
      const warn = (r.warnings || []).join(" ");
      setNotice({ ok: !warn, text: `${ok(r)}${warn ? ` ${warn}` : ""}` });
    } catch (e: any) {
      setNotice({ ok: false, text: e.message });
    } finally {
      setBusy(false);
    }
  };
  const prepare = () =>
    call({ method: "POST", body: JSON.stringify({ month }) }, (r) => `${r.created} fiche${r.created > 1 ? "s" : ""} préparée${r.created > 1 ? "s" : ""}.${r.skipped?.length ? ` Sans fiche : ${r.skipped.join(" ; ")}.` : ""}${r.created === 0 && !r.skipped?.length ? " Aucun engagement en cours pour ce mois : enregistrez d'abord la signature des formulaires d'engagement." : ""}`);
  const act = (action: string, text: string, extra: object = {}) => call({ method: "PATCH", body: JSON.stringify({ month, action, ...extra }) }, () => text);

  const print = (s: Payslip) => {
    const w = window.open("", "_blank");
    if (!w) {
      setNotice({ ok: false, text: "Autorisez l'ouverture de fenêtres pour imprimer." });
      return;
    }
    w.document.write(payslipHtml(s, { origin: window.location.origin }));
    w.document.close();
  };

  const totals = useMemo(() => {
    const t: Record<string, { gross: number; ded: number; net: number; employer: number; n: number }> = {};
    for (const s of slips) {
      const x = (t[s.currency] ??= { gross: 0, ded: 0, net: 0, employer: 0, n: 0 });
      x.gross += s.gross; x.ded += s.totalDeductions; x.net += s.net; x.employer += s.employerCnss; x.n++;
    }
    return t;
  }, [slips]);

  const status = run?.status;
  const locked = status === "validated" || status === "paid";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="max-w-2xl">
          <p className="text-sm text-ink-soft">{canManage ? "" : "Vous préparez la paie ; le directeur des ressources humaines la valide et enregistre le paiement. "}Préparez la paie à partir des formulaires d&apos;engagement signés, ajustez-la, validez-la, puis enregistrez le paiement : les salaires entrent au journal des finances et chaque agent reçoit sa fiche dans « Ma paie ».</p>
        </div>
        <div className="flex items-end gap-2">
          <div>
            <label className="block text-sm font-semibold text-ink-soft mb-1">Mois</label>
            <input type="month" value={month} max={currentMonth()} onChange={(e) => e.target.value && setMonth(e.target.value)} className={`${field} w-48`} />
          </div>
          {canManage && <button onClick={() => setShowSettings((v) => !v)} className={ghost}>Retenues légales</button>}
        </div>
      </div>

      {notice && (
        <div role={notice.ok ? "status" : "alert"} className={`rounded-xl border px-4 py-3 text-sm flex justify-between gap-3 ${notice.ok ? "border-emerald-600/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "border-red-600/40 bg-red-500/10 text-ink"}`}>
          <span>{notice.text}</span>
          <button onClick={() => setNotice(null)} aria-label="Fermer">✕</button>
        </div>
      )}

      {showSettings && settings && <SettingsPanel settings={settings} onSaved={(s) => { setSettings(s); setNotice({ ok: true, text: "Retenues enregistrées. Elles s'appliquent aux fiches non encore validées lors de la validation." }); }} onError={(t) => setNotice({ ok: false, text: t })} />}

      {!loading && roster.length > 0 && (
        <div className="rounded-2xl border border-line bg-surface p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="font-bold text-ink">Le personnel de BM pour {monthLabel(month)}</p>
              <p className="text-sm text-ink-soft">{roster.filter((r) => r.state !== "missing").length} personne(s) seront payées · <b className={roster.some((r) => r.state === "missing") ? "text-red-500" : ""}>{roster.filter((r) => r.state === "missing").length} sans salaire enregistré, donc non payées</b></p>
            </div>
            {onGo && roster.some((r) => r.state === "missing") && <button onClick={() => onGo("salaries")} className="px-4 min-h-[44px] rounded-xl bg-red-700 hover:bg-red-600 text-white text-sm font-bold">Renseigner les salaires</button>}
          </div>
          <ul className="grid lg:grid-cols-2 gap-2">
            {roster.map((r) => (
              <li key={r.key} className={`rounded-xl border px-3 py-2.5 ${r.state === "missing" ? "border-red-600/30 bg-red-500/5" : "border-line bg-surface-alt"}`}>
                <p className="flex flex-wrap items-center justify-between gap-2 text-sm">
                  <span className="font-semibold text-ink">{r.name} <span className="font-normal text-ink-soft">· {r.jobTitle || "poste à préciser"} · {departmentLabel(r.department)}{!r.hasAccount ? " · sans compte" : ""}</span></span>
                  <span className={`text-xs font-bold px-2 py-0.5 rounded-full border ${r.state === "missing" ? "text-red-500 border-red-600/30" : r.state === "payslip" ? "text-sky-600 border-sky-600/30" : "text-emerald-600 border-emerald-600/30"}`}>{r.state === "missing" ? "Non payé" : r.state === "payslip" ? "Fiche prête" : "Sera payé"}</span>
                </p>
                <p className="text-xs text-ink-soft mt-1">{r.reason}{r.salary ? ` · ${fmt(r.salary.amount, r.salary.currency)} par mois` : ""}</p>
              </li>
            ))}
          </ul>
        </div>
      )}

      {loading ? (
        <div className="p-4 rounded-2xl border border-line bg-surface text-ink-soft">Chargement…</div>
      ) : !run ? (
        <div className="rounded-2xl border border-line bg-surface p-6 space-y-3">
          <p className="font-bold text-ink">La paie de {monthLabel(month)} n&apos;est pas encore préparée.</p>
          <p className="text-sm text-ink-soft">Le système crée une fiche pour chaque agent dont l&apos;engagement est en cours ce mois-là, avec la rémunération du formulaire d&apos;engagement (au prorata des jours pour quelqu&apos;un qui arrive ou part en cours de mois).</p>
          <button onClick={prepare} disabled={busy} className="glow-accent bg-gradient-to-br from-red-600 to-red-900 disabled:opacity-50 text-white text-sm font-bold px-6 rounded-xl min-h-[48px]">{busy ? "Préparation…" : `Préparer la paie de ${monthLabel(month)}`}</button>
        </div>
      ) : (
        <>
          <div className="rounded-2xl border border-line bg-surface p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-bold text-ink text-lg">Paie de {monthLabel(month)}</p>
                <p className="text-sm text-ink-soft">Préparée par {run.preparedBy}{run.validatedBy ? ` · validée par ${run.validatedBy}` : ""}{run.paidBy ? ` · payée par ${run.paidBy} le ${run.payDate.slice(8, 10)}/${run.payDate.slice(5, 7)}/${run.payDate.slice(0, 4)}` : ""}</p>
              </div>
              <span className={`text-sm font-bold px-3 py-1 rounded-full border ${status === "paid" ? "bg-emerald-500/15 text-emerald-600 border-emerald-600/30" : status === "validated" ? "bg-sky-500/15 text-sky-600 border-sky-600/30" : "bg-amber-500/15 text-amber-600 border-amber-600/30"}`}>{PAYROLL_STATUS_LABELS[status!]}</span>
            </div>
            <div className="grid sm:grid-cols-2 gap-3">
              {Object.entries(totals).map(([c, t]) => (
                <div key={c} className="rounded-xl bg-surface-alt border border-line p-4 text-sm">
                  <p className="font-bold text-ink">{c === "USD" ? "En dollars" : "En francs congolais"} · {t.n} agent{t.n > 1 ? "s" : ""}</p>
                  <p className="mt-1 text-ink-soft">Brut {fmt(t.gross, c as PayCurrency)} · Retenues {fmt(t.ded, c as PayCurrency)}</p>
                  <p className="font-black text-ink text-lg mt-1">Net à payer {fmt(t.net, c as PayCurrency)}</p>
                  {t.employer > 0 && <p className="text-xs text-ink-faint">+ charges patronales CNSS {fmt(t.employer, c as PayCurrency)} · coût total {fmt(t.gross + t.employer, c as PayCurrency)}</p>}
                </div>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              {status === "draft" && <button onClick={prepare} disabled={busy} className={ghost}>Ajouter les nouveaux agents</button>}
              {canManage && status === "draft" && <button onClick={() => act("validate", "Paie validée : les fiches sont verrouillées.")} disabled={busy || slips.length === 0} className="px-4 min-h-[44px] rounded-xl bg-sky-600 hover:bg-sky-700 disabled:opacity-50 text-white text-sm font-bold">Valider la paie</button>}
              {canManage && status === "validated" && <button onClick={() => setPaying(true)} disabled={busy} className="px-4 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold">Enregistrer le paiement</button>}
              {canManage && status === "validated" && <button onClick={() => act("reopen", "Paie rouverte pour correction.")} disabled={busy} className={ghost}>Rouvrir</button>}
            </div>
          </div>

          {slips.length === 0 ? (
            <div className="p-6 rounded-2xl border border-line bg-surface text-ink-soft text-sm">Aucune fiche : aucun engagement en cours pour ce mois. Les formulaires doivent être au statut « Signé · en cours » et avoir une rémunération.</div>
          ) : (
            <ul className="space-y-2">
              {slips.map((s) => (
                <li key={s.id} className="rounded-2xl border border-line bg-surface p-4 flex flex-wrap items-center gap-x-5 gap-y-2">
                  <div className="min-w-0 flex-1 basis-56">
                    <p className="font-bold text-ink">{s.name}</p>
                    <p className="text-sm text-ink-soft">{s.jobTitle} · {departmentLabel(s.department)}{s.matricule ? ` · ${s.matricule}` : ""}{!s.uid ? " · sans compte (fiche à imprimer)" : ""}</p>
                  </div>
                  <div className="text-sm text-right">
                    <p className="text-ink-soft">Brut {fmt(s.gross, s.currency)} · Retenues {fmt(s.totalDeductions, s.currency)}</p>
                    <p className="font-black text-ink text-base">Net {fmt(s.net, s.currency)}</p>
                  </div>
                  <div className="flex gap-2">
                    {!locked && <button onClick={() => setEditing(s)} className={ghost}>Ajuster</button>}
                    <button onClick={() => print(s)} className={ghost}>Voir la fiche</button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      {editing && settings && <SlipEditor slip={editing} settings={settings} onClose={() => setEditing(null)} onSaved={async (text) => { setEditing(null); setNotice({ ok: true, text }); await load(); }} />}
      {paying && <PayModal month={month} slips={slips} onClose={() => setPaying(false)} onConfirm={async (payDate, refs) => { setPaying(false); await act("pay", "Paiement enregistré : les salaires sont au journal des finances et les agents sont prévenus.", { payDate, refs }); }} />}
    </div>
  );
}

function SettingsPanel({ settings, onSaved, onError }: { settings: PayrollSettings; onSaved: (s: PayrollSettings) => void; onError: (t: string) => void }) {
  const [s, setS] = useState(settings);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      onSaved((await api("/api/admin/payroll/settings", { method: "PATCH", body: JSON.stringify(s) })).settings);
    } catch (e: any) {
      onError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const num = (k: keyof PayrollSettings) => (e: React.ChangeEvent<HTMLInputElement>) => setS((v) => ({ ...v, [k]: Number(e.target.value) }));
  return (
    <div className="rounded-2xl border border-amber-600/40 bg-amber-500/5 p-5 space-y-4">
      <div>
        <p className="font-bold text-ink">Retenues légales (CNSS, IPR)</p>
        <p className="text-sm text-ink-soft mt-1">Désactivées par défaut : le système ne retient rien de lui-même tant que vous ne les activez pas. Les taux proposés viennent de sources publiques (CNSS 5 % salarié et 13 % employeur ; barème IPR de la brochure de la DGI d&apos;octobre 2025) et <b>doivent être confirmés par votre comptable ou le cabinet d&apos;audit</b> avant la première vraie paie (plafond CNSS, régime de votre entreprise, personnes à charge).</p>
      </div>
      <label className="flex items-center gap-2 text-sm font-semibold text-ink min-h-[44px]"><input type="checkbox" checked={s.statutoryEnabled} onChange={(e) => setS((v) => ({ ...v, statutoryEnabled: e.target.checked }))} /> Appliquer les retenues légales automatiquement</label>
      <div className="grid sm:grid-cols-3 gap-3">
        <div><label className="block text-sm font-semibold text-ink-soft mb-1">CNSS salarié (%)</label><input inputMode="decimal" value={s.cnssEmployeePct} onChange={num("cnssEmployeePct")} className={field} /></div>
        <div><label className="block text-sm font-semibold text-ink-soft mb-1">CNSS employeur (%)</label><input inputMode="decimal" value={s.cnssEmployerPct} onChange={num("cnssEmployerPct")} className={field} /></div>
        <div><label className="block text-sm font-semibold text-ink-soft mb-1">Réduction IPR par personne à charge (%)</label><input inputMode="decimal" value={s.dependantReductionPct} onChange={num("dependantReductionPct")} className={field} /></div>
      </div>
      <label className="flex items-center gap-2 text-sm text-ink min-h-[44px]"><input type="checkbox" checked={s.iprEnabled} onChange={(e) => setS((v) => ({ ...v, iprEnabled: e.target.checked }))} /> Calculer l&apos;IPR (base : brut moins CNSS salarié ; salaire en dollars converti à {s.cdfPerUsd} FC/$, le taux des finances)</label>
      <button onClick={save} disabled={busy} className="px-5 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-bold">{busy ? "Enregistrement…" : "Enregistrer"}</button>
    </div>
  );
}

function SlipEditor({ slip, settings, onClose, onSaved }: { slip: Payslip; settings: PayrollSettings; onClose: () => void; onSaved: (t: string) => void }) {
  const [earnings, setEarnings] = useState<PayLine[]>(slip.earnings.map((l) => ({ ...l })));
  const [deductions, setDeductions] = useState<PayLine[]>(slip.deductions.map((l) => ({ ...l })));
  const [dependants, setDependants] = useState(slip.dependants);
  const [mode, setMode] = useState(slip.paymentMode);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  // What the attendance sheet says about this person this month (absences without a reason, late arrivals).
  const [att, setAtt] = useState<{ absent: number; late: number; lateMinutes: number; workdays: number } | null>(null);
  useEffect(() => {
    api(`/api/hr/attendance?view=month&month=${slip.month}`)
      .then((r) => {
        const row = (r.rows || []).find((x: any) => x.key === (slip.uid || `eng:${slip.engagementId}`));
        if (row) setAtt(row.summary);
      })
      .catch(() => {});
  }, [slip.month, slip.uid, slip.engagementId]);
  const absenceLine = att && att.absent > 0 && earnings[0] && att.workdays > 0 ? { label: `Absences non justifiées (${att.absent} j)`, amount: Math.round(((earnings[0].amount / att.workdays) * att.absent) * (slip.currency === "CDF" ? 1 : 100)) / (slip.currency === "CDF" ? 1 : 100) } : null;
  const result = useMemo(() => computePayslip({ currency: slip.currency, earnings, deductions, dependants, settings }), [slip.currency, earnings, deductions, dependants, settings]);

  const save = async () => {
    setBusy(true);
    setError("");
    try {
      await api(`/api/admin/payroll/payslip/${slip.id}`, { method: "PATCH", body: JSON.stringify({ earnings, deductions, dependants, paymentMode: mode }) });
      onSaved(`Fiche de ${slip.name} enregistrée.`);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  const lines = (title: string, list: PayLine[], set: (l: PayLine[]) => void, hint: string) => (
    <div className="space-y-2">
      <p className="font-bold text-ink text-sm">{title}</p>
      {list.map((l, i) => (
        <div key={i} className="flex gap-2">
          <input value={l.label} onChange={(e) => set(list.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} placeholder="Libellé" className={`${field} flex-1`} />
          <input value={l.amount || ""} onChange={(e) => set(list.map((x, j) => (j === i ? { ...x, amount: Number(e.target.value) || 0 } : x)))} inputMode="decimal" placeholder="Montant" className={`${field} w-32`} />
          <button onClick={() => set(list.filter((_, j) => j !== i))} aria-label="Retirer la ligne" className="w-11 rounded-xl border border-line text-ink-faint hover:text-red-500">✕</button>
        </div>
      ))}
      <button onClick={() => set([...list, { label: "", amount: 0 }])} className="text-sm font-semibold text-red-500 hover:text-red-400">+ {hint}</button>
    </div>
  );
  return (
    <div className="fixed inset-0 z-[80] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={`Fiche de ${slip.name}`}>
      <div className="w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-2xl bg-surface border border-line p-6 text-ink shadow-2xl space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div><h3 className="font-bold text-lg">{slip.name}</h3><p className="text-sm text-ink-soft">{slip.jobTitle} · {monthLabel(slip.month)}</p></div>
          <button onClick={onClose} aria-label="Fermer" className="w-10 h-10 rounded-lg text-ink-faint hover:text-ink">✕</button>
        </div>
        {lines("Rémunération", earnings, setEarnings, "Ajouter une prime ou une indemnité")}
        {att && (
          <div className="rounded-xl border border-line bg-surface-alt p-3 text-sm">
            <p className="font-semibold text-ink">Présences de {monthLabel(slip.month)} : {att.absent} absence(s) non justifiée(s), {att.late} retard(s){att.lateMinutes ? ` (${att.lateMinutes} min)` : ""}, sur {att.workdays} jours ouvrés.</p>
            {absenceLine && !deductions.some((d) => d.label.startsWith("Absences non justifiées")) && (
              <button onClick={() => setDeductions([...deductions, absenceLine])} className="mt-2 text-sm font-bold text-red-500 hover:text-red-400">Ajouter la retenue proposée : {fmt(absenceLine.amount, slip.currency)} (salaire de base ÷ jours ouvrés × absences)</button>
            )}
            <p className="text-xs text-ink-faint mt-1">C&apos;est une proposition : vous décidez de retenir ou non.</p>
          </div>
        )}
        {lines("Retenues saisies", deductions, setDeductions, "Ajouter une retenue (avance, absence…)")}
        <div className="grid sm:grid-cols-2 gap-3">
          <div><label className="block text-sm font-semibold text-ink-soft mb-1">Personnes à charge</label><input type="number" min={0} max={20} value={dependants} onChange={(e) => setDependants(Number(e.target.value) || 0)} className={field} /></div>
          <div><label className="block text-sm font-semibold text-ink-soft mb-1">Mode de paiement</label><select value={mode} onChange={(e) => setMode(e.target.value)} className={field}><option value="">—</option>{PAYMENT_MODES.map((m) => <option key={m} value={m}>{m}</option>)}</select></div>
        </div>
        <div className="rounded-xl bg-surface-alt border border-line p-4 text-sm space-y-1">
          <p className="flex justify-between"><span className="text-ink-soft">Brut</span><b>{fmt(result.gross, slip.currency)}</b></p>
          {result.lines.deductions.map((l, i) => <p key={i} className="flex justify-between"><span className="text-ink-soft">{l.label}{l.auto ? " · automatique" : ""}</span><b>− {fmt(l.amount, slip.currency)}</b></p>)}
          <p className="flex justify-between text-base pt-1 border-t border-line"><span className="font-bold">Net à payer</span><b>{fmt(result.net, slip.currency)}</b></p>
        </div>
        {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
        <div className="flex gap-2 justify-end">
          <button onClick={onClose} className={ghost}>Annuler</button>
          <button onClick={save} disabled={busy} className="px-5 min-h-[44px] rounded-xl bg-red-700 hover:bg-red-600 disabled:opacity-50 text-white text-sm font-bold">{busy ? "Enregistrement…" : "Enregistrer la fiche"}</button>
        </div>
      </div>
    </div>
  );
}

function PayModal({ month, slips, onClose, onConfirm }: { month: string; slips: Payslip[]; onClose: () => void; onConfirm: (payDate: string, refs: Record<string, string>) => void }) {
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [refs, setRefs] = useState<Record<string, string>>({});
  return (
    <div className="fixed inset-0 z-[80] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Enregistrer le paiement">
      <div className="w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-2xl bg-surface border border-line p-6 text-ink shadow-2xl space-y-4">
        <h3 className="font-bold text-lg">Enregistrer le paiement de {monthLabel(month)}</h3>
        <p className="text-sm text-ink-soft">À confirmer seulement quand l&apos;argent est réellement parti. Les salaires entrent au journal des finances (catégorie « Salaires », par département) et chaque agent est prévenu par e-mail.</p>
        <div><label className="block text-sm font-semibold text-ink-soft mb-1">Date du paiement</label><input type="date" value={date} max={new Date().toISOString().slice(0, 10)} onChange={(e) => setDate(e.target.value)} className={field} /></div>
        <div className="space-y-2">
          <p className="text-sm font-semibold text-ink-soft">Référence de transaction (facultatif, utile en mobile money ou virement)</p>
          {slips.map((s) => (
            <div key={s.id} className="flex items-center gap-2">
              <span className="flex-1 text-sm truncate">{s.name} <span className="text-ink-faint">· {s.paymentMode || "mode non précisé"}</span></span>
              <input value={refs[s.id] || ""} onChange={(e) => setRefs((r) => ({ ...r, [s.id]: e.target.value }))} placeholder="Référence" className={`${field} w-44`} />
            </div>
          ))}
        </div>
        <div className="flex gap-2 justify-end">
          <button onClick={onClose} className={ghost}>Annuler</button>
          <button onClick={() => onConfirm(date, refs)} className="px-5 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold">Confirmer le paiement</button>
        </div>
      </div>
    </div>
  );
}
