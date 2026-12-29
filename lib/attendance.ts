/**
 * Attendance (présence et pointage). Rules and calculations shared by the screens and the server.
 * Working day: 8 hours of work plus 1 hour of rest, from 09:30 to 17:00, Monday to Friday (all adjustable by human resources).
 * All times are Lubumbashi time (UTC+2).
 */
export type AttendanceMode = "office" | "remote";
/** present: clocked in · justified: absent with a reason accepted by HR (mission, sickness…) · absent: not there, no reason. */
export type AttendanceMark = "present" | "justified" | "absent";
export type DayStatus = "present" | "late" | "absent" | "justified" | "leave" | "weekend" | "holiday" | "pending";

export interface AttendanceSettings {
  start: string; // "08:00"
  end: string; // "17:00"
  breakMinutes: number; // rest taken out of the day
  lateGraceMinutes: number; // minutes after the start that are still "on time"
  holidays: { date: string; label: string }[];
}

export const DEFAULT_ATTENDANCE: AttendanceSettings = { start: "09:30", end: "17:00", breakMinutes: 60, lateGraceMinutes: 0, holidays: [] };

export interface AttendanceRecord {
  id: string;
  date: string; // YYYY-MM-DD
  key: string; // staff uid, or "eng:<engagementId>" for a person without an account
  name: string;
  department: string;
  mark: AttendanceMark;
  mode?: AttendanceMode;
  clockIn?: string; // "HH:MM"
  clockOut?: string; // "HH:MM"
  source: "self" | "hr";
  note?: string;
  markedBy?: string;
}

export const MODE_LABELS: Record<AttendanceMode, string> = { office: "Au bureau", remote: "À distance" };
export const STATUS_LABELS: Record<DayStatus, string> = { present: "Présent", late: "En retard", absent: "Absent", justified: "Absent justifié", leave: "En congé", weekend: "Week-end", holiday: "Jour férié", pending: "Pas encore pointé" };

export const toMinutes = (hhmm?: string): number | null => {
  const m = /^(\d{1,2}):(\d{2})$/.exec(hhmm || "");
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
export const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
export const durationLabel = (minutes: number) => `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, "0")}`;

/** Minutes of work expected in a day: 09:30 to 17:00 minus 1 hour of rest = 6 h 30. */
export const expectedMinutes = (s: AttendanceSettings) => Math.max(0, (toMinutes(s.end) ?? 1020) - (toMinutes(s.start) ?? 570) - s.breakMinutes);

/** Minutes late (after the grace). 0 when on time or when there is no clock-in. */
export function lateMinutes(clockIn: string | undefined, s: AttendanceSettings): number {
  const t = toMinutes(clockIn);
  const start = toMinutes(s.start) ?? 570;
  if (t === null) return 0;
  return t > start + s.lateGraceMinutes ? t - start : 0;
}

/** Hours really worked: from arrival to departure, minus the rest when the stay covers the rest of the day (more than 5 hours). */
export function workedMinutes(clockIn: string | undefined, clockOut: string | undefined, s: AttendanceSettings): number | null {
  const a = toMinutes(clockIn);
  const b = toMinutes(clockOut);
  if (a === null || b === null || b <= a) return null;
  const span = b - a;
  return span > 300 ? Math.max(0, span - s.breakMinutes) : span;
}

export const isWorkday = (date: string, s: AttendanceSettings): boolean => {
  const dow = new Date(`${date}T12:00:00Z`).getUTCDay();
  return dow !== 0 && dow !== 6 && !s.holidays.some((h) => h.date === date);
};

/**
 * The status of one person for one day. `today`/`nowMinutes` tell whether the day is still running: before the end of the
 * working day, no clock-in yet only means "pas encore pointé".
 */
export function dayStatus(date: string, rec: AttendanceRecord | undefined, onLeave: boolean, s: AttendanceSettings, today: string, nowMinutes: number): DayStatus {
  if (rec?.mark === "justified") return "justified";
  if (rec?.mark === "present") return lateMinutes(rec.clockIn, s) > 0 ? "late" : "present";
  if (rec?.mark === "absent") return "absent";
  const dow = new Date(`${date}T12:00:00Z`).getUTCDay();
  if (dow === 0 || dow === 6) return "weekend";
  if (s.holidays.some((h) => h.date === date)) return "holiday";
  if (onLeave) return "leave";
  if (date > today) return "pending";
  if (date === today && nowMinutes < (toMinutes(s.end) ?? 1020)) return "pending";
  return "absent";
}

export interface MonthSummary {
  workdays: number;
  present: number;
  late: number;
  lateMinutes: number;
  absent: number;
  justified: number;
  leave: number;
  workedMinutes: number;
}

/** Counts a month for one person, given their records and approved leave periods. */
export function summarizeMonth(month: string, records: AttendanceRecord[], leaves: { startDate: string; endDate: string }[], s: AttendanceSettings, today: string, nowMinutes: number): MonthSummary {
  const sum: MonthSummary = { workdays: 0, present: 0, late: 0, lateMinutes: 0, absent: 0, justified: 0, leave: 0, workedMinutes: 0 };
  const last = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();
  const byDate = new Map(records.map((r) => [r.date, r]));
  for (let d = 1; d <= last; d++) {
    const date = `${month}-${String(d).padStart(2, "0")}`;
    const rec = byDate.get(date);
    const onLeave = leaves.some((l) => l.startDate <= date && l.endDate >= date);
    const st = dayStatus(date, rec, onLeave, s, today, nowMinutes);
    if (isWorkday(date, s)) sum.workdays++;
    if (st === "present" || st === "late") {
      sum.present++;
      if (st === "late") {
        sum.late++;
        sum.lateMinutes += lateMinutes(rec?.clockIn, s);
      }
      sum.workedMinutes += workedMinutes(rec?.clockIn, rec?.clockOut, s) ?? 0;
    } else if (st === "absent") sum.absent++;
    else if (st === "justified") sum.justified++;
    else if (st === "leave") sum.leave++;
  }
  return sum;
}
