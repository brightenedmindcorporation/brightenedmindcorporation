"use client";

import { useEffect, useMemo, useState } from "react";
import { auth } from "@/lib/firebase";
import { AUDIT_LABELS, KIND_LABELS, type AuditStatus, type Invoice, type InvoiceKind } from "@/lib/invoices";
import { DEPARTMENTS, departmentLabel, type StaffRole } from "@/lib/roles";

const field = "bg-surface-alt border border-line rounded-xl px-3 py-2.5 text-base text-ink placeholder:text-ink-faint focus:outline-none focus:border-red-600/60 min-h-[44px]";
const ghost = "px-3 py-1.5 rounded-lg border border-line text-sm font-semibold text-ink-soft hover:text-ink hover:border-red-600/50";

async function call(url: string, init: RequestInit = {}) {
  const idToken = await auth.currentUser?.getIdToken();
  const response = await fetch(url, { ...init, headers: { Authorization: `Bearer ${idToken}`, ...(init.headers || {}) } });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Erreur serveur");
  return result;
}

const money = (n: number, c: string) => `${n.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${c === "USD" ? "$" : "FC"}`;
const csvCell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;

function exportCsv(rows: Invoice[]) {
  const head = ["N° facture", "Type", "Date", "Tiers", "NIF", "Montant TTC", "TVA", "Devise", "Département", "Description", "N° reçu lié", "Enregistrée par", "Fichier", "Contrôle", "Remarque du contrôle", "État"];
  const lines = rows.map((i) => [i.number, KIND_LABELS[i.kind], i.date, i.party, i.partyTaxId || "", i.amount, i.vat ?? "", i.currency, departmentLabel(i.department), i.description, i.ledgerRef || "", i.createdByName, i.fileUrl || "", AUDIT_LABELS[i.auditStatus], i.auditNote || "", i.voided ? `Annulée${i.voidReason ? ` : ${i.voidReason}` : ""}` : "Valide"]);
  const csv = "\ufeff" + [head, ...lines].map((r) => r.map(csvCell).join(";")).join("\r\n");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  a.download = `factures-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

/**
 * Register the invoices of the company (sales issued, purchases received) with their file, and let the audit
 * firm check them. The audit firm can mark an invoice "checked" or "to justify" with a note, but never change it.
 */
export default function InvoicesTab({ role }: { role: StaffRole }) {
  const [invoices, setInvoices] = useState<Invoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [kind, setKind] = useState<InvoiceKind>("sale");
  const [dept, setDept] = useState("all");
  const [status, setStatus] = useState<"all" | AuditStatus>("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [q, setQ] = useState("");

  const canWrite = role !== "auditor";
  const canReview = role === "auditor" || role === "dg";
  const canVoid = role === "dg" || role === "general" || role === "director";
  const wide = role === "dg" || role === "general" || role === "auditor";

  const load = async () => {
    try {
      setInvoices((await call("/api/admin/invoices")).invoices || []);
    } catch (e: any) {
      setNotice(`Erreur : ${e.message}`);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    load();
  }, []);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return invoices.filter((i) => (dept === "all" || i.department === dept) && (status === "all" || i.auditStatus === status) && (!from || i.date >= from) && (!to || i.date <= to) && (!needle || `${i.number} ${i.party} ${i.description} ${i.partyTaxId || ""}`.toLowerCase().includes(needle)));
  }, [invoices, dept, status, from, to, q]);

  const totals = useMemo(() => {
    const t: Record<string, { sale: number; purchase: number }> = { USD: { sale: 0, purchase: 0 }, CDF: { sale: 0, purchase: 0 } };
    for (const i of shown) if (!i.voided) t[i.currency][i.kind] += i.amount;
    return t;
  }, [shown]);
  const toCheck = invoices.filter((i) => !i.voided && i.auditStatus === "none").length;

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const form = new FormData(e.currentTarget);
      form.set("kind", kind);
      await call("/api/admin/invoices", { method: "POST", body: form });
      setNotice("Facture enregistrée.");
      setAdding(false);
      load();
    } catch (err: any) {
      setNotice(`Erreur : ${err.message}`);
    } finally {
      setBusy(false);
    }
  };

  const patch = async (i: Invoice, body: object, ok: string) => {
    try {
      await call(`/api/admin/invoices/${i.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      setNotice(ok);
      load();
    } catch (err: any) {
      setNotice(`Erreur : ${err.message}`);
    }
  };
  const review = (i: Invoice, auditStatus: AuditStatus) => {
    let auditNote = "";
    if (auditStatus === "to_justify") {
      const n = window.prompt("Que faut-il justifier ? (visible par l'équipe)", i.auditNote || "");
      if (!n || !n.trim()) return;
      auditNote = n.trim();
    } else if (auditStatus === "checked") {
      auditNote = window.prompt("Remarque (facultatif) :", i.auditNote || "") ?? "";
    }
    patch(i, { auditStatus, auditNote }, auditStatus === "checked" ? "Facture contrôlée." : auditStatus === "to_justify" ? "Marquée « à justifier »." : "Contrôle retiré.");
  };
  const voidInvoice = (i: Invoice) => {
    const reason = window.prompt(`Motif de l'annulation de la facture ${i.number} :`, "");
    if (reason && reason.trim()) patch(i, { action: "void", reason }, "Facture annulée (conservée).");
  };

  return (
    <div className="space-y-5">
      <p className="text-sm text-ink-soft max-w-2xl">
        Registre des factures normalisées : ventes émises et achats reçus, avec le fichier de chaque facture.
        {role === "auditor" ? " Vous pouvez les contrôler et laisser une remarque, sans jamais les modifier." : role === "agent" ? " Vous ne voyez que celles que vous avez enregistrées." : ""}
      </p>

      {notice && (
        <div className="p-4 rounded-2xl border border-line bg-surface text-sm text-ink flex justify-between gap-4">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} className="text-ink-faint hover:text-ink shrink-0">✕</button>
        </div>
      )}

      {canReview && toCheck > 0 && (
        <div role="status" className="rounded-xl border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-sm text-ink">
          <b>{toCheck} facture{toCheck > 1 ? "s" : ""} pas encore contrôlée{toCheck > 1 ? "s" : ""}.</b>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        {canWrite ? (
          <button onClick={() => setAdding((v) => !v)} className="glow-accent bg-gradient-to-br from-red-600 to-red-900 text-white text-sm font-bold px-5 py-2.5 rounded-xl min-h-[44px]">
            {adding ? "Fermer" : "+ Enregistrer une facture"}
          </button>
        ) : (
          <span className="text-sm text-ink-soft">Lecture seule.</span>
        )}
        <button onClick={() => exportCsv(shown)} disabled={shown.length === 0} className={ghost}>Exporter (Excel)</button>
      </div>

      {adding && canWrite && (
        <form onSubmit={submit} className="bg-surface border border-line rounded-2xl p-5 space-y-3">
          <div className="grid sm:grid-cols-2 gap-3">
            <select value={kind} onChange={(e) => setKind(e.target.value as InvoiceKind)} className={field} aria-label="Type de facture">
              <option value="sale">{KIND_LABELS.sale}</option>
              <option value="purchase">{KIND_LABELS.purchase}</option>
            </select>
            <input name="number" required placeholder="N° de la facture normalisée" className={field} />
            <input name="date" type="date" required defaultValue={new Date().toISOString().slice(0, 10)} className={field} aria-label="Date de la facture" />
            <input name="party" required placeholder={kind === "sale" ? "Client" : "Fournisseur"} className={field} />
            <input name="partyTaxId" placeholder="NIF du tiers (facultatif)" className={field} />
            <input name="amount" required inputMode="decimal" placeholder="Montant TTC" className={field} />
            <input name="vat" inputMode="decimal" placeholder="dont TVA (facultatif)" className={field} />
            <select name="currency" className={field} aria-label="Devise">
              <option value="USD">$ USD</option>
              <option value="CDF">FC CDF</option>
            </select>
            {(role === "dg" || role === "general") && (
              <select name="department" className={field} aria-label="Département">
                {DEPARTMENTS.map((d) => (
                  <option key={d.id} value={d.id}>{d.label}</option>
                ))}
              </select>
            )}
            <input name="ledgerRef" placeholder="N° de reçu lié (facultatif, ex. REC-2026-0001)" className={field} />
          </div>
          <input name="description" placeholder="Description" className={`${field} w-full`} />
          <div>
            <label className="block text-sm font-semibold text-ink-soft mb-1">Fichier de la facture (PDF ou photo, 10 Mo max)</label>
            <input name="file" type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" className="text-sm text-ink" />
          </div>
          <button disabled={busy} className="bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white text-sm font-bold px-5 py-2.5 rounded-xl min-h-[44px]">{busy ? "Enregistrement…" : "Enregistrer"}</button>
        </form>
      )}

      <div className="grid sm:grid-cols-3 lg:grid-cols-5 gap-3">
        {wide && (
          <select value={dept} onChange={(e) => setDept(e.target.value)} className={field} aria-label="Département">
            <option value="all">Tous les départements</option>
            {DEPARTMENTS.map((d) => (
              <option key={d.id} value={d.id}>{d.label}</option>
            ))}
          </select>
        )}
        <select value={status} onChange={(e) => setStatus(e.target.value as any)} className={field} aria-label="Contrôle">
          <option value="all">Tous les contrôles</option>
          {(Object.keys(AUDIT_LABELS) as AuditStatus[]).map((s) => (
            <option key={s} value={s}>{AUDIT_LABELS[s]}</option>
          ))}
        </select>
        <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={field} aria-label="Du" />
        <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={field} aria-label="Au" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher (n°, tiers, NIF)…" className={field} />
      </div>

      <div className="grid sm:grid-cols-2 gap-3 text-sm">
        {(["USD", "CDF"] as const).map((c) => (
          <div key={c} className="rounded-xl border border-line bg-surface px-4 py-3">
            <p className="font-bold text-ink">{c === "USD" ? "En dollars" : "En francs congolais"} (factures valides affichées)</p>
            <p className="text-ink-soft mt-1">Ventes : <b className="text-ink">{money(totals[c].sale, c)}</b> · Achats : <b className="text-ink">{money(totals[c].purchase, c)}</b></p>
          </div>
        ))}
      </div>

      {loading ? (
        <div className="p-4 rounded-2xl border border-line bg-surface text-ink-soft">Chargement…</div>
      ) : shown.length === 0 ? (
        <div className="p-4 rounded-2xl border border-line bg-surface text-ink-soft">Aucune facture pour ce filtre.</div>
      ) : (
        <ul className="space-y-2">
          {shown.map((i) => (
            <li key={i.id} className={`p-4 rounded-2xl border border-line bg-surface ${i.voided ? "opacity-60" : ""}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className={`font-bold text-ink ${i.voided ? "line-through" : ""}`}>{i.number} <span className="font-medium text-ink-soft">· {i.party}</span></p>
                  <p className="text-sm text-ink-soft">{i.date} · {KIND_LABELS[i.kind]} · {departmentLabel(i.department)} · saisie par {i.createdByName || "—"}</p>
                  {i.description && <p className="text-sm text-ink-soft">{i.description}</p>}
                  <p className="flex flex-wrap gap-1.5 mt-2">
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${i.auditStatus === "checked" ? "bg-emerald-500/15 text-emerald-500 border-emerald-600/30" : i.auditStatus === "to_justify" ? "bg-amber-500/15 text-amber-500 border-amber-600/30" : "text-ink-faint border-line"}`}>{AUDIT_LABELS[i.auditStatus]}</span>
                    {i.voided && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-surface-alt border border-line text-ink-soft">Annulée{i.voidReason ? ` : ${i.voidReason}` : ""}</span>}
                    {i.ledgerRef && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-surface-alt border border-line text-ink-soft">{i.ledgerRef}</span>}
                    {!i.fileUrl && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-500/10 text-red-500">Sans fichier</span>}
                  </p>
                  {i.auditNote && <p className="text-sm text-ink mt-2">Contrôle ({i.auditedBy || "—"}) : {i.auditNote}</p>}
                </div>
                <div className="text-right">
                  <p className="text-lg font-black tabular-nums text-ink">{money(i.amount, i.currency)}</p>
                  {i.vat !== undefined && <p className="text-xs text-ink-faint">dont TVA {money(i.vat, i.currency)}</p>}
                </div>
              </div>
              <div className="flex flex-wrap gap-2 mt-3 text-sm font-semibold">
                {i.fileUrl && <a href={i.fileUrl} target="_blank" rel="noopener noreferrer" className={ghost}>Ouvrir le fichier</a>}
                {canReview && !i.voided && (
                  <>
                    <button onClick={() => review(i, "checked")} className={ghost}>Marquer contrôlée</button>
                    <button onClick={() => review(i, "to_justify")} className={ghost}>À justifier</button>
                    {i.auditStatus !== "none" && <button onClick={() => review(i, "none")} className={ghost}>Retirer le contrôle</button>}
                  </>
                )}
                {canVoid && !i.voided && <button onClick={() => voidInvoice(i)} className="px-3 py-1.5 rounded-lg text-red-500 hover:text-red-400">Annuler</button>}
                {canVoid && i.voided && <button onClick={() => patch(i, { action: "restore" }, "Facture rétablie.")} className={ghost}>Rétablir</button>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
