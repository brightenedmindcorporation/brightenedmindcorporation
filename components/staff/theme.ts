import { Building2, CalendarDays, Crown, GraduationCap, Home, Megaphone, ShieldCheck, UsersRound, type LucideIcon } from "lucide-react";
import { departmentLabel, type StaffRole } from "@/lib/roles";

/** Each department has its own colour and icon, so a director always knows where they are. */
export interface WorkspaceTheme {
  key: string;
  label: string;
  from: string;
  to: string;
  accent: string;
  icon: LucideIcon;
}

const THEMES: Record<string, Omit<WorkspaceTheme, "key" | "label">> = {
  academia: { from: "#8a2433", to: "#3f0c16", accent: "#c0394d", icon: GraduationCap },
  communication: { from: "#4f46e5", to: "#1b1a4a", accent: "#6366f1", icon: Megaphone },
  domestica: { from: "#059669", to: "#053b2c", accent: "#10b981", icon: Home },
  events: { from: "#d97706", to: "#6b3207", accent: "#f59e0b", icon: CalendarDays },
  rh: { from: "#8a2433", to: "#3f0c16", accent: "#c0394d", icon: UsersRound }, // the company red, like the other spaces
  audit: { from: "#475569", to: "#0b1220", accent: "#64748b", icon: ShieldCheck },
  direction: { from: "#1f2a52", to: "#0a0f24", accent: "#c9a227", icon: Crown },
};

export function workspaceTheme(role: StaffRole, department: string | null): WorkspaceTheme {
  if (role === "general") return { key: "direction", label: "Direction Générale", ...THEMES.direction };
  if (role === "auditor") return { key: "audit", label: "Cabinet d'audit", ...THEMES.audit };
  const key = department && THEMES[department] ? department : "academia";
  return { key, label: department ? departmentLabel(department) : "BM Corporation", ...(THEMES[key] ?? { ...THEMES.academia, icon: Building2 }) };
}
