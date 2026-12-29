import { Building2, CalendarDays, GraduationCap, Home, Megaphone, ShieldCheck, type LucideIcon } from "lucide-react";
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
  audit: { from: "#475569", to: "#0b1220", accent: "#64748b", icon: ShieldCheck },
};

export function workspaceTheme(role: StaffRole, department: string | null): WorkspaceTheme {
  if (role === "auditor") return { key: "audit", label: "Cabinet d'audit", ...THEMES.audit };
  const key = department && THEMES[department] ? department : "academia";
  return { key, label: department ? departmentLabel(department) : "BM Corporation", ...(THEMES[key] ?? { ...THEMES.academia, icon: Building2 }) };
}
