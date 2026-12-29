"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AlertTriangle, ArrowDownRight, ArrowRight, ArrowUpRight, CheckCircle2, Clock, FileText, GraduationCap, History, IdCard, Receipt, ShieldCheck, Users, Wallet } from "lucide-react";
import { auth } from "@/lib/firebase";
import { ROLE_LABELS, type StaffRole } from "@/lib/roles";
import { monthLabel } from "@/lib/payroll";
import ClockCard from "@/components/staff/ClockCard";
import type { Money } from "@/lib/reports";
import type { ServiceCard } from "@/lib/serviceCard";
import ServiceCardView from "@/components/staff/ServiceCardView";
import { workspaceTheme } from "@/components/staff/theme";

export interface Overview {
  today: { income: Money; expense: Money };
  month: { income: Money; expense: Money; operations: number; students: number; actions: number };
  series: { date: string; income: number; expense: number }[];
  hasCdf: boolean;
  attention: { pendingApprovals: number; invoicesNoFile: number; invoicesToJustify: number; invoicesUnchecked: number };
  recent: { id: string; at: string; actorName: string; summary: string; action: string }[];
  team: { uid: string; name: string; role: string; actions: number; lastAt: string }[];
  myCard?: ServiceCard | null;
  latestPayslip?: { id: string; month: string; paidAt: string } | null;
  hr?: { headcount: number; onLeaveToday: number; pendingLeave: number; incompleteFiles: number; idToVerify: number; draftEngagements: number; endingSoon: { name: string; endDate: string }[]; payroll: { month: string; status: "none" | "draft" | "validated" | "paid" } } | null;
}

const usd = (n: number) => `${n.toLocaleString("fr-FR", { maximumFractionDigits: 2 })} $`;
const cdf = (n: number) => `${n.toLocaleString("fr-FR", { maximumFractionDigits: 0 })} FC`;
const moneyParts = (m: Money) => [m.USD ? usd(m.USD) : "", m.CDF ? cdf(m.CDF) : ""].filter(Boolean);

const when = (iso: string) => {
  const d = new Date(iso);
  const diff = Date.now() - d.getTime();
  if (diff < 60_000) return "à l'instant";
  if (diff < 3_600_000) return `il y a ${Math.floor(diff / 60_000)} min`;
  if (diff < 86_400_000) return `il y a ${Math.floor(diff / 3_600_000)} h`;
  return d.toLocaleDateString("fr-FR", { day: "numeric", month: "short" }) + " " + d.toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
};

const dotColor = (action: string) =>
  action.startsWith("money.income") || action.startsWith("student.") || action === "expense.approve" ? "#10b981"
  : action.startsWith("money.expense") || action.startsWith("money.withdrawal") || action === "expense.refuse" || action.endsWith(".void") || action.endsWith(".delete") ? "#ef4444"
  : action.startsWith("invoice") ? "#6366f1"
  : "#94a3b8";

