"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { auth } from "@/lib/firebase";
import { LEAVE_LABELS, LEAVE_STATUS_LABELS, workingDays, type LeaveRequest, type LeaveStatus, type LeaveType } from "@/lib/leave";

const field = "w-full bg-surface-alt border border-line rounded-xl px-3 py-2.5 text-base text-ink placeholder:text-ink-faint focus:outline-none focus:border-red-600/60 min-h-[44px]";
const TONE: Record<LeaveStatus, string> = {
  pending: "bg-amber-500/15 text-amber-600 border-amber-600/30",
  approved: "bg-emerald-500/15 text-emerald-600 border-emerald-600/30",
  refused: "bg-red-500/15 text-red-500 border-red-600/30",
  cancelled: "bg-surface-alt text-ink-faint border-line",
};
const fr = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;

async function call(url: string, init: RequestInit = {}) {
  const idToken = await auth.currentUser?.getIdToken();
  const r = await fetch(url, { ...init, headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}`, ...(init.headers || {}) }, cache: "no-store" });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || "Erreur serveur");
  return body;
}

/** My leave: I ask, the human resources decide, I am told. */
export default function MyLeave() {
  const [list, setList] = useState<LeaveRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [type, setType] = useState<LeaveType>("annual");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const days = useMemo(() => workingDays(start, end), [start, end]);

  const load = useCallback(async () => {
    try {
      setList((await call("/api/staff/leave")).requests || []);
    } catch (e: any) {
      setNotice({ ok: false, text: e.message });
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const submit = async () => {
    setBusy(true);
    setNotice(null);
    try {
      await call("/api/staff/leave", { method: "POST", body: JSON.stringify({ type, startDate: start, endDate: end, reason }) });
      setNotice({ ok: true, text: "Demande envoyée aux ressources humaines. Vous serez prévenu de la décision par e-mail." });
      setStart(""); setEnd(""); setReason("");
      await load();
    } catch (e: any) {
      setNotice({ ok: false, text: e.message });
    } finally {
      setBusy(false);
    }
  };
  const cancel = async (id: string) => {
    if (!confirm("Annuler cette demande ?")) return;
    try {
      await call("/api/staff/leave", { method: "PATCH", body: JSON.stringify({ id }) });
      await load();
    } catch (e: any) {
      setNotice({ ok: false, text: e.message });
    }
  };

  return (
    <div className="space-y-6 max-w-3xl">
      <section className="rounded-2xl border border-line bg-surface p-5 shadow-sm space-y-4">
        <h3 className="font-bold text-ink">Demander un congé</h3>
        <div className="grid sm:grid-cols-3 gap-3">
          <div><label className="block text-sm font-semibold text-ink-soft mb-1">Type</label><select value={type} onChange={(e) => setType(e.target.value as LeaveType)} className={field}>{(Object.keys(LEAVE_LABELS) as LeaveType[]).map((t) => <option key={t} value={t}>{LEAVE_LABELS[t]}</option>)}</select></div>
          <div><label className="block text-sm font-semibold text-ink-soft mb-1">Du</label><input type="date" value={start} onChange={(e) => { setStart(e.target.value); if (!end || end < e.target.value) setEnd(e.target.value); }} className={field} /></div>
          <div><label className="block text-sm font-semibold text-ink-soft mb-1">Au (inclus)</label><input type="date" value={end} min={start} onChange={(e) => setEnd(e.target.value)} className={field} /></div>
        </div>
        <div><label className="block text-sm font-semibold text-ink-soft mb-1">Motif (facultatif)</label><input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} className={field} /></div>
        {start && end && <p className="text-sm text-ink-soft">{days > 0 ? <><b className="text-ink">{days}</b> jour{days > 1 ? "s" : ""} ouvré{days > 1 ? "s" : ""} (du lundi au vendredi ; les jours fériés ne sont pas retirés).</> : "Cette période ne contient aucun jour ouvré."}</p>}
        {notice && <p role={notice.ok ? "status" : "alert"} className={`text-sm ${notice.ok ? "text-emerald-600" : "text-red-500"}`}>{notice.text}</p>}
        <button onClick={submit} disabled={busy || !start || !end || days === 0} className="glow-accent bg-gradient-to-br from-red-600 to-red-900 disabled:opacity-50 text-white text-sm font-bold px-6 rounded-xl min-h-[48px]">{busy ? "Envoi…" : "Envoyer la demande"}</button>
      </section>

      <section className="space-y-2">
        <h3 className="font-bold text-ink">Mes demandes</h3>
        {loading ? <div className="p-4 rounded-2xl border border-line bg-surface text-ink-soft">Chargement…</div> : list.length === 0 ? <div className="p-6 rounded-2xl border border-line bg-surface text-ink-soft text-sm">Aucune demande pour le moment.</div> : (
          <ul className="space-y-2">
            {list.map((r) => (
              <li key={r.id} className="rounded-2xl border border-line bg-surface p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="font-bold text-ink">{LEAVE_LABELS[r.type]} · {r.days} jour{r.days > 1 ? "s" : ""}</p>
                  <p className="text-sm text-ink-soft">Du {fr(r.startDate)} au {fr(r.endDate)}{r.reason ? ` · ${r.reason}` : ""}</p>
                  {r.decisionNote && <p className="text-sm text-ink mt-1">{r.status === "refused" ? "Motif du refus : " : "Remarque : "}{r.decisionNote}</p>}
                </div>
                <div className="flex items-center gap-3">
                  <span className={`text-xs font-bold px-2.5 py-1 rounded-full border ${TONE[r.status]}`}>{LEAVE_STATUS_LABELS[r.status]}</span>
                  {r.status === "pending" && <button onClick={() => cancel(r.id)} className="px-3 min-h-[40px] rounded-lg border border-line text-sm font-semibold text-ink-soft hover:text-ink">Annuler</button>}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
