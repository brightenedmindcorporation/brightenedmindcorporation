"use client";

import { useCallback, useEffect, useState } from "react";
import { Building2, Laptop } from "lucide-react";
import { auth } from "@/lib/firebase";
import { MODE_LABELS, STATUS_LABELS, durationLabel, lateMinutes, workedMinutes, type AttendanceMode, type AttendanceRecord, type AttendanceSettings, type MonthSummary } from "@/lib/attendance";

export interface MyAttendance {
  settings: Pick<AttendanceSettings, "start" | "end" | "breakMinutes">;
  today: { date: string; record: AttendanceRecord | null; workday: boolean; onLeave: boolean; now: string };
  month: { month: string; records: AttendanceRecord[]; summary: MonthSummary };
}

async function call(url: string, init: RequestInit = {}) {
  const idToken = await auth.currentUser?.getIdToken();
  const r = await fetch(url, { ...init, headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}`, ...(init.headers || {}) }, cache: "no-store" });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || "Erreur serveur");
  return body;
}

/** The daily clock: "J'arrive" at the start of the day (at the office or remote), "Je pars" at the end. The time is the server's. */
export default function ClockCard({ onData }: { onData?: (d: MyAttendance) => void }) {
  const [data, setData] = useState<MyAttendance | null>(null);
  const [mode, setMode] = useState<AttendanceMode>("office");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await call("/api/staff/attendance");
      setData(d);
      onData?.(d);
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    }
  }, [onData]);
  useEffect(() => {
    load();
  }, [load]);

  const act = async (action: "in" | "out") => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await call("/api/staff/attendance", { method: "POST", body: JSON.stringify({ action, mode }) });
      setMsg({ ok: true, text: action === "in" ? `Arrivée pointée à ${r.record.clockIn}${r.late ? ` (${r.late} min de retard)` : ""}. Bonne journée !` : `Départ pointé à ${r.record.clockOut}. À demain !` });
      await load();
    } catch (e: any) {
      setMsg({ ok: false, text: e.message });
    } finally {
      setBusy(false);
    }
  };

  if (!data) return msg ? <p role="alert" className="text-sm text-red-500">{msg.text}</p> : <div className="h-28 rounded-2xl bg-surface-alt border border-line animate-pulse" />;
  const rec = data.today.record;
  const late = rec?.clockIn ? lateMinutes(rec.clockIn, { start: data.settings.start, end: data.settings.end, breakMinutes: data.settings.breakMinutes, lateGraceMinutes: 0, holidays: [] }) : 0;
  const worked = rec ? workedMinutes(rec.clockIn, rec.clockOut, { start: data.settings.start, end: data.settings.end, breakMinutes: data.settings.breakMinutes, lateGraceMinutes: 0, holidays: [] }) : null;

  return (
    <section className="rounded-2xl border border-line bg-surface p-5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-sm font-bold uppercase tracking-wider text-ink-soft">Ma présence aujourd&apos;hui</p>
          <p className="mt-1 text-xl font-black text-ink">
            {rec?.mark === "present" ? (rec.clockOut ? `Journée terminée · ${rec.clockIn} – ${rec.clockOut}` : `Présent depuis ${rec.clockIn}`) : rec?.mark === "justified" ? "Absence justifiée" : rec?.mark === "absent" ? "Marqué absent" : data.today.onLeave ? "En congé" : !data.today.workday ? "Jour non ouvré" : "Pas encore pointé"}
          </p>
          <p className="text-sm text-ink-soft mt-1">
            Horaires : {data.settings.start} – {data.settings.end} (8 h de travail et 1 h de repos){rec?.mark === "present" && late > 0 ? ` · arrivée avec ${late} min de retard` : ""}{worked !== null ? ` · ${durationLabel(worked)} travaillées` : ""}{rec?.mode ? ` · ${MODE_LABELS[rec.mode].toLowerCase()}` : ""}
          </p>
        </div>
        <div className="space-y-2">
          {!rec && (
            <>
              <div className="flex gap-2">
                {(["office", "remote"] as const).map((m) => (
                  <button key={m} onClick={() => setMode(m)} aria-pressed={mode === m} className={`inline-flex items-center gap-2 px-3 min-h-[44px] rounded-xl border text-sm font-semibold ${mode === m ? "border-red-600 bg-red-500/10 text-ink" : "border-line text-ink-soft"}`}>
                    {m === "office" ? <Building2 size={16} /> : <Laptop size={16} />} {MODE_LABELS[m]}
                  </button>
                ))}
              </div>
              <button onClick={() => act("in")} disabled={busy} className="w-full min-h-[52px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white font-bold">{busy ? "…" : "J'arrive : pointer mon arrivée"}</button>
            </>
          )}
          {rec?.mark === "present" && !rec.clockOut && (
            <button onClick={() => act("out")} disabled={busy} className="w-full min-h-[52px] px-6 rounded-xl bg-red-700 hover:bg-red-600 disabled:opacity-60 text-white font-bold">{busy ? "…" : "Je pars : pointer mon départ"}</button>
          )}
        </div>
      </div>
      {msg && <p role={msg.ok ? "status" : "alert"} className={`mt-3 text-sm ${msg.ok ? "text-emerald-600" : "text-red-500"}`}>{msg.text}</p>}
      <p className="mt-3 text-xs text-ink-faint">L&apos;heure enregistrée est celle du serveur : elle ne peut pas être modifiée depuis votre téléphone. Une erreur est corrigée par les ressources humaines.</p>
    </section>
  );
}

export const DAY_STATUS_TONE: Record<string, string> = {
  present: "bg-emerald-500/15 text-emerald-600 border-emerald-600/30",
  late: "bg-amber-500/15 text-amber-600 border-amber-600/30",
  absent: "bg-red-500/15 text-red-500 border-red-600/30",
  justified: "bg-sky-500/15 text-sky-600 border-sky-600/30",
  leave: "bg-sky-500/15 text-sky-600 border-sky-600/30",
  weekend: "bg-surface-alt text-ink-faint border-line",
  holiday: "bg-surface-alt text-ink-faint border-line",
  pending: "bg-surface-alt text-ink-soft border-line",
};
export { STATUS_LABELS };