function Card({ title, icon, children, className = "" }: { title?: string; icon?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-line bg-surface shadow-sm ${className}`}>
      {title && (
        <header className="flex items-center gap-2 px-5 pt-4 pb-1">
          {icon}
          <h2 className="text-sm font-bold uppercase tracking-wider text-ink-soft">{title}</h2>
        </header>
      )}
      <div className="p-5 pt-3">{children}</div>
    </section>
  );
}

function Kpi({ label, value, sub, tone, icon }: { label: string; value: ReactNode; sub?: string; tone: "in" | "out" | "neutral"; icon: ReactNode }) {
  const ring = tone === "in" ? "bg-emerald-500/12 text-emerald-600 dark:text-emerald-400" : tone === "out" ? "bg-red-500/12 text-red-600 dark:text-red-400" : "bg-surface-alt text-ink-soft";
  return (
    <div className="rounded-2xl border border-line bg-surface p-5 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm font-semibold text-ink-soft">{label}</p>
        <span className={`w-9 h-9 rounded-xl flex items-center justify-center ${ring}`}>{icon}</span>
      </div>
      <div className="mt-3 text-[28px] leading-none font-black tracking-tight text-ink tabular-nums">{value}</div>
      {sub && <p className="mt-2 text-xs text-ink-faint">{sub}</p>}
    </div>
  );
}

const Amount = ({ m }: { m: Money }) => {
  const parts = moneyParts(m);
  return parts.length ? <>{parts.map((p, i) => <span key={i} className={i ? "block text-base font-bold text-ink-soft mt-1" : ""}>{p}</span>)}</> : <span className="text-ink-faint">0 $</span>;
};

/** Two bars per day, in dollars. Pure SVG: nothing to load. */
function Chart({ series, accent }: { series: Overview["series"]; accent: string }) {
  const max = Math.max(1, ...series.flatMap((d) => [d.income, d.expense]));
  const W = 700, H = 190, pad = 26, bw = 14, gap = (W - pad * 2) / series.length;
  return (
    <svg viewBox={`0 0 ${W} ${H + 26}`} className="w-full h-auto" role="img" aria-label="Entrées et sorties des 14 derniers jours, en dollars">
      {[0.25, 0.5, 0.75, 1].map((f) => (
        <line key={f} x1={pad} x2={W - pad} y1={H - H * f} y2={H - H * f} stroke="currentColor" className="text-line" strokeWidth="1" strokeDasharray="3 5" />
      ))}
      <line x1={pad} x2={W - pad} y1={H} y2={H} stroke="currentColor" className="text-line" strokeWidth="1.5" />
      {series.map((d, i) => {
        const x = pad + i * gap + gap / 2;
        const hi = (d.income / max) * (H - 12);
        const ho = (d.expense / max) * (H - 12);
        const day = Number(d.date.slice(8, 10));
        return (
          <g key={d.date}>
            <title>{`${d.date} — Entrées ${usd(d.income)} · Sorties ${usd(d.expense)}`}</title>
            <rect x={x - bw - 1} y={H - hi} width={bw} height={Math.max(hi, d.income ? 2 : 0)} rx="3" fill="#10b981" />
            <rect x={x + 1} y={H - ho} width={bw} height={Math.max(ho, d.expense ? 2 : 0)} rx="3" fill={accent} opacity="0.9" />
            <text x={x} y={H + 17} textAnchor="middle" fontSize="11" className="fill-current text-ink-faint">{day}</text>
          </g>
        );
      })}
    </svg>
  );
}

/** The first page of a workspace: where things stand, what needs doing, what just happened. */
export default function StaffHome({ role, department, name, title, onGo, previewData }: { role: StaffRole; department: string | null; name: string; title?: string; onGo: (section: string) => void; /** Sample numbers for the local preview page only. */ previewData?: Overview }) {
  const theme = workspaceTheme(role, department);
  const Icon = theme.icon;
  const [data, setData] = useState<Overview | null>(previewData ?? null);
  const [error, setError] = useState("");

  useEffect(() => {
    if (previewData) return;
    let alive = true;
    (async () => {
      try {
        const idToken = await auth.currentUser?.getIdToken();
        const response = await fetch("/api/staff/overview", { headers: { Authorization: `Bearer ${idToken}` }, cache: "no-store" });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || "Erreur serveur");
        if (alive) setData(result.overview);
      } catch (e: any) {
        if (alive) setError(e.message || "Impossible de charger le tableau de bord.");
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const first = name.split(/\s+/)[0] || name;
  const hour = new Date().getHours();
  const hello = hour < 12 ? "Bonjour" : hour < 18 ? "Bon après-midi" : "Bonsoir";
  const scope = role === "agent" ? "votre travail" : role === "director" ? "votre département" : "toute l'entreprise";

  const todo = useMemo(() => {
    if (!data) return [];
    const a = data.attention;
    const list: { text: string; section: string; tone: "warn" | "info" }[] = [];
    if (a.pendingApprovals) list.push({ text: `${a.pendingApprovals} dépense${a.pendingApprovals > 1 ? "s" : ""} en attente d'approbation du DG`, section: "payments", tone: "warn" });
    if (a.invoicesToJustify) list.push({ text: `${a.invoicesToJustify} facture${a.invoicesToJustify > 1 ? "s" : ""} à justifier (demande du cabinet d'audit)`, section: "invoices", tone: "warn" });
    if (a.invoicesNoFile && role !== "auditor") list.push({ text: `${a.invoicesNoFile} facture${a.invoicesNoFile > 1 ? "s" : ""} sans fichier joint`, section: "invoices", tone: "info" });
    if (a.invoicesUnchecked && role === "auditor") list.push({ text: `${a.invoicesUnchecked} facture${a.invoicesUnchecked > 1 ? "s" : ""} pas encore contrôlée${a.invoicesUnchecked > 1 ? "s" : ""}`, section: "invoices", tone: "info" });
    return list;
  }, [data, role]);

  const actions: { label: string; hint: string; section: string; icon: ReactNode }[] =
    department === "rh"
      ? [
          { label: "Gérer le personnel", hint: "Postes, contrats, dossiers", section: "personnel", icon: <Users size={18} /> },
          { label: "Préparer la paie", hint: "Fiches du mois à ajuster", section: "payroll", icon: <Wallet size={18} /> },
          { label: "Traiter les congés", hint: "Demandes en attente", section: "leave", icon: <Clock size={18} /> },
          { label: "Formulaires d'engagement", hint: "Nouvel agent, signature, attestation", section: "engagements", icon: <FileText size={18} /> },
        ]
      : role === "auditor"
      ? [
          { label: "Contrôler les factures", hint: "Marquer contrôlée ou à justifier", section: "invoices", icon: <FileText size={18} /> },
          { label: "Consulter les finances", hint: "Journal en lecture seule", section: "payments", icon: <Wallet size={18} /> },
          { label: "Parcourir la traçabilité", hint: "Qui a fait quoi, quand", section: "trail", icon: <History size={18} /> },
        ]
      : [
          { label: "Enregistrer une opération", hint: "Paiement reçu, dépense, retrait", section: "payments", icon: <Receipt size={18} /> },
          ...(role === "general" || department === "academia" ? [{ label: "Inscrire un étudiant", hint: "Compte, inscription et e-mail", section: "students", icon: <GraduationCap size={18} /> }] : []),
          { label: "Enregistrer une facture", hint: "Avec son fichier PDF ou photo", section: "invoices", icon: <FileText size={18} /> },
          { label: "Voir mes rapports", hint: "Jour, semaine, mois", section: "reports", icon: <ShieldCheck size={18} /> },
        ];

  return (
    <div className="py-2 max-w-[1400px] mx-auto space-y-6">
      {/* Welcome */}
      <section className="relative overflow-hidden rounded-3xl text-white p-6 sm:p-8" style={{ background: `linear-gradient(120deg, ${theme.from}, ${theme.to})` }}>
        <Icon aria-hidden size={190} className="absolute -right-6 -bottom-8 opacity-[0.12]" strokeWidth={1.2} />
        <p className="text-sm font-semibold text-white/75">{theme.label} · {title?.trim() || ROLE_LABELS[role]}</p>
        <h2 className="mt-1 text-2xl sm:text-3xl font-black tracking-tight">{hello}, {first}</h2>
        <p className="mt-2 max-w-xl text-sm sm:text-base text-white/80">
          Voici l&apos;état de {scope}. Tout ce que vous faites ici est enregistré, pour la sécurité de chacun.
        </p>
      </section>

      {role !== "auditor" && !previewData && <ClockCard />}

      {error && <div role="alert" className="rounded-2xl border border-red-600/40 bg-red-500/10 px-4 py-3 text-sm text-ink">{error}</div>}

      {/* Figures */}
      {!data && !error ? (
        <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4 animate-pulse">
          {[0, 1, 2, 3].map((i) => <div key={i} className="h-[132px] rounded-2xl bg-surface-alt border border-line" />)}
        </div>
      ) : data ? (
        <>
          {data.hr && (
            <div className="space-y-4">
              <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
                <button onClick={() => onGo("personnel")} className="text-left"><Kpi label="Effectif en poste" tone="neutral" icon={<Users size={18} />} value={data.hr.headcount} sub={`${data.hr.onLeaveToday} en congé aujourd'hui`} /></button>
                <button onClick={() => onGo("leave")} className="text-left"><Kpi label="Demandes de congé à traiter" tone={data.hr.pendingLeave ? "out" : "neutral"} icon={<Clock size={18} />} value={data.hr.pendingLeave} sub="Cliquez pour les voir" /></button>
                <button onClick={() => onGo("personnel")} className="text-left"><Kpi label="Dossiers incomplets" tone={data.hr.incompleteFiles ? "out" : "neutral"} icon={<FileText size={18} />} value={data.hr.incompleteFiles} sub={`${data.hr.idToVerify} pièce(s) d'identité à vérifier`} /></button>
                <button onClick={() => onGo("payroll")} className="text-left"><Kpi label={`Paie de ${monthLabel(data.hr.payroll.month)}`} tone="neutral" icon={<Wallet size={18} />} value={<span className="text-[22px]">{{ none: "À préparer", draft: "En préparation", validated: "Validée", paid: "Payée" }[data.hr.payroll.status]}</span>} sub={`${data.hr.draftEngagements} engagement(s) en brouillon`} /></button>
              </div>
              {data.hr.endingSoon.length > 0 && (
                <Card title="Contrats qui se terminent bientôt" icon={<AlertTriangle size={16} className="text-amber-500" />}>
                  <ul className="grid sm:grid-cols-2 gap-2">
                    {data.hr.endingSoon.map((c) => (
                      <li key={`${c.name}-${c.endDate}`} className="flex items-center justify-between rounded-xl border border-line bg-surface-alt px-3 py-2 text-sm"><span className="font-semibold text-ink">{c.name}</span><span className="text-ink-soft">le {c.endDate.slice(8, 10)}/{c.endDate.slice(5, 7)}/{c.endDate.slice(0, 4)}</span></li>
                    ))}
                  </ul>
                </Card>
              )}
            </div>
          )}

          <div className="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <Kpi label="Entrées aujourd'hui" tone="in" icon={<ArrowUpRight size={18} />} value={<Amount m={data.today.income} />} sub="Argent reçu depuis ce matin" />
            <Kpi label="Sorties aujourd'hui" tone="out" icon={<ArrowDownRight size={18} />} value={<Amount m={data.today.expense} />} sub="Dépenses et retraits validés" />
            <Kpi label="Entrées du mois" tone="in" icon={<Wallet size={18} />} value={<Amount m={data.month.income} />} sub={`${data.month.operations} opération${data.month.operations > 1 ? "s" : ""} ce mois`} />
            {role === "auditor" ? (
              <Kpi label="Factures à contrôler" tone="neutral" icon={<FileText size={18} />} value={data.attention.invoicesUnchecked} sub="Pas encore contrôlées" />
            ) : role === "general" || department === "academia" ? (
              <Kpi label="Inscriptions du mois" tone="neutral" icon={<Users size={18} />} value={data.month.students} sub="Étudiants enregistrés ce mois" />
            ) : (
              <Kpi label="Actions du mois" tone="neutral" icon={<History size={18} />} value={data.month.actions} sub="Enregistrées dans la traçabilité" />
            )}
          </div>

          <div className="grid xl:grid-cols-3 gap-6">
            <Card title="Entrées et sorties · 14 jours" className="xl:col-span-2" icon={<Wallet size={16} className="text-ink-faint" />}>
              <Chart series={data.series} accent={theme.accent} />
              <div className="mt-1 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-ink-soft">
                <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm bg-emerald-500" /> Entrées</span>
                <span className="inline-flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: theme.accent }} /> Sorties</span>
                <span className="text-ink-faint">En dollars{data.hasCdf ? " (les francs congolais figurent dans les totaux ci-dessus)" : ""}</span>
              </div>
            </Card>

            <Card title="À traiter" icon={<Clock size={16} className="text-ink-faint" />}>
              {todo.length === 0 ? (
                <div className="flex items-center gap-3 text-emerald-600 dark:text-emerald-400">
                  <CheckCircle2 size={22} />
                  <p className="text-sm font-semibold">Tout est en ordre. Rien n&apos;attend votre action.</p>
                </div>
              ) : (
                <ul className="space-y-2">
                  {todo.map((t) => (
                    <li key={t.text}>
                      <button onClick={() => onGo(t.section)} className="w-full flex items-center gap-3 text-left rounded-xl border border-line bg-surface-alt hover:border-red-600/40 px-3 py-3 transition">
                        <AlertTriangle size={18} className={t.tone === "warn" ? "text-amber-500 shrink-0" : "text-ink-faint shrink-0"} />
                        <span className="text-sm text-ink flex-1">{t.text}</span>
                        <ArrowRight size={16} className="text-ink-faint shrink-0" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <div className="grid xl:grid-cols-3 gap-6">
            <Card title="Accès rapides" className="xl:col-span-1">
              <ul className="space-y-2">
                {actions.map((a) => (
                  <li key={a.label}>
                    <button onClick={() => onGo(a.section)} className="w-full flex items-center gap-3 text-left rounded-xl border border-line hover:border-red-600/40 hover:bg-surface-alt px-3 py-3 transition">
                      <span className="w-10 h-10 rounded-xl flex items-center justify-center text-white shrink-0" style={{ background: `linear-gradient(135deg, ${theme.from}, ${theme.accent})` }}>{a.icon}</span>
                      <span className="flex-1 min-w-0">
                        <span className="block text-sm font-bold text-ink">{a.label}</span>
                        <span className="block text-xs text-ink-faint">{a.hint}</span>
                      </span>
                      <ArrowRight size={16} className="text-ink-faint shrink-0" />
                    </button>
                  </li>
                ))}
              </ul>
            </Card>

            <Card title={role === "agent" ? "Votre activité récente" : "Activité récente"} className="xl:col-span-2" icon={<History size={16} className="text-ink-faint" />}>
              {data.recent.length === 0 ? (
                <p className="text-sm text-ink-soft">Aucune action enregistrée pour le moment.</p>
              ) : (
                <ol className="relative border-l border-line ml-2 space-y-4">
                  {data.recent.map((e) => (
                    <li key={e.id} className="pl-5 relative">
                      <span className="absolute -left-[5px] top-1.5 w-2.5 h-2.5 rounded-full ring-4 ring-surface" style={{ background: dotColor(e.action) }} />
                      <p className="text-sm text-ink"><b>{e.actorName}</b> <span className="text-ink-soft">{e.summary.charAt(0).toLowerCase() + e.summary.slice(1)}</span></p>
                      <p className="text-xs text-ink-faint mt-0.5">{when(e.at)}</p>
                    </li>
                  ))}
                </ol>
              )}
              <button onClick={() => onGo("trail")} className="mt-4 text-sm font-bold hover:underline" style={{ color: theme.accent }}>Voir toute la traçabilité →</button>
            </Card>
          </div>

          {data.latestPayslip && data.latestPayslip.paidAt && Date.now() - new Date(data.latestPayslip.paidAt).getTime() < 60 * 86_400_000 && (
            <section className="rounded-2xl border border-emerald-600/30 bg-emerald-500/10 p-5 flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="font-bold text-ink">Votre fiche de paie de {monthLabel(data.latestPayslip.month)} est disponible.</p>
                <p className="text-sm text-ink-soft">Votre salaire a été payé. Vous pouvez consulter et imprimer la fiche.</p>
              </div>
              <button onClick={() => onGo("mypay")} className="px-4 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold">Voir ma fiche de paie</button>
            </section>
          )}

          {data.myCard && (
            <Card title="Ma carte de service" icon={<IdCard size={16} className="text-ink-faint" />}>
              <div className="flex flex-wrap items-center gap-5">
                <ServiceCardView card={data.myCard} width={300} />
                <div className="min-w-0 flex-1 basis-56">
                  <p className="font-bold text-ink">{data.myCard.status === "issued" ? "Votre carte est émise." : "Votre carte est approuvée."}</p>
                  <p className="text-sm text-ink-soft mt-1">
                    {data.myCard.status === "issued" ? "Vous pouvez la consulter à tout moment, et la prendre en PDF ou en photo." : "Elle sera imprimée par l'administration. En attendant, vous pouvez déjà la voir et la prendre en PDF ou en photo."}
                  </p>
                  <button onClick={() => onGo("cards")} className="mt-3 px-4 min-h-[44px] rounded-xl text-white text-sm font-bold" style={{ background: `linear-gradient(135deg, ${theme.from}, ${theme.accent})` }}>Voir et télécharger ma carte</button>
                </div>
              </div>
            </Card>
          )}

          {role === "director" && data.team.length > 0 && (
            <Card title="Votre équipe ce mois-ci" icon={<Users size={16} className="text-ink-faint" />}>
              <ul className="grid sm:grid-cols-2 xl:grid-cols-4 gap-3">
                {data.team.map((m) => (
                  <li key={m.uid} className="flex items-center gap-3 rounded-xl border border-line bg-surface-alt px-3 py-3">
                    <span className="w-10 h-10 rounded-full text-white text-sm font-bold flex items-center justify-center shrink-0" style={{ background: `linear-gradient(135deg, ${theme.from}, ${theme.accent})` }}>
                      {m.name.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("")}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-sm font-bold text-ink truncate">{m.name}</span>
                      <span className="block text-xs text-ink-faint">{m.actions} action{m.actions > 1 ? "s" : ""}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </>
      ) : null}
    </div>
  );
}
