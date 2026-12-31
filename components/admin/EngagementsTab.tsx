"use client";

import PaymentDetails from "@/components/admin/PaymentDetails";
import { useCallback, useEffect, useMemo, useState } from "react";
import { auth } from "@/lib/firebase";
import {
  CONTRACT_TYPES, DOCUMENTS_RECEIVED, ENGAGEMENT_STATUS_LABELS, MARITAL_STATUS, PAYMENT_MODES, emptyEngagement, engagementHtml, engagementMissing,
  type Engagement, type EngagementStatus,
} from "@/lib/engagement";
import { DEPARTMENTS, departmentLabel } from "@/lib/roles";
import { ID_TYPES } from "@/lib/staffProfile";
import { SUGGESTED_JOB_TITLES } from "@/lib/jobTitles";
import { workCertificateHtml } from "@/lib/hrDocs";
import { salaryFor } from "@/lib/engagement";

const field = "w-full bg-surface-alt border border-line rounded-xl px-3 py-2.5 text-base text-ink placeholder:text-ink-faint focus:outline-none focus:border-red-600/60 min-h-[44px]";
const label = "block text-sm font-semibold text-ink-soft mb-1";
const ghost = "px-3 min-h-[40px] rounded-lg border border-line text-sm font-semibold text-ink-soft hover:text-ink hover:border-red-600/50";

