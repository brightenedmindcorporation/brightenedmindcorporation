"use client";

import { useState } from "react";
import ClockCard, { type MyAttendance } from "@/components/staff/ClockCard";
import { MODE_LABELS, durationLabel, lateMinutes, workedMinutes } from "@/lib/attendance";

const fr = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}`;
const DOW = ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."];

/** My attendance: the clock, the totals of the month and the day-by-day list. */
export default function MyAttendanceView() {
  const [d, setD] = useState<MyAttendance | null>(null);
  const s = d?.month.summary;
  const settings = d ? { start: d.settings.start, end: d.settings.end, breakMinutes: d.settings.breakMinutes, lateGraceMinutes: 0, holidays: [] } : null;
  return (
    <div className="space-y-5 max-w-3xl">
      <ClockCard onData={setD} />
      {d && s && settings && (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            {[
              ["Jours présents", s.present],
              ["Retards", `${s.late}${s.lateMinutes ? ` · ${s.lateMinutes} min` : ""}`],
              ["Absences non justifiées", s.absent],
              ["Heures travaillées", durationLabel(s.workedMinutes)],
            ].map(([label, value]) => (
              <div key={String(label)} className="rounded-2xl border border-line bg-surface p-4"><p className="text-xl font-black text-ink tabular-nums">{value}</p><p className="text-xs text-ink-soft mt-1">{label}</p></div>
            ))}
          </div>
          <section className="rounded-2xl border border-line bg-surface p-5">
            <h3 className="font-bold text-ink mb-3">Ce mois-ci</h3>
            {d.month.records.length === 0 ? <p className="text-sm text-ink-soft">Aucun pointage ce mois-ci pour le moment.</p> : (
              <ul className="divide-y divide-line">
                {d.month.records.map((r) => {
                  const wm = workedMinutes(r.clockIn, r.clockOut, settings);
                  const late = lateMinutes(r.clockIn, settings);
                  return (
                    <li key={r.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-sm">
                      <span className="font-semibold text-ink">{DOW[new Date(`${r.date}T12:00:00Z`).getUTCDay()]} {fr(r.date)}</span>
                      <span className="text-ink-soft">
                        {r.mark === "present" ? `${r.clockIn} – ${r.clockOut || "départ non pointé"}${late ? ` · ${late} min de retard` : ""}${wm !== null ? ` · ${durationLabel(wm)}` : ""}${r.mode ? ` · ${MODE_LABELS[r.mode]}` : ""}` : r.mark === "justified" ? `Absence justifiée${r.note ? ` · ${r.note}` : ""}` : "Absent"}
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </>
      )}
    </div>
  );
}
