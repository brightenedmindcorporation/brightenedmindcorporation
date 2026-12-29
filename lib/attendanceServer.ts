import "server-only";
import { getAdminDb } from "@/lib/firebase-admin";
import { ROLE_LABELS, departmentLabel, type StaffRole } from "@/lib/roles";
import { DEFAULT_ATTENDANCE, hhmm, toMinutes, type AttendanceMark, type AttendanceMode, type AttendanceRecord, type AttendanceSettings } from "@/lib/attendance";

const TZ_HOURS = 2; // Lubumbashi

export const localNow = () => new Date(Date.now() + TZ_HOURS * 3600_000);
export const todayLocal = () => localNow().toISOString().slice(0, 10);
export const nowMinutesLocal = () => localNow().getUTCHours() * 60 + localNow().getUTCMinutes();
export const nowHHMM = () => hhmm(nowMinutesLocal());

const isTime = (v: unknown) => /^([01]?\d|2[0-3]):[0-5]\d$/.test(String(v));
const normTime = (v: unknown) => hhmm(toMinutes(String(v)) ?? 0);
export const isDate = (v: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(v)) && !isNaN(new Date(`${v}T12:00:00Z`).getTime());

export async function getAttendanceSettings(): Promise<AttendanceSettings> {
  const d = (await getAdminDb().collection("settings").doc("attendance").get()).data() || {};
  return {
    start: isTime(d.start) ? normTime(d.start) : DEFAULT_ATTENDANCE.start,
    end: isTime(d.end) ? normTime(d.end) : DEFAULT_ATTENDANCE.end,
    breakMinutes: Number.isFinite(Number(d.breakMinutes)) && d.breakMinutes >= 0 && d.breakMinutes <= 240 ? Number(d.breakMinutes) : DEFAULT_ATTENDANCE.breakMinutes,
    lateGraceMinutes: Number.isFinite(Number(d.lateGraceMinutes)) && d.lateGraceMinutes >= 0 && d.lateGraceMinutes <= 120 ? Number(d.lateGraceMinutes) : DEFAULT_ATTENDANCE.lateGraceMinutes,
    holidays: Array.isArray(d.holidays) ? d.holidays.filter((h: any) => isDate(h?.date)).map((h: any) => ({ date: String(h.date), label: String(h.label || "").slice(0, 60) })).sort((a: any, b: any) => a.date.localeCompare(b.date)) : [],
  };
}

export async function saveAttendanceSettings(input: any, by: string): Promise<AttendanceSettings> {
  const cur = await getAttendanceSettings();
  const next = {
    start: input?.start !== undefined ? (isTime(input.start) ? normTime(input.start) : "") : cur.start,
    end: input?.end !== undefined ? (isTime(input.end) ? normTime(input.end) : "") : cur.end,
    breakMinutes: input?.breakMinutes !== undefined ? Number(input.breakMinutes) : cur.breakMinutes,
    lateGraceMinutes: input?.lateGraceMinutes !== undefined ? Number(input.lateGraceMinutes) : cur.lateGraceMinutes,
    holidays: Array.isArray(input?.holidays) ? input.holidays.filter((h: any) => isDate(h?.date)).map((h: any) => ({ date: String(h.date), label: String(h.label || "").trim().slice(0, 60) })).slice(0, 60) : cur.holidays,
  };
  if (!next.start || !next.end || (toMinutes(next.end) ?? 0) <= (toMinutes(next.start) ?? 0)) throw new Error("Les heures de début et de fin sont invalides (la fin doit suivre le début).");
  if (!(next.breakMinutes >= 0 && next.breakMinutes <= 240) || !(next.lateGraceMinutes >= 0 && next.lateGraceMinutes <= 120)) throw new Error("Durée de repos ou tolérance invalide.");
  await getAdminDb().collection("settings").doc("attendance").set({ ...next, updatedAt: new Date().toISOString(), updatedBy: by }, { merge: true });
  return getAttendanceSettings();
}

export const recordId = (date: string, key: string) => `${date}_${key.replace(/[^A-Za-z0-9_-]/g, "-")}`;

export function toRecord(id: string, d: any): AttendanceRecord {
  return {
    id,
    date: d.date,
    key: d.key,
    name: d.name || "",
    department: d.department || "",
    mark: (d.mark as AttendanceMark) || "present",
    mode: (d.mode as AttendanceMode) || undefined,
    clockIn: d.clockIn || undefined,
    clockOut: d.clockOut || undefined,
    source: d.source === "hr" ? "hr" : "self",
    note: d.note || undefined,
    markedBy: d.markedBy || undefined,
  };
}

export interface RosterPerson {
  key: string; // staff uid, or "eng:<engagementId>"
  uid: string;
  name: string;
  jobTitle: string;
  department: string;
  hasAccount: boolean;
}

/** Everybody who is expected at work: active team accounts, plus the people with a signed engagement and no account. */
export async function attendanceRoster(): Promise<RosterPerson[]> {
  const db = getAdminDb();
  const [staff, eng] = await Promise.all([db.collection("staff").get(), db.collection("engagements").where("status", "==", "signed").get()]);
  const known = new Set(staff.docs.map((d) => d.id));
  // The post shown: the one typed on the account, else the one of the signed engagement, else the access level and department.
  const engagementTitle = new Map<string, string>();
  for (const d of eng.docs) if (d.data().staffUid && d.data().jobTitle) engagementTitle.set(d.data().staffUid, d.data().jobTitle);
  const fallbackTitle = (id: string, x: Record<string, any>) => {
    const t = String(x.jobTitle || "").trim() || engagementTitle.get(id) || "";
    if (t) return t;
    const role = ROLE_LABELS[x.role as StaffRole] ?? "";
    return x.department && (x.role === "director" || x.role === "agent") ? `${role} · ${departmentLabel(x.department)}` : role;
  };
  const people: RosterPerson[] = staff.docs
    .filter((d) => d.data().active !== false && d.data().role !== "auditor")
    .map((d) => ({ key: d.id, uid: d.id, name: d.data().name, jobTitle: fallbackTitle(d.id, d.data()), department: d.data().department || "direction", hasAccount: true }));
  for (const d of eng.docs) {
    const e = d.data() as any;
    if (e.staffUid && known.has(e.staffUid)) continue;
    people.push({ key: `eng:${d.id}`, uid: "", name: `${e.lastName} ${e.middleName || ""} ${e.firstName}`.replace(/\s+/g, " ").trim(), jobTitle: e.jobTitle || "", department: e.department || "direction", hasAccount: false });
  }
  return people.sort((a, b) => a.name.localeCompare(b.name));
}

/** Approved leave periods by person (only people with an account can ask for leave). */
export async function approvedLeaves(): Promise<Map<string, { startDate: string; endDate: string }[]>> {
  const snap = await getAdminDb().collection("leaveRequests").where("status", "==", "approved").get();
  const map = new Map<string, { startDate: string; endDate: string }[]>();
  for (const d of snap.docs) {
    const x = d.data();
    map.set(x.uid, [...(map.get(x.uid) || []), { startDate: x.startDate, endDate: x.endDate }]);
  }
  return map;
}

export { isTime, normTime };
