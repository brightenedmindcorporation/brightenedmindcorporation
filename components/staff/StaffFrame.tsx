"use client";

import type { ReactNode } from "react";
import { RefreshCw, Banknote, BarChart3, CalendarCheck, CalendarDays, ClipboardCheck, Clock, UsersRound, FileSignature, FileText, GraduationCap, History, IdCard, LayoutDashboard, Lock, LogOut, UserRound, Wallet, type LucideIcon } from "lucide-react";
import { ROLE_LABELS, type StaffRole } from "@/lib/roles";
import { workspaceTheme } from "@/components/staff/theme";

export interface WorkspaceSection {
  id: string;
  label: string;
}

const ICONS: Record<string, LucideIcon> = {
  home: LayoutDashboard,
  students: GraduationCap,
  payments: Wallet,
  invoices: FileText,
  reports: BarChart3,
  trail: History,
  profile: UserRound,
  cards: IdCard,
  engagements: FileSignature,
  payroll: Banknote,
  mypay: Banknote,
  personnel: UsersRound,
  team: UsersRound,
  salaries: Banknote,
  attendance: ClipboardCheck,
  myattendance: Clock,
  leave: CalendarDays,
  myleave: CalendarCheck,
};

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("") || "BM";

/**
 * The workspace of a director, an agent or the audit firm: a full-screen frame with a coloured side bar
 * (phones: a bottom bar), the person's identity, and the section in front. The Directeur Général keeps the
 * administration as it was, so `enabled` is false for them and the page is shown untouched.
 */
