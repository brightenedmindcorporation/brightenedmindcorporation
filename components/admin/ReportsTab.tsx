"use client";

import { useEffect, useState } from "react";
import { auth } from "@/lib/firebase";
import { ACTION_LABELS, PERIOD_LABELS, type Money, type ReportPeriod, type TeamReport } from "@/lib/reports";
import { ROLE_LABELS, departmentLabel, type StaffRole } from "@/lib/roles";

const field = "bg-surface-alt border border-line rounded-xl px-3 py-2.5 text-base text-ink focus:outline-none focus:border-red-600/60 min-h-[44px]";
const ghost = "px-3 py-1.5 rounded-lg border border-line text-sm font-semibold text-ink-soft hover:text-ink hover:border-red-600/50";

async function call(url: string, init: RequestInit = {}) {
  const idToken = await auth.currentUser?.getIdToken();
  const response = await fetch(url, { ...init, headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}`, ...(init.headers || {}) } });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Erreur serveur");
  return result;
}

const money = (m: Money) => [m.USD ? `${m.USD.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} $` : "", m.CDF ? `${m.CDF.toLocaleString("fr-FR", { maximumFractionDigits: 0 })} FC` : ""].filter(Boolean).join(" + ") || "0";
const fr = (s: string) => new Date(`${s}T12:00:00`).toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" });
const rangeLabel = (r: TeamReport) => (r.from === r.to ? fr(r.from) : `du ${fr(r.from)} au ${fr(r.to)}`);
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c] as string);

function printReport(r: TeamReport) {
  const w = window.open("", "_blank");
  if (!w) return;
  const depts = Object.entries(r.departments)
    .map(([id, d]) => `<tr><td>${esc(departmentLabel(id))}</td><td>${esc(money(d.income))}</td><td>${esc(money(d.expense))}</td><td>${d.studentsRegistered}</td><td>${d.invoicesSale + d.invoicesPurchase}</td><td>${d.actions}</td></tr>`)
    .join("");
  const people = r.actors
    .map((a) => `<tr><td>${esc(a.name)}</td><td>${esc(a.title || (ROLE_LABELS[a.role as StaffRole] ?? a.role))}</td><td>${esc(a.department ? departmentLabel(a.department) : "—")}</td><td>${a.actions}</td><td>${esc(money(a.income))}</td><td>${esc(money(a.expense))}</td><td>${a.studentsRegistered}</td></tr>`)
    .join("");
  w.document.write(`<!doctype html><html><head><meta charset="utf-8"><title>Rapport ${esc(PERIOD_LABELS[r.period])}</title><style>body{font-family:sans-serif;padding:28px;color:#222}h1{color:#7a1f2b;font-size:22px}table{border-collapse:collapse;width:100%;margin:12px 0 24px;font-size:13px}th,td{border:1px solid #ddd;padding:6px 8px;text-align:left}th{background:#f6f0f1}</style></head><body><h1>Rapport ${esc(PERIOD_LABELS[r.period].toLowerCase())} — ${esc(rangeLabel(r))}</h1><p>Brightened Mind Corporation · généré le ${esc(new Date(r.generatedAt).toLocaleString("fr-FR"))}</p>${depts ? `<h2>Départements</h2><table><tr><th>Département</th><th>Entrées</th><th>Sorties</th><th>Inscriptions</th><th>Factures</th><th>Actions</th></tr>${depts}</table>` : ""}<h2>Personnes</h2><table><tr><th>Nom</th><th>Rôle</th><th>Département</th><th>Actions</th><th>Entrées</th><th>Sorties</th><th>Inscriptions</th></tr>${people || '<tr><td colspan="7">Aucune activité.</td></tr>'}</table><script>window.onload=function(){window.print()}</script></body></html>`);
  w.document.close();
}

/** Daily, weekly and monthly reports, built automatically; each person sees the part their role allows. */
export default function ReportsTab({ role }: { role: StaffRole }) {
  const [period, setPeriod] = useState<ReportPeriod>("day");
  const [reports, setReports] = useState<TeamReport[]>([]);
  const [selected, setSelected] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = async (p = period) => {
    setLoading(true);
    setError("");
    try {
      const result = await call(`/api/staff/reports?period=${p}`);
      setReports(result.reports || []);
      setSelected(0);
    } catch (e: any) {
      setError(e.message || "Impossible de charger les rapports.");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    load(period);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period]);

  const generateNow = async () => {
    setBusy(true);
    try {
      await call("/api/staff/reports", { method: "POST", body: JSON.stringify({ period }) });
      await load(period);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };

  const r = reports[selected];
  const depts = r ? Object.entries(r.departments) : [];

  return (
    <div className="space-y-5">
      <p className="text-sm text-ink-soft max-w-2xl">
        Un rapport est préparé automatiquement à la fin de chaque jour, de chaque semaine et de chaque mois.
        {role === "agent" ? " Vous voyez uniquement votre propre travail." : role === "director" ? " Vous voyez votre département." : role === "dg" || role === "general" ? " Vous recevez aussi chaque rapport par e-mail." : ""}
      </p>

      <div className="flex flex-wrap items-center gap-2">
        {(Object.keys(PERIOD_LABELS) as ReportPeriod[]).map((p) => (
          <button key={p} onClick={() => setPeriod(p)} className={`px-4 py-2 rounded-xl border text-sm font-bold min-h-[44px] ${period === p ? "bg-red-700 text-white border-red-700" : "border-line text-ink-soft hover:text-ink"}`}>
            {PERIOD_LABELS[p]}
          </button>
        ))}
        {reports.length > 0 && (
          <select value={selected} onChange={(e) => setSelected(Number(e.target.value))} className={field} aria-label="Choisir le rapport">
            {reports.map((x, i) => (
              <option key={x.id} value={i}>{rangeLabel(x)}</option>
            ))}
          </select>
        )}
        {role === "dg" && (
          <button onClick={generateNow} disabled={busy} className={ghost}>{busy ? "…" : "Actualiser le rapport en cours"}</button>
        )}
      </div>

      {error && <div className="p-4 rounded-2xl border border-red-600/40 bg-red-500/10 text-sm text-ink">{error}</div>}

      {loading ? (
        <div className="p-4 rounded-2xl border border-line bg-surface text-ink-soft">Chargement…</div>
      ) : !r ? (
        <div className="p-4 rounded-2xl border border-line bg-surface text-ink-soft">Pas encore de rapport de ce type : le premier sera prêt à la fin de la période.</div>
      ) : (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h3 className="font-bold text-ink text-lg">Rapport {PERIOD_LABELS[r.period].toLowerCase()} · {rangeLabel(r)}</h3>
            <button onClick={() => printReport(r)} className={ghost}>Imprimer / PDF</button>
          </div>

          {(r.attention.pendingApprovals > 0 || r.attention.invoicesToJustify > 0) && (
            <div role="status" className="rounded-xl border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-sm text-ink space-y-1">
              {r.attention.pendingApprovals > 0 && <p><b>{r.attention.pendingApprovals}</b> dépense(s) attendent l&apos;approbation du DG.</p>}
              {r.attention.invoicesToJustify > 0 && <p><b>{r.attention.invoicesToJustify}</b> facture(s) à justifier (cabinet d&apos;audit).</p>}
            </div>
          )}

          {depts.length > 0 && (
            <div className="grid md:grid-cols-2 gap-3">
              {depts.map(([id, d]) => (
                <div key={id} className="rounded-2xl border border-line bg-surface p-4">
                  <p className="font-bold text-ink">{departmentLabel(id)}</p>
                  <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                    <dt className="text-ink-soft">Entrées</dt><dd className="font-bold text-emerald-500 text-right">{money(d.income)}</dd>
                    <dt className="text-ink-soft">Sorties</dt><dd className="font-bold text-red-500 text-right">{money(d.expense)}</dd>
                    <dt className="text-ink-soft">Opérations</dt><dd className="text-right text-ink">{d.operations}</dd>
                    {id === "academia" && (<><dt className="text-ink-soft">Inscriptions</dt><dd className="text-right text-ink">{d.studentsRegistered}</dd></>)}
                    <dt className="text-ink-soft">Factures</dt><dd className="text-right text-ink">{d.invoicesSale} vente(s) · {d.invoicesPurchase} achat(s)</dd>
                    {d.refused > 0 && (<><dt className="text-ink-soft">Dépenses refusées</dt><dd className="text-right text-ink">{d.refused}</dd></>)}
                    <dt className="text-ink-soft">Actions tracées</dt><dd className="text-right text-ink">{d.actions}</dd>
                  </dl>
                </div>
              ))}
            </div>
          )}

          <div className="space-y-2">
            <p className="font-bold text-ink">{role === "agent" ? "Votre activité" : "Activité par personne"}</p>
            {r.actors.length === 0 ? (
              <div className="p-4 rounded-2xl border border-line bg-surface text-ink-soft text-sm">Aucune activité sur cette période.</div>
            ) : (
              r.actors.map((a) => (
                <div key={a.uid} className="rounded-2xl border border-line bg-surface p-4">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <p className="font-bold text-ink">{a.name} <span className="text-sm font-normal text-ink-faint">({a.title || (ROLE_LABELS[a.role as StaffRole] ?? a.role)}{a.department ? ` · ${departmentLabel(a.department)}` : ""})</span></p>
                    <p className="text-sm text-ink-soft"><b className="text-ink">{a.actions}</b> action(s)</p>
                  </div>
                  <p className="text-sm text-ink-soft mt-1">
                    Entrées {money(a.income)} · Sorties {money(a.expense)}{a.studentsRegistered ? ` · ${a.studentsRegistered} inscription(s)` : ""}{a.invoices ? ` · ${a.invoices} facture(s)` : ""}
                  </p>
                  {Object.keys(a.byAction).length > 0 && (
                    <p className="flex flex-wrap gap-1.5 mt-2">
                      {Object.entries(a.byAction).map(([k, n]) => (
                        <span key={k} className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-surface-alt border border-line text-ink-soft">{ACTION_LABELS[k] ?? k} : {n}</span>
                      ))}
                    </p>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
