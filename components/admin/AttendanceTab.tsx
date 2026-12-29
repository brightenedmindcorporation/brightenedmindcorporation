"use client";

import { useCallback, useEffect, useState } from "react";
import { auth } from "@/lib/firebase";
import { DAY_STATUS_TONE } from "@/components/staff/ClockCard";
import { MODE_LABELS, STATUS_LABELS, durationLabel, type AttendanceMark, type AttendanceMode, type AttendanceRecord, type AttendanceSettings, type DayStatus, type MonthSummary } from "@/lib/attendance";
import { DEPARTMENTS, departmentLabel } from "@/lib/roles";

interface DayRow {
  key: string;
  uid: string;
  name: string;
  jobTitle: string;
  department: string;
  hasAccount: boolean;
  status: DayStatus;
  record: AttendanceRecord | null;
  lateMinutes: number;
  workedMinutes: number | null;
}
interface MonthRow {
  key: string;
  name: string;
  jobTitle: string;
  department: string;
  summary: MonthSummary;
}

const field = "bg-surface-alt border border-line rounded-xl px-3 py-2.5 text-base text-ink placeholder:text-ink-faint focus:outline-none focus:border-red-600/60 min-h-[44px]";
const ghost = "px-3 min-h-[40px] rounded-lg border border-line text-sm font-semibold text-ink-soft hover:text-ink hover:border-red-600/50";
const frDate = (s: string) => `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}`;
const todayLocal = () => new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 10);
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);

