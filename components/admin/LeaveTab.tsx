"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { auth } from "@/lib/firebase";
import { LEAVE_LABELS, LEAVE_STATUS_LABELS, type LeaveRequest, type LeaveStatus } from "@/lib/leave";
import { departmentLabel } from "@/lib/roles";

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

/** Leave requests of the whole company. Human resources decide; whoever only prepares can see. */
export default function LeaveTab({ canManage }: { canManage: boolean }) {
  const [list, setList] = useState<LeaveRequest[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<"pending" | "upcoming" | "all">("pending");
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const today = new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 10);

  const load = useCallback(async () => {
    try {
      setList((await call("/api/admin/leave")).requests || []);
    } catch (e: any) {
      setNotice({ ok: false, text: e.message });
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const decide = async (r: LeaveRequest, action: "approve" | "refuse") => {
    let note = "";
    if (action === "refuse") {
      note = window.prompt("Motif du refus (la personne le recevra par e-mail) :", "") || "";
      if (!note.trim()) return;
    }
    try {
      await call("/api/admin/leave", { method: "PATCH", body: JSON.stringify({ id: r.id, action, note }) });
      setNotice({ ok: true, text: action === "approve" ? `Congé accordé à ${r.name}.` : `Demande de ${r.name} refusée.` });
      await load();
    } catch (e: any) {
      setNotice({ ok: false, text: e.message });
    }
  };

  const absentToday = useMemo(() => list.filter((r) => r.status === "approved" && r.startDate <= today && r.endDate >= today), [list, today]);
  const shown = list.filter((r) => (filter === "pending" ? r.status === "pending" : filter === "upcoming" ? r.status === "approved" && r.endDate >= today : true));
  const pendingCount = list.filter((r) => r.status === "pending").length;

  return (
    <div className="space-y-5">
      <p className="text-sm text-ink-soft max-w-2xl">Les demandes de congé de tout le personnel. {canManage ? "Vous accordez ou vous refusez : la personne est prévenue par e-mail." : "Vous consultez les demandes ; la décision revient au directeur des ressources humaines."}</p>
      {notice && <div role={notice.ok ? "status" : "alert"} className={`rounded-xl border px-4 py-3 text-sm ${notice.ok ? "border-emerald-600/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "border-red-600/40 bg-red-500/10 text-ink"}`}>{notice.text}</div>}

      <div className="rounded-2xl border border-line bg-surface p-4">
        <p className="font-bold text-ink">Absents aujourd&apos;hui : {absentToday.length}</p>
        <p className="text-sm text-ink-soft mt-1">{absentToday.length ? absentToday.map((r) => `${r.name} (jusqu'au ${fr(r.endDate)})`).join(" · ") : "Tout le monde est présent."}</p>
      </div>

      <div className="flex flex-wrap gap-2">
        {([["pending", `À traiter (${pendingCount})`], ["upcoming", "Congés à venir"], ["all", "Toutes"]] as const).map(([id, label]) => (
          <button key={id} onClick={() => setFilter(id)} className={`px-4 min-h-[44px] rounded-xl border text-sm font-bold ${filter === id ? "bg-red-700 text-white border-red-700" : "border-line text-ink-soft hover:text-ink"}`}>{label}</button>
        ))}
      </div>

      {loading ? <div className="p-4 rounded-2xl border border-line bg-surface text-ink-soft">Chargement…</div> : shown.length === 0 ? <div className="p-6 rounded-2xl border border-line bg-surface text-ink-soft text-sm">Rien ici pour le moment.</div> : (
        <ul className="space-y-2">
          {shown.map((r) => (
            <li key={r.id} className="rounded-2xl border border-line bg-surface p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="font-bold text-ink">{r.name} <span className="font-normal text-ink-soft">· {r.jobTitle} · {departmentLabel(r.department)}</span></p>
                <p className="text-sm text-ink-soft">{LEAVE_LABELS[r.type]} · du {fr(r.startDate)} au {fr(r.endDate)} · {r.days} jour{r.days > 1 ? "s" : ""} ouvré{r.days > 1 ? "s" : ""}{r.reason ? ` · ${r.reason}` : ""}</p>
                {r.decidedByName && <p className="text-xs text-ink-faint mt-1">Traité par {r.decidedByName}{r.decisionNote ? ` · ${r.decisionNote}` : ""}</p>}
              </div>
              <div className="flex items-center gap-2">
                <span className={`text-xs font-bold px-2.5 py-1 rounded-full border ${TONE[r.status]}`}>{LEAVE_STATUS_LABELS[r.status]}</span>
                {canManage && r.status === "pending" && (
                  <>
                    <button onClick={() => decide(r, "approve")} className="px-3 min-h-[40px] rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold">Accorder</button>
                    <button onClick={() => decide(r, "refuse")} className="px-3 min-h-[40px] rounded-lg border border-red-600/50 text-red-500 text-sm font-bold">Refuser</button>
                  </>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