async function api(url: string, init: RequestInit = {}) {
  const idToken = await auth.currentUser?.getIdToken();
  const response = await fetch(url, { ...init, headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}`, ...(init.headers || {}) }, cache: "no-store" });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Erreur serveur");
  return result;
}

const TONE: Record<EngagementStatus, string> = {
  draft: "bg-amber-500/15 text-amber-600 border-amber-600/30",
  signed: "bg-emerald-500/15 text-emerald-600 border-emerald-600/30",
  ended: "bg-surface-alt text-ink-faint border-line",
};

interface Person {
  uid: string;
  name: string;
  jobTitle: string;
  department: string;
}

/**
 * Engagement forms (hiring forms) of the staff: the administration and the Directeur Général fill them in, print them on
 * A4 for signature, record the signature, and end an engagement with a reason. A signed form is never rewritten.
 */
export default function EngagementsTab({ canManage = true }: { canManage?: boolean }) {
  const [items, setItems] = useState<Engagement[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [editing, setEditing] = useState<Partial<Engagement> | null>(null);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState<"all" | EngagementStatus>("all");

  const load = useCallback(async () => {
    try {
      setItems((await api("/api/admin/engagements")).engagements || []);
    } catch (e: any) {
      setNotice({ ok: false, text: e.message });
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const act = async (e: Engagement, body: object, ok: string) => {
    try {
      await api(`/api/admin/engagements/${e.id}`, { method: "PATCH", body: JSON.stringify(body) });
      setNotice({ ok: true, text: ok });
      await load();
    } catch (err: any) {
      setNotice({ ok: false, text: err.message });
    }
  };

  /** Opens the print window at once (browsers block it otherwise); the signature of whoever prints is added for the company when there is one. */
  const print = async (e: Engagement) => {
    const w = window.open("", "_blank");
    if (!w) {
      setNotice({ ok: false, text: "Autorisez l'ouverture de fenêtres pour imprimer." });
      return;
    }
    let signature: string | undefined;
    try {
      const idToken = await auth.currentUser?.getIdToken();
      const r = await fetch("/api/staff/signature", { headers: { Authorization: `Bearer ${idToken}` }, cache: "no-store" });
      if (r.ok) {
        const blob = await r.blob();
        signature = await new Promise<string>((res, rej) => {
          const fr = new FileReader();
          fr.onload = () => res(String(fr.result));
          fr.onerror = rej;
          fr.readAsDataURL(blob);
        });
      }
    } catch {
      // printed without the signature picture
    }
    w.document.write(engagementHtml(e, { origin: window.location.origin, signature }));
    w.document.close();
  };

  /** A change of the base salary from a given month, kept as history (the first salary on the form is never overwritten). */
  const raise = (e: Engagement) => {
    const next = new Date(Date.now() + 2 * 3600_000);
    next.setUTCMonth(next.getUTCMonth() + 1);
    const fromMonth = window.prompt("À partir de quel mois le nouveau salaire s'applique-t-il ? (AAAA-MM)", next.toISOString().slice(0, 7));
    if (!fromMonth) return;
    const amount = window.prompt(`Nouveau salaire de base mensuel (${e.salaryCurrency === "CDF" ? "FC" : "$"}) :`, "");
    if (!amount) return;
    const reason = window.prompt("Motif de l'avenant (augmentation, promotion, ajustement…) :", "") || "";
    act(e, { action: "raise", fromMonth, amount, currency: e.salaryCurrency, reason }, "Avenant de salaire enregistré.");
  };

  /** Issues a numbered work certificate (recorded and traced) and opens it for printing. Directors of human resources and the direction only. */
  const certificate = async (e: Engagement) => {
    const w = window.open("", "_blank");
    if (!w) {
      setNotice({ ok: false, text: "Autorisez l'ouverture de fenêtres pour imprimer." });
      return;
    }
    try {
      const r = await api(`/api/admin/engagements/${e.id}/certificate`, { method: "POST" });
      let signature: string | undefined;
      try {
        const idToken = await auth.currentUser?.getIdToken();
        const s = await fetch("/api/staff/signature", { headers: { Authorization: `Bearer ${idToken}` }, cache: "no-store" });
        if (s.ok) {
          const blob = await s.blob();
          signature = await new Promise<string>((res, rej) => {
            const fr = new FileReader();
            fr.onload = () => res(String(fr.result));
            fr.onerror = rej;
            fr.readAsDataURL(blob);
          });
        }
      } catch {
        // printed without the signature picture
      }
      w.document.write(workCertificateHtml(r.engagement, { origin: window.location.origin, number: r.number, issuedAt: r.issuedAt, signerName: r.signerName, signerTitle: r.signerTitle, signature }));
      w.document.close();
      setNotice({ ok: true, text: `Attestation ${r.number} délivrée.` });
    } catch (err: any) {
      w.close();
      setNotice({ ok: false, text: err.message });
    }
  };

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return items.filter((e) => (status === "all" || e.status === status) && (!needle || `${e.firstName} ${e.lastName} ${e.jobTitle} ${e.number}`.toLowerCase().includes(needle)));
  }, [items, q, status]);

  if (editing) {
    return <EngagementForm initial={editing} onCancel={() => setEditing(null)} onDone={async (text) => { setEditing(null); setNotice({ ok: true, text }); await load(); }} />;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-soft max-w-2xl">Formulaires d&apos;engagement du personnel : établissez, imprimez pour signature, puis enregistrez la signature. Ces données (contrat, rémunération) ne sont visibles que de l&apos;administration et du Directeur Général.</p>
        <button onClick={() => setEditing({ ...emptyEngagement() })} className="glow-accent bg-gradient-to-br from-red-600 to-red-900 text-white text-sm font-bold px-5 rounded-xl min-h-[44px]">+ Nouveau formulaire d&apos;engagement</button>
      </div>

      {notice && (
        <div role={notice.ok ? "status" : "alert"} className={`rounded-xl border px-4 py-3 text-sm flex justify-between gap-3 ${notice.ok ? "border-emerald-600/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "border-red-600/40 bg-red-500/10 text-ink"}`}>
          <span>{notice.text}</span>
          <button onClick={() => setNotice(null)} aria-label="Fermer">✕</button>
        </div>
      )}

      <div className="grid sm:grid-cols-3 gap-3">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher (nom, poste, n°)…" className={field} />
        <select value={status} onChange={(e) => setStatus(e.target.value as any)} className={field} aria-label="État">
          <option value="all">Tous les états</option>
          {(Object.keys(ENGAGEMENT_STATUS_LABELS) as EngagementStatus[]).map((s) => <option key={s} value={s}>{ENGAGEMENT_STATUS_LABELS[s]}</option>)}
        </select>
      </div>

      {loading ? (
        <div className="p-4 rounded-2xl border border-line bg-surface text-ink-soft">Chargement…</div>
      ) : shown.length === 0 ? (
        <div className="p-6 rounded-2xl border border-line bg-surface text-ink-soft text-sm">Aucun formulaire pour le moment.</div>
      ) : (
        <ul className="space-y-3">
          {shown.map((e) => (
            <li key={e.id} className="rounded-2xl border border-line bg-surface p-4 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-bold text-ink">{e.firstName} {e.lastName}</p>
                  <p className="text-sm text-ink-soft">{e.jobTitle} · {e.department === "direction" ? "Direction Générale" : departmentLabel(e.department)} · {e.contractType}</p>
                  <p className="mt-2 flex flex-wrap gap-1.5">
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${TONE[e.status]}`}>{ENGAGEMENT_STATUS_LABELS[e.status]}</span>
                    {e.number && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-surface-alt border border-line text-ink-soft">{e.number}</span>}
                  </p>
                  <p className="text-xs text-ink-faint mt-2">
                    {e.salaryAmount ? `Salaire de base : ${Number(salaryFor(e, new Date().toISOString().slice(0, 7)).amount).toLocaleString("fr-FR")} ${salaryFor(e, new Date().toISOString().slice(0, 7)).currency === "CDF" ? "FC" : "$"} par mois · ` : "Pas de salaire enregistré · "}Début le {e.startDate.slice(8, 10)}/{e.startDate.slice(5, 7)}/{e.startDate.slice(0, 4)}{e.signedAt ? ` · signé le ${e.signedAt.slice(8, 10)}/${e.signedAt.slice(5, 7)}/${e.signedAt.slice(0, 4)}` : ""}{e.endReason ? ` · terminé : ${e.endReason}` : ""}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => print(e)} className="px-3 min-h-[40px] rounded-lg bg-red-700 hover:bg-red-600 text-white text-sm font-bold">Imprimer</button>
                  {e.status === "draft" && <button onClick={() => setEditing(e)} className={ghost}>Modifier</button>}
                  {canManage && e.status === "signed" && <button onClick={() => raise(e)} className={ghost}>Avenant de salaire</button>}
                  {canManage && e.status !== "draft" && <button onClick={() => certificate(e)} className={ghost}>Attestation de travail</button>}
                  {canManage && e.status === "draft" && (
                    <button onClick={() => { const d = window.prompt("Date de signature (AAAA-MM-JJ) :", new Date().toISOString().slice(0, 10)); if (d) act(e, { action: "sign", signedAt: d }, "Signature enregistrée : l'engagement est en cours."); }} className="px-3 min-h-[40px] rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold">Enregistrer la signature</button>
                  )}
                  {canManage && e.status === "signed" && (
                    <button onClick={() => { const r = window.prompt("Motif de fin d'engagement (fin de contrat, démission, licenciement…) :", ""); if (r && r.trim()) act(e, { action: "end", reason: r }, "Engagement terminé."); }} className={ghost}>Mettre fin</button>
                  )}
                  {e.status === "draft" && <button onClick={() => { if (confirm("Supprimer ce brouillon ?")) act(e, { action: "delete" }, "Brouillon supprimé."); }} className="px-3 min-h-[40px] rounded-lg text-red-500 text-sm font-semibold">Supprimer</button>}
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function EngagementForm({ initial, onCancel, onDone }: { initial: Partial<Engagement>; onCancel: () => void; onDone: (text: string) => void }) {
  const [e, setE] = useState<Partial<Engagement>>({ ...emptyEngagement(), ...initial });
  const [people, setPeople] = useState<Person[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const editingId = initial.id;

  useEffect(() => {
    api("/api/staff/directory").then((r) => setPeople(r.people || [])).catch(() => {});
  }, []);

  const set = (k: keyof Engagement) => (ev: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setE((v) => ({ ...v, [k]: ev.target.value }));
  const toggleDoc = (d: string) => setE((v) => ({ ...v, documents: (v.documents || []).includes(d) ? (v.documents || []).filter((x) => x !== d) : [...(v.documents || []), d] }));

  /** Fills the form from a member of the team: name, post, department, and (for the administration) the personal file. */
  const prefill = async (uid: string) => {
    const p = people.find((x) => x.uid === uid);
    if (!p) return;
    const parts = p.name.trim().split(/\s+/);
    setE((v) => ({ ...v, staffUid: p.uid, firstName: parts[0] || "", lastName: (parts[1] || "").toUpperCase(), middleName: parts.slice(2).join(" ").toUpperCase(), jobTitle: p.jobTitle || v.jobTitle, department: p.department || v.department }));
    try {
      const r = (await api(`/api/admin/staff/${uid}/profile`)).profile || {};
      setE((v) => ({ ...v, phone: r.phone || v.phone, dateOfBirth: r.dateOfBirth || v.dateOfBirth, address: r.address || v.address, idType: r.idType || v.idType, idNumber: r.idNumber || v.idNumber }));
    } catch {
      // only the administration can read the personal file: the rest stays to be typed
    }
  };

  const missing = engagementMissing(e);
  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      if (editingId) {
        await api(`/api/admin/engagements/${editingId}`, { method: "PATCH", body: JSON.stringify({ action: "update", ...e }) });
        onDone("Formulaire corrigé.");
      } else {
        const r = await api("/api/admin/engagements", { method: "POST", body: JSON.stringify(e) });
        onDone(`Formulaire ${r.engagement.number} enregistré en brouillon. Imprimez-le pour la signature.`);
      }
    } catch (err: any) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const text = (k: keyof Engagement, name: string, extra: { type?: string; placeholder?: string; list?: string } = {}) => (
    <div><label className={label}>{name}</label><input type={extra.type || "text"} list={extra.list} placeholder={extra.placeholder} value={String(e[k] ?? "")} onChange={set(k)} className={field} /></div>
  );
  const select = (k: keyof Engagement, name: string, options: readonly string[], blank = "—") => (
    <div><label className={label}>{name}</label>
      <select value={String(e[k] ?? "")} onChange={set(k)} className={field}><option value="">{blank}</option>{options.map((o) => <option key={o} value={o}>{o}</option>)}</select></div>
  );
  const card = "rounded-2xl border border-line bg-surface p-5 shadow-sm space-y-4";

  return (
    <div className="space-y-5 max-w-4xl">
      <button onClick={onCancel} className={ghost}>← Retour aux formulaires</button>
      <h3 className="text-lg font-black text-ink">{editingId ? `Modifier ${initial.number}` : "Nouveau formulaire d'engagement"}</h3>

      {people.length > 0 && (
        <section className={card}>
          <label className={label}>Remplir avec une personne de l&apos;équipe (facultatif)</label>
          <select value={e.staffUid || ""} onChange={(ev) => prefill(ev.target.value)} className={field}>
            <option value="">— Saisir à la main —</option>
            {people.map((p) => <option key={p.uid} value={p.uid}>{p.name}{p.jobTitle ? ` · ${p.jobTitle}` : ""}</option>)}
          </select>
        </section>
      )}

      <section className={card}>
        <h4 className="font-bold text-ink">1. Identité de l&apos;agent</h4>
        <div className="grid sm:grid-cols-3 gap-3">{text("lastName", "Nom")}{text("middleName", "Postnom")}{text("firstName", "Prénom")}</div>
        <div className="grid sm:grid-cols-3 gap-3">
          <div><label className={label}>Sexe</label><select value={e.gender || ""} onChange={set("gender")} className={field}><option value="">—</option><option value="M">Masculin</option><option value="F">Féminin</option></select></div>
          {text("dateOfBirth", "Date de naissance", { type: "date" })}{text("placeOfBirth", "Lieu de naissance")}
        </div>
        <div className="grid sm:grid-cols-3 gap-3">{text("nationality", "Nationalité")}{select("maritalStatus", "État civil", MARITAL_STATUS)}{text("phone", "Téléphone", { placeholder: "+243 …" })}</div>
        <div className="grid sm:grid-cols-2 gap-3">{text("address", "Adresse de résidence")}{text("email", "E-mail", { type: "email" })}</div>
        <div className="grid sm:grid-cols-2 gap-3">{select("idType", "Pièce d'identité", ID_TYPES)}{text("idNumber", "Numéro de la pièce")}</div>
      </section>

      <section className={card}>
        <h4 className="font-bold text-ink">2. Poste et conditions</h4>
        <div className="grid sm:grid-cols-2 gap-3">
          {text("jobTitle", "Poste occupé", { list: "eng-titles" })}
          <datalist id="eng-titles">{SUGGESTED_JOB_TITLES.map((t) => <option key={t} value={t} />)}</datalist>
          <div><label className={label}>Département</label><select value={e.department || "academia"} onChange={set("department")} className={field}>{DEPARTMENTS.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}<option value="direction">Direction Générale</option></select></div>
          {text("supervisor", "Supérieur hiérarchique")}{text("workplace", "Lieu de travail")}
          {select("contractType", "Type de contrat", CONTRACT_TYPES)}{text("probationMonths", "Période d'essai (mois)", { placeholder: "ex. 3" })}
          {text("startDate", "Date de début", { type: "date" })}{text("endDate", "Date de fin (contrat à durée déterminée)", { type: "date" })}
        </div>
        {text("schedule", "Horaires de travail")}
      </section>

      <section className={card}>
        <h4 className="font-bold text-ink">3. Rémunération</h4>
        <div className="grid sm:grid-cols-3 gap-3">
          <div><label className={label}>Montant mensuel</label><input inputMode="decimal" value={e.salaryAmount || ""} onChange={set("salaryAmount")} className={field} /></div>
          <div><label className={label}>Devise</label><select value={e.salaryCurrency || "USD"} onChange={set("salaryCurrency")} className={field}><option value="USD">$ USD</option><option value="CDF">FC CDF</option></select></div>
          {select("paymentMode", "Mode de paiement", PAYMENT_MODES)}
        </div>
        <PaymentDetails mode={String(e.paymentMode || "")} values={e as Record<string, string>} onChange={(k, v) => setE((x) => ({ ...x, [k]: v }))} />
        {text("benefits", "Autres avantages (facultatif)")}
      </section>

      <section className={card}>
        <h4 className="font-bold text-ink">4. Pièces remises par l&apos;agent</h4>
        <div className="grid sm:grid-cols-2 gap-2">
          {DOCUMENTS_RECEIVED.map((d) => (
            <label key={d} className="flex items-center gap-2 text-sm text-ink min-h-[40px]"><input type="checkbox" checked={(e.documents || []).includes(d)} onChange={() => toggleDoc(d)} /> {d}</label>
          ))}
        </div>
        <div><label className={label}>Clauses particulières (facultatif)</label><textarea rows={3} value={e.particularClauses || ""} onChange={set("particularClauses")} maxLength={1200} className={field} /></div>
      </section>

      {error && <div role="alert" className="rounded-xl border border-red-600/40 bg-red-500/10 px-3 py-2 text-sm text-ink">{error}</div>}
      {missing.length > 0 && <p className="text-sm text-amber-600">Il manque : {missing.join(" · ")}.</p>}
      <div className="flex gap-2">
        <button onClick={submit} disabled={busy || missing.length > 0} className="glow-accent bg-gradient-to-br from-red-600 to-red-900 disabled:opacity-50 text-white text-sm font-bold px-6 rounded-xl min-h-[48px]">{busy ? "Enregistrement…" : editingId ? "Enregistrer les corrections" : "Enregistrer le formulaire"}</button>
        <button onClick={onCancel} className={ghost}>Annuler</button>
      </div>
    </div>
  );
}