async function call(url: string, init: RequestInit = {}) {
  const idToken = await auth.currentUser?.getIdToken();
  const r = await fetch(url, { ...init, headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}`, ...(init.headers || {}) }, cache: "no-store" });
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(body.error || "Erreur serveur");
  return body;
}

/**
 * Attendance for human resources: the roll of a day (people at the office are marked here, people working remotely clock
 * in themselves), the monthly sheet that feeds the payroll, a printable roll call sheet, and the working hours.
 */
export default function AttendanceTab({ canManage }: { canManage: boolean }) {
  const [view, setView] = useState<"day" | "month" | "settings">("day");
  const [date, setDate] = useState(todayLocal());
  const [month, setMonth] = useState(todayLocal().slice(0, 7));
  const [dept, setDept] = useState("all");
  const [rows, setRows] = useState<DayRow[]>([]);
  const [mrows, setMrows] = useState<MonthRow[]>([]);
  const [settings, setSettings] = useState<AttendanceSettings | null>(null);
  const [workday, setWorkday] = useState(true);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [marking, setMarking] = useState<DayRow | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      if (view === "day") {
        const r = await call(`/api/hr/attendance?view=day&date=${date}`);
        setRows(r.rows || []);
        setSettings(r.settings);
        setWorkday(r.workday);
      } else if (view === "month") {
        const r = await call(`/api/hr/attendance?view=month&month=${month}`);
        setMrows(r.rows || []);
        setSettings(r.settings);
      } else {
        setSettings((await call("/api/hr/attendance/settings")).settings);
      }
    } catch (e: any) {
      setNotice({ ok: false, text: e.message });
    } finally {
      setLoading(false);
    }
  }, [view, date, month]);
  useEffect(() => {
    load();
  }, [load]);

  const inDept = <T extends { department: string }>(list: T[]) => list.filter((r) => dept === "all" || r.department === dept);

  const counts = (() => {
    const c: Record<string, number> = {};
    for (const r of inDept(rows)) c[r.status] = (c[r.status] || 0) + 1;
    return c;
  })();

  const printSheet = async () => {
    const w = window.open("", "_blank");
    if (!w || !settings) return;
    const list = inDept(rows);
    // The electronic signature of each person who is present, so the sheet is signed without a pen (people without an account sign by hand).
    const idToken = await auth.currentUser?.getIdToken();
    const signatures = new Map<string, string>();
    await Promise.all(list.filter((r) => r.hasAccount && r.uid && r.record?.mark === "present" && r.record?.clockIn).map(async (r) => {
      try {
        const res = await fetch(`/api/staff/signature?uid=${encodeURIComponent(r.uid)}`, { headers: { Authorization: `Bearer ${idToken}` }, cache: "no-store" });
        if (!res.ok) return;
        const blob = await res.blob();
        signatures.set(r.key, await new Promise<string>((ok) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result)); fr.readAsDataURL(blob); }));
      } catch { /* no signature: left blank for a handwritten one */ }
    }));
    w.document.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Feuille de présence ${esc(date)}</title><style>
@page{size:A4;margin:14mm}body{font-family:Arial,Helvetica,sans-serif;color:#1b1b22;font-size:12px;margin:0;padding:18px}
.bar{position:fixed;top:0;left:0;right:0;background:#7a1f2b;color:#fff;padding:10px 16px;font-size:13px;display:flex;gap:12px;align-items:center}.bar button{background:#fff;color:#7a1f2b;border:0;border-radius:8px;padding:8px 14px;font-weight:700;cursor:pointer}
h1{margin:50px 0 2px;font-size:19px;color:#7a1f2b;letter-spacing:.08em;text-transform:uppercase}p{margin:0 0 10px;color:#555}
table{width:100%;border-collapse:collapse}th,td{border:1px solid #bbb;padding:9px 8px;text-align:left}th{background:#f4eaec;font-size:11px;letter-spacing:.06em;text-transform:uppercase}td.s{height:30px}
@media print{.bar{display:none}h1{margin-top:0}body{padding:0}}</style></head><body>
<div class="bar"><button onclick="window.print()">Imprimer</button><span>Feuille de présence, format A4</span></div>
<h1>Feuille de présence</h1><p>Brightened Mind Corporation · ${esc(frDate(date))} · horaires ${esc(settings.start)} – ${esc(settings.end)}</p>
<table><tr><th style="width:30px">N°</th><th>Nom</th><th>Poste</th><th style="width:70px">Arrivée</th><th style="width:70px">Départ</th><th style="width:130px">Signature</th></tr>
${list.map((r, i) => `<tr><td>${i + 1}</td><td><b>${esc(r.name)}</b></td><td>${esc(r.jobTitle)}</td><td class="s">${esc(r.record?.clockIn || "")}</td><td class="s">${esc(r.record?.clockOut || "")}</td><td class="s">${signatures.get(r.key) ? `<img src="${signatures.get(r.key)}" alt="" style="max-height:34px;max-width:120px">` : ""}</td></tr>`).join("")}</table>
</body></html>`);
    w.document.close();
  };

  const exportCsv = () => {
    const head = ["Nom", "Poste", "Département", "Jours ouvrés", "Présents", "Retards", "Minutes de retard", "Absences non justifiées", "Absences justifiées", "Congés", "Heures travaillées"];
    const lines = inDept(mrows).map((r) => [r.name, r.jobTitle, departmentLabel(r.department), r.summary.workdays, r.summary.present, r.summary.late, r.summary.lateMinutes, r.summary.absent, r.summary.justified, r.summary.leave, durationLabel(r.summary.workedMinutes)]);
    const csv = "\ufeff" + [head, ...lines].map((r) => r.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(";")).join("\r\n");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `presences-${month}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="space-y-5">
      <p className="text-sm text-ink-soft max-w-3xl">Chaque jour de travail, de 9 h 30 à 17 h (1 h de repos comprise). Les agents à distance pointent eux-mêmes dans « Mes présences ». Pour ceux qui sont au bureau, vous pouvez imprimer la feuille de présence et enregistrer ici leur arrivée et leur départ. Les absences non justifiées alimentent la paie.</p>

      <div className="flex flex-wrap gap-2">
        {([["day", "Journée"], ["month", "Mois"], ["settings", "Horaires et jours fériés"]] as const).map(([id, text]) => (
          <button key={id} onClick={() => setView(id)} className={`px-4 min-h-[44px] rounded-xl border text-sm font-bold ${view === id ? "bg-red-700 text-white border-red-700" : "border-line text-ink-soft hover:text-ink"}`}>{text}</button>
        ))}
      </div>

      {notice && <div role={notice.ok ? "status" : "alert"} className={`rounded-xl border px-4 py-3 text-sm flex justify-between gap-3 ${notice.ok ? "border-emerald-600/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "border-red-600/40 bg-red-500/10 text-ink"}`}><span>{notice.text}</span><button onClick={() => setNotice(null)} aria-label="Fermer">✕</button></div>}

      {view !== "settings" && (
        <div className="flex flex-wrap items-end gap-3">
          {view === "day" ? <div><label className="block text-sm font-semibold text-ink-soft mb-1">Date</label><input type="date" value={date} max={todayLocal()} onChange={(e) => e.target.value && setDate(e.target.value)} className={field} /></div> : <div><label className="block text-sm font-semibold text-ink-soft mb-1">Mois</label><input type="month" value={month} max={todayLocal().slice(0, 7)} onChange={(e) => e.target.value && setMonth(e.target.value)} className={field} /></div>}
          <div><label className="block text-sm font-semibold text-ink-soft mb-1">Département</label><select value={dept} onChange={(e) => setDept(e.target.value)} className={field}><option value="all">Tous</option>{DEPARTMENTS.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}<option value="direction">Direction Générale</option></select></div>
          {view === "day" ? <button onClick={printSheet} className={ghost}>Imprimer la feuille de présence</button> : <button onClick={exportCsv} className={ghost}>Exporter (Excel)</button>}
        </div>
      )}

      {loading ? <div className="p-4 rounded-2xl border border-line bg-surface text-ink-soft">Chargement…</div> : view === "day" ? (
        <>
          {!workday && <div className="rounded-xl border border-line bg-surface px-4 py-3 text-sm text-ink-soft">{frDate(date)} n&apos;est pas un jour ouvré (week-end ou jour férié).</div>}
          <div className="flex flex-wrap gap-2 text-sm">
            {(["present", "late", "absent", "justified", "leave", "pending"] as DayStatus[]).filter((s) => counts[s]).map((s) => <span key={s} className={`font-bold px-3 py-1 rounded-full border ${DAY_STATUS_TONE[s]}`}>{STATUS_LABELS[s]} : {counts[s]}</span>)}
          </div>
          <ul className="space-y-2">
            {inDept(rows).map((r) => (
              <li key={r.key} className="rounded-2xl border border-line bg-surface p-4 flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="font-bold text-ink">{r.name} <span className="font-normal text-ink-soft">· {r.jobTitle || "—"} · {departmentLabel(r.department)}{!r.hasAccount ? " · sans compte" : ""}</span></p>
                  <p className="text-sm text-ink-soft">
                    {r.record?.mark === "present" ? `${r.record.clockIn} – ${r.record.clockOut || "départ non pointé"}${r.lateMinutes ? ` · ${r.lateMinutes} min de retard` : ""}${r.workedMinutes !== null ? ` · ${durationLabel(r.workedMinutes)}` : ""}${r.record.mode ? ` · ${MODE_LABELS[r.record.mode]}` : ""}${r.record.source === "hr" ? " · saisi par les RH" : ""}` : r.record?.note || ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`text-xs font-bold px-2.5 py-1 rounded-full border ${DAY_STATUS_TONE[r.status]}`}>{STATUS_LABELS[r.status]}</span>
                  <button onClick={() => setMarking(r)} className={ghost}>{r.record ? "Corriger" : "Marquer"}</button>
                </div>
              </li>
            ))}
          </ul>
        </>
      ) : view === "month" ? (
        <div className="overflow-x-auto rounded-2xl border border-line bg-surface">
          <table className="w-full text-sm">
            <thead><tr className="text-left text-xs uppercase tracking-wider text-ink-soft border-b border-line"><th className="p-3">Nom</th><th className="p-3">Présents</th><th className="p-3">Retards</th><th className="p-3">Absences</th><th className="p-3">Justifiées</th><th className="p-3">Congés</th><th className="p-3">Heures</th></tr></thead>
            <tbody>
              {inDept(mrows).map((r) => (
                <tr key={r.key} className="border-b border-line/60"><td className="p-3 font-semibold text-ink">{r.name}<span className="block text-xs font-normal text-ink-faint">{r.jobTitle}</span></td><td className="p-3 tabular-nums">{r.summary.present}/{r.summary.workdays}</td><td className="p-3 tabular-nums">{r.summary.late}{r.summary.lateMinutes ? ` (${r.summary.lateMinutes} min)` : ""}</td><td className={`p-3 tabular-nums font-bold ${r.summary.absent ? "text-red-500" : ""}`}>{r.summary.absent}</td><td className="p-3 tabular-nums">{r.summary.justified}</td><td className="p-3 tabular-nums">{r.summary.leave}</td><td className="p-3 tabular-nums">{durationLabel(r.summary.workedMinutes)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : settings ? (
        <SettingsPanel settings={settings} canManage={canManage} onSaved={(s) => { setSettings(s); setNotice({ ok: true, text: "Horaires et jours fériés enregistrés." }); }} onError={(t) => setNotice({ ok: false, text: t })} />
      ) : null}

      {marking && <MarkModal row={marking} date={date} onClose={() => setMarking(null)} onSaved={async (t) => { setMarking(null); setNotice({ ok: true, text: t }); await load(); }} />}
    </div>
  );
}

function SettingsPanel({ settings, canManage, onSaved, onError }: { settings: AttendanceSettings; canManage: boolean; onSaved: (s: AttendanceSettings) => void; onError: (t: string) => void }) {
  const [s, setS] = useState(settings);
  const [h, setH] = useState({ date: "", label: "" });
  const save = async () => {
    try {
      onSaved((await call("/api/hr/attendance/settings", { method: "PATCH", body: JSON.stringify(s) })).settings);
    } catch (e: any) {
      onError(e.message);
    }
  };
  return (
    <div className="rounded-2xl border border-line bg-surface p-5 space-y-4 max-w-2xl">
      <div className="grid sm:grid-cols-4 gap-3">
        <div><label className="block text-sm font-semibold text-ink-soft mb-1">Début</label><input type="time" value={s.start} disabled={!canManage} onChange={(e) => setS({ ...s, start: e.target.value })} className={`${field} w-full`} /></div>
        <div><label className="block text-sm font-semibold text-ink-soft mb-1">Fin</label><input type="time" value={s.end} disabled={!canManage} onChange={(e) => setS({ ...s, end: e.target.value })} className={`${field} w-full`} /></div>
        <div><label className="block text-sm font-semibold text-ink-soft mb-1">Repos (min)</label><input type="number" min={0} max={240} value={s.breakMinutes} disabled={!canManage} onChange={(e) => setS({ ...s, breakMinutes: Number(e.target.value) })} className={`${field} w-full`} /></div>
        <div><label className="block text-sm font-semibold text-ink-soft mb-1">Tolérance (min)</label><input type="number" min={0} max={120} value={s.lateGraceMinutes} disabled={!canManage} onChange={(e) => setS({ ...s, lateGraceMinutes: Number(e.target.value) })} className={`${field} w-full`} /></div>
      </div>
      <p className="text-xs text-ink-faint">Par défaut 9 h 30 à 17 h avec 1 h de repos (6 h 30 de travail), du lundi au vendredi, sans tolérance : un retard compte dès 9 h 31.</p>
      <div>
        <p className="font-bold text-ink mb-2">Jours fériés ({s.holidays.length})</p>
        <ul className="space-y-1 mb-3">{s.holidays.map((x) => <li key={x.date} className="flex items-center justify-between text-sm rounded-lg bg-surface-alt border border-line px-3 py-2"><span>{frDate(x.date)} · {x.label || "Jour férié"}</span>{canManage && <button onClick={() => setS({ ...s, holidays: s.holidays.filter((y) => y.date !== x.date) })} className="text-red-500 text-sm font-semibold">Retirer</button>}</li>)}</ul>
        {canManage && (
          <div className="flex flex-wrap gap-2">
            <input type="date" value={h.date} onChange={(e) => setH({ ...h, date: e.target.value })} className={field} />
            <input value={h.label} onChange={(e) => setH({ ...h, label: e.target.value })} placeholder="Nom (ex. Fête du travail)" className={`${field} flex-1 min-w-[180px]`} />
            <button onClick={() => { if (h.date && !s.holidays.some((x) => x.date === h.date)) { setS({ ...s, holidays: [...s.holidays, h].sort((a, b) => a.date.localeCompare(b.date)) }); setH({ date: "", label: "" }); } }} className={ghost}>Ajouter</button>
          </div>
        )}
      </div>
      {canManage ? <button onClick={save} className="px-5 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold">Enregistrer</button> : <p className="text-sm text-ink-soft">Les horaires sont réglés par le directeur des ressources humaines.</p>}
    </div>
  );
}

function MarkModal({ row, date, onClose, onSaved }: { row: DayRow; date: string; onClose: () => void; onSaved: (t: string) => void }) {
  const [mark, setMark] = useState<AttendanceMark>(row.record?.mark || "present");
  const [clockIn, setClockIn] = useState(row.record?.clockIn || "09:30");
  const [clockOut, setClockOut] = useState(row.record?.clockOut || "");
  const [mode, setMode] = useState<AttendanceMode>(row.record?.mode || "office");
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    setError("");
    try {
      await call("/api/hr/attendance", { method: "POST", body: JSON.stringify({ key: row.key, date, mark, clockIn, clockOut, mode, note }) });
      onSaved(`Présence de ${row.name} enregistrée.`);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="fixed inset-0 z-[80] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={`Présence de ${row.name}`}>
      <div className="w-full max-w-md rounded-2xl bg-surface border border-line p-6 text-ink shadow-2xl space-y-4">
        <h3 className="font-bold text-lg">{row.name} · {frDate(date)}</h3>
        <div className="flex flex-wrap gap-2">
          {([["present", "Présent"], ["justified", "Absent justifié"], ["absent", "Absent"]] as const).map(([id, text]) => (
            <button key={id} onClick={() => setMark(id)} className={`px-4 min-h-[44px] rounded-xl border text-sm font-bold ${mark === id ? "bg-red-700 text-white border-red-700" : "border-line text-ink-soft"}`}>{text}</button>
          ))}
        </div>
        {mark === "present" && (
          <div className="grid grid-cols-2 gap-3">
            <div><label className="block text-sm font-semibold text-ink-soft mb-1">Arrivée</label><input type="time" value={clockIn} onChange={(e) => setClockIn(e.target.value)} className={`${field} w-full`} /></div>
            <div><label className="block text-sm font-semibold text-ink-soft mb-1">Départ (facultatif)</label><input type="time" value={clockOut} onChange={(e) => setClockOut(e.target.value)} className={`${field} w-full`} /></div>
            <div className="col-span-2"><label className="block text-sm font-semibold text-ink-soft mb-1">Lieu</label><select value={mode} onChange={(e) => setMode(e.target.value as AttendanceMode)} className={`${field} w-full`}><option value="office">Au bureau</option><option value="remote">À distance</option></select></div>
          </div>
        )}
        <div><label className="block text-sm font-semibold text-ink-soft mb-1">{mark === "justified" ? "Motif (obligatoire)" : row.record ? "Motif de la correction (obligatoire)" : "Remarque (facultatif)"}</label><input value={note} onChange={(e) => setNote(e.target.value)} maxLength={200} className={`${field} w-full`} /></div>
        {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
        <div className="flex justify-end gap-2"><button onClick={onClose} className={ghost}>Annuler</button><button onClick={save} disabled={busy} className="px-5 min-h-[44px] rounded-xl bg-red-700 hover:bg-red-600 disabled:opacity-60 text-white text-sm font-bold">{busy ? "…" : "Enregistrer"}</button></div>
      </div>
    </div>
  );
}