export default function StaffFrame({
  enabled,
  role,
  department,
  name,
  title,
  photoUrl,
  section,
  sections,
  onSelect,
  onLogout,
  onRefresh,
  children,
}: {
  enabled: boolean;
  role: StaffRole;
  department: string | null;
  name: string;
  /** The post of the person (free text); the access level is used when there is none. */
  title?: string;
  photoUrl?: string;
  section: string;
  sections: WorkspaceSection[];
  onSelect: (id: string) => void;
  onLogout: () => void;
  /** Reloads the data of the section in front. */
  onRefresh?: () => void;
  children: ReactNode;
}) {
  if (!enabled) return <>{children}</>;
  const theme = workspaceTheme(role, department);
  const Icon = theme.icon;
  const post = title?.trim() || ROLE_LABELS[role];
  const current = sections.find((s) => s.id === section) ?? sections[0];
  const today = new Date().toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
  const gradient = `linear-gradient(175deg, ${theme.from} 0%, ${theme.to} 100%)`;

  return (
    <div className="fixed inset-0 z-[70] flex bg-surface-sunken text-ink font-sans">
      {/* ---- Side bar (large screens) ---- */}
      <aside className="hidden lg:flex w-72 shrink-0 flex-col text-white" style={{ background: gradient }}>
        <div className="px-6 pt-7 pb-5">
          <div className="flex items-center gap-3">
            <span className="w-11 h-11 rounded-xl bg-white/15 ring-1 ring-white/25 flex items-center justify-center font-black tracking-tight text-lg">BM</span>
            <div className="leading-tight">
              <p className="font-extrabold tracking-tight">BM Corporation</p>
              <p className="text-xs text-white/65">Espace de travail</p>
            </div>
          </div>
        </div>

        <div className="mx-4 mb-4 rounded-2xl bg-black/20 ring-1 ring-white/10 p-4">
          <div className="flex items-center gap-3">
            <span className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center"><Icon size={20} /></span>
            <div className="min-w-0">
              <p className="font-bold truncate">{theme.label}</p>
              <p className="text-xs text-white/70">{post}</p>
            </div>
          </div>
        </div>

        <nav aria-label="Sections" className="flex-1 overflow-y-auto px-3 space-y-1">
          {sections.map((s) => {
            const NavIcon = ICONS[s.id] ?? LayoutDashboard;
            const active = s.id === current.id;
            return (
              <button
                key={s.id}
                onClick={() => onSelect(s.id)}
                aria-current={active ? "page" : undefined}
                className={`w-full flex items-center gap-3 px-4 min-h-[46px] rounded-xl text-[15px] font-semibold transition ${active ? "bg-white text-neutral-900 shadow-lg shadow-black/20" : "text-white/80 hover:bg-white/10 hover:text-white"}`}
              >
                <NavIcon size={18} style={active ? { color: theme.from } : undefined} />
                {s.label}
              </button>
            );
          })}
        </nav>

        <div className="p-4 space-y-3">
          <div className="flex items-center gap-3 rounded-2xl bg-black/20 ring-1 ring-white/10 p-3">
            {photoUrl ? <img src={photoUrl} alt="" className="w-10 h-10 rounded-full object-cover ring-2 ring-white/30" /> : <span className="w-10 h-10 rounded-full bg-white/20 flex items-center justify-center text-sm font-bold">{initials(name)}</span>}
            <div className="min-w-0 flex-1">
              <p className="text-sm font-bold truncate">{name}</p>
              <p className="text-xs text-white/65 truncate">{post}</p>
            </div>
            <button onClick={onLogout} title="Déconnexion" aria-label="Déconnexion" className="w-10 h-10 rounded-lg hover:bg-white/15 flex items-center justify-center">
              <LogOut size={17} />
            </button>
          </div>
          <p className="flex items-start gap-2 text-[11px] leading-snug text-white/60 px-1">
            <Lock size={13} className="mt-0.5 shrink-0" />
            Vos actions sont enregistrées dans la traçabilité de l&apos;entreprise.
          </p>
        </div>
      </aside>

      {/* ---- Content ---- */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="shrink-0 border-b border-line bg-surface">
          <div className="h-1" style={{ background: `linear-gradient(90deg, ${theme.from}, ${theme.accent})` }} />
          <div className="flex items-center justify-between gap-3 px-4 sm:px-6 lg:px-8 py-3">
            <div className="flex items-center gap-3 min-w-0">
              <span className="lg:hidden w-10 h-10 rounded-xl text-white flex items-center justify-center shrink-0" style={{ background: gradient }}><Icon size={19} /></span>
              <div className="min-w-0">
                <p className="text-xs font-semibold uppercase tracking-wider text-ink-faint truncate">{theme.label} · {post}</p>
                <h1 className="text-xl sm:text-2xl font-black tracking-tight text-ink truncate">{current.label}</h1>
              </div>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              <p className="hidden md:block text-sm text-ink-soft first-letter:uppercase">{today}</p>
              <span className="hidden sm:inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 rounded-full px-2.5 py-1">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" /> Session sécurisée
              </span>
              {onRefresh && (
                <button onClick={onRefresh} title="Actualiser" aria-label="Actualiser cet onglet" className="inline-flex items-center gap-2 min-h-[44px] px-3 sm:px-4 rounded-xl border border-line text-sm font-semibold text-ink-soft hover:text-ink">
                  <RefreshCw size={16} /> <span className="hidden sm:inline">Actualiser</span>
                </button>
              )}
              <button onClick={onLogout} aria-label="Déconnexion" className="lg:hidden w-11 h-11 rounded-xl border border-line text-ink-soft hover:text-ink flex items-center justify-center">
                <LogOut size={18} />
              </button>
            </div>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto pb-24 lg:pb-0">{children}</div>

        {/* ---- Bottom bar (phones, tablets) ---- */}
        <nav aria-label="Sections" className="lg:hidden shrink-0 fixed bottom-0 inset-x-0 border-t border-line bg-surface/95 backdrop-blur flex overflow-x-auto px-1 pb-[env(safe-area-inset-bottom)]">
          {sections.map((s) => {
            const NavIcon = ICONS[s.id] ?? LayoutDashboard;
            const active = s.id === current.id;
            return (
              <button
                key={s.id}
                onClick={() => onSelect(s.id)}
                aria-current={active ? "page" : undefined}
                className={`flex-1 min-w-[74px] flex flex-col items-center justify-center gap-0.5 min-h-[58px] text-[11px] font-semibold ${active ? "" : "text-ink-faint"}`}
                style={active ? { color: theme.accent } : undefined}
              >
                <NavIcon size={20} />
                <span className="truncate max-w-full px-0.5">{s.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}
