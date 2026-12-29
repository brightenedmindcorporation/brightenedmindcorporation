"use client";

import { useEffect, useMemo, useState } from "react";
import { auth } from "@/lib/firebase";
import { DEPARTMENTS, ROLE_LABELS, departmentLabel, type StaffRole } from "@/lib/roles";

interface Entry {
  id: string;
  at: string;
  actorUid: string;
  actorName: string;
  actorRole: StaffRole;
  actorTitle?: string;
  department: string | null;
  action: string;
  summary: string;
  amount?: { value: number; currency: string };
}

const field = "bg-surface-alt border border-line rounded-xl px-3 py-2.5 text-base text-ink focus:outline-none focus:border-red-600/60 min-h-[44px]";

const when = (iso: string) => {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? iso : d.toLocaleString("fr-FR", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
};

const cell = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
function exportTrail(rows: Entry[]) {
  const head = ["Date et heure", "Personne", "Rôle", "Département", "Action", "Détail", "Montant", "Devise"];
  const lines = rows.map((e) => [e.at, e.actorName, e.actorTitle || ROLE_LABELS[e.actorRole] || e.actorRole, e.department ? departmentLabel(e.department) : "", e.action, e.summary, e.amount?.value ?? "", e.amount?.currency ?? ""]);
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\ufeff" + [head, ...lines].map((r) => r.map(cell).join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
  a.download = `tracabilite-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

/** Who did what, when. Each person sees only what their role allows (the server decides). */
export default function TrailTab({ role }: { role: StaffRole }) {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [department, setDepartment] = useState("all");
  const [actor, setActor] = useState("all");
  const [q, setQ] = useState("");

  const load = async () => {
    setLoading(true);
    setError("");
    try {
      const idToken = await auth.currentUser?.getIdToken();
      const response = await fetch("/api/staff/trail?limit=500", { headers: { Authorization: `Bearer ${idToken}` } });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Erreur serveur");
      setEntries(result.entries || []);
    } catch (e: any) {
      setError(e.message || "Impossible de charger la traçabilité.");
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    load();
  }, []);

  const actors = useMemo(() => {
    const map = new Map<string, string>();
    entries.forEach((e) => map.set(e.actorUid, e.actorName));
    return [...map.entries()].sort((a, b) => a[1].localeCompare(b[1]));
  }, [entries]);

  const shown = entries
    .filter((e) => department === "all" || e.department === department)
    .filter((e) => actor === "all" || e.actorUid === actor)
    .filter((e) => !q.trim() || `${e.summary} ${e.actorName}`.toLowerCase().includes(q.trim().toLowerCase()));

  const wide = role === "dg" || role === "general" || role === "auditor";
  const intro =
    role === "agent"
      ? "Voici l'historique de tout ce que vous avez fait sur la plateforme."
      : role === "director"
        ? "Voici l'historique de toutes les actions de votre département."
        : "Voici l'historique de toutes les actions de tous les départements. Rien ne peut être modifié ni effacé ici.";

  return (
    <div className="space-y-5">
      <p className="text-sm text-ink-soft max-w-2xl">{intro}</p>

      <div className="grid sm:grid-cols-3 gap-3">
        {wide && (
          <select value={department} onChange={(e) => setDepartment(e.target.value)} className={field}>
            <option value="all">Tous les départements</option>
            {DEPARTMENTS.map((d) => (
              <option key={d.id} value={d.id}>{d.label}</option>
            ))}
          </select>
        )}
        {role !== "agent" && (
          <select value={actor} onChange={(e) => setActor(e.target.value)} className={field}>
            <option value="all">Toutes les personnes</option>
            {actors.map(([uid, name]) => (
              <option key={uid} value={uid}>{name}</option>
            ))}
          </select>
        )}
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher…" className={field} />
      </div>

      {error && <div className="p-4 rounded-2xl border border-red-600/40 bg-red-500/10 text-sm text-ink">{error}</div>}

      {loading ? (
        <div className="p-4 rounded-2xl border border-line bg-surface text-ink-soft">Chargement…</div>
      ) : shown.length === 0 ? (
        <div className="p-4 rounded-2xl border border-line bg-surface text-ink-soft">Aucune action enregistrée pour ce filtre.</div>
      ) : (
        <ul className="space-y-2">
          {shown.map((e) => (
            <li key={e.id} className="p-4 rounded-2xl border border-line bg-surface">
              <p className="text-ink">
                <span className="font-bold">{e.actorName}</span> <span className="text-ink-faint text-sm">({e.actorTitle || ROLE_LABELS[e.actorRole] || e.actorRole}{e.department ? ` · ${departmentLabel(e.department)}` : ""})</span>
              </p>
              <p className="text-sm text-ink-soft mt-0.5">{e.summary}</p>
              <p className="text-xs text-ink-faint mt-1">{when(e.at)}</p>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <button onClick={load} className="px-3 py-1.5 rounded-lg border border-line text-sm font-semibold text-ink-soft hover:text-ink hover:border-red-600/50">
          Actualiser
        </button>
        <button onClick={() => exportTrail(shown)} disabled={shown.length === 0} className="px-3 py-1.5 rounded-lg border border-line text-sm font-semibold text-ink-soft hover:text-ink hover:border-red-600/50 disabled:opacity-50">
          Exporter (Excel)
        </button>
      </div>
    </div>
  );
}
