"use client";

import { useEffect, useMemo, useState } from "react";
import { auth } from "@/lib/firebase";
import { DEPARTMENTS, ROLE_LABELS, departmentLabel, type StaffRole } from "@/lib/roles";
import { ID_STATUS_LABELS, type IdStatus } from "@/lib/staffProfile";
import { ENGAGEMENT_STATUS_LABELS, type EngagementStatus } from "@/lib/engagement";

interface Person {
  uid: string;
  name: string;
  email: string;
  role: StaffRole | "";
  department: string;
  jobTitle: string;
  matricule: string;
  active: boolean;
  photoUrl: string;
  phone: string;
  profileComplete: boolean;
  idStatus: IdStatus | "";
  onLeave: boolean;
  engagement: { id: string; status: EngagementStatus; contractType: string; startDate: string; endDate: string; number: string } | null;
}

const field = "w-full bg-surface-alt border border-line rounded-xl px-3 py-2.5 text-base text-ink placeholder:text-ink-faint focus:outline-none focus:border-red-600/60 min-h-[44px]";
const frDate = (s: string) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : "");
const daysUntil = (s: string) => Math.ceil((new Date(`${s}T12:00:00`).getTime() - Date.now()) / 86_400_000);

/** The personnel file of the company in one place: who works where, under which contract, with which state of file. */
export default function PersonnelTab() {
  const [people, setPeople] = useState<Person[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [q, setQ] = useState("");
  const [dept, setDept] = useState("all");
  const [view, setView] = useState<"all" | "leave" | "incomplete" | "ending" | "noaccount">("all");

  useEffect(() => {
    (async () => {
      try {
        const idToken = await auth.currentUser?.getIdToken();
        const r = await fetch("/api/hr/personnel", { headers: { Authorization: `Bearer ${idToken}` }, cache: "no-store" });
        const body = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(body.error || "Erreur serveur");
        setPeople(body.people || []);
      } catch (e: any) {
        setError(e.message);
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const ending = (p: Person) => p.engagement?.status === "signed" && p.engagement.endDate && daysUntil(p.engagement.endDate) <= 60 && daysUntil(p.engagement.endDate) >= 0;
  const stats = useMemo(
    () => ({
      active: people.filter((p) => p.active && p.engagement?.status === "signed").length,
      onLeave: people.filter((p) => p.onLeave).length,
      incomplete: people.filter((p) => p.uid && !p.profileComplete).length,
      ending: people.filter(ending).length,
      noAccount: people.filter((p) => !p.uid).length,
    }),
    [people]
  );
  const shown = people
    .filter((p) => dept === "all" || p.department === dept)
    .filter((p) => (view === "leave" ? p.onLeave : view === "incomplete" ? p.uid && !p.profileComplete : view === "ending" ? ending(p) : view === "noaccount" ? !p.uid : true))
    .filter((p) => !q.trim() || `${p.name} ${p.jobTitle} ${p.matricule}`.toLowerCase().includes(q.trim().toLowerCase()));

  const stat = (id: typeof view, label: string, n: number) => (
    <button key={id} onClick={() => setView(view === id ? "all" : id)} className={`text-left rounded-2xl border p-4 transition ${view === id ? "border-red-600 bg-red-500/10" : "border-line bg-surface hover:border-red-600/40"}`}>
      <p className="text-2xl font-black text-ink tabular-nums">{n}</p>
      <p className="text-sm text-ink-soft">{label}</p>
    </button>
  );

  return (
    <div className="space-y-5">
      <p className="text-sm text-ink-soft max-w-2xl">Tout le personnel de l&apos;entreprise, avec son poste, son matricule, son contrat et l&apos;état de son dossier. Les numéros de pièces d&apos;identité, leurs images et les salaires ne sont pas affichés ici.</p>
      {error && <div role="alert" className="rounded-xl border border-red-600/40 bg-red-500/10 px-4 py-3 text-sm text-ink">{error}</div>}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        {stat("all", "Effectif en poste", stats.active)}
        {stat("leave", "En congé aujourd'hui", stats.onLeave)}
        {stat("incomplete", "Dossiers incomplets", stats.incomplete)}
        {stat("ending", "Contrats finissant sous 60 jours", stats.ending)}
        {stat("noaccount", "Sans compte sur la plateforme", stats.noAccount)}
      </div>
      <div className="grid sm:grid-cols-2 gap-3">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher (nom, poste, matricule)…" className={field} />
        <select value={dept} onChange={(e) => setDept(e.target.value)} className={field} aria-label="Département">
          <option value="all">Tous les départements</option>
          {DEPARTMENTS.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
          <option value="direction">Direction Générale</option>
        </select>
      </div>

      {loading ? (
        <div className="p-4 rounded-2xl border border-line bg-surface text-ink-soft">Chargement…</div>
      ) : shown.length === 0 ? (
        <div className="p-6 rounded-2xl border border-line bg-surface text-ink-soft text-sm">Personne ne correspond à ce filtre.</div>
      ) : (
        <ul className="grid lg:grid-cols-2 gap-3">
          {shown.map((p) => (
            <li key={`${p.uid}-${p.name}`} className={`rounded-2xl border border-line bg-surface p-4 flex gap-4 ${p.active ? "" : "opacity-60"}`}>
              {p.photoUrl ? <img src={p.photoUrl} alt="" className="w-16 h-16 rounded-2xl object-cover border border-line shrink-0" /> : <span className="w-16 h-16 rounded-2xl bg-surface-alt border border-line flex items-center justify-center font-bold text-ink-soft shrink-0">{p.name.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("")}</span>}
              <div className="min-w-0 flex-1">
                <p className="font-bold text-ink">{p.name}{!p.active && <span className="text-sm text-red-500 font-semibold"> · désactivé</span>}</p>
                <p className="text-sm text-ink-soft">{p.jobTitle || (p.role ? ROLE_LABELS[p.role as StaffRole] : "—")} · {departmentLabel(p.department)}{p.matricule ? ` · ${p.matricule}` : ""}</p>
                <p className="text-xs text-ink-faint">{[p.email, p.phone].filter(Boolean).join(" · ")}</p>
                <p className="flex flex-wrap gap-1.5 mt-2">
                  {p.onLeave && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-600 border border-sky-600/30">En congé</span>}
                  {p.engagement ? (
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${p.engagement.status === "signed" ? "bg-emerald-500/10 text-emerald-600 border-emerald-600/30" : "bg-amber-500/10 text-amber-600 border-amber-600/30"}`}>{ENGAGEMENT_STATUS_LABELS[p.engagement.status]} · {p.engagement.contractType}</span>
                  ) : (
                    <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-red-500/10 text-red-500 border border-red-600/30">Pas d&apos;engagement</span>
                  )}
                  {ending(p) && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-600 border border-amber-600/30">Fin le {frDate(p.engagement!.endDate)}</span>}
                  {p.uid && !p.profileComplete && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-600 border border-amber-600/30">Dossier incomplet</span>}
                  {p.idStatus && p.idStatus !== "verified" && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-surface-alt text-ink-soft border border-line">{ID_STATUS_LABELS[p.idStatus]}</span>}
                  {!p.uid && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-surface-alt text-ink-soft border border-line">Sans compte</span>}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
