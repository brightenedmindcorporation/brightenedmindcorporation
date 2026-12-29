import { NextResponse } from "next/server";
import { isAdminConfigured, getAdminDb } from "@/lib/firebase-admin";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { getStaffCaller } from "@/lib/staffAuth";
import { logTrail } from "@/lib/auditTrail";
import { dayStatus, isWorkday, lateMinutes, summarizeMonth, toMinutes, workedMinutes, type AttendanceMark, type AttendanceMode } from "@/lib/attendance";
import { approvedLeaves, attendanceRoster, getAttendanceSettings, isDate, isTime, normTime, nowMinutesLocal, recordId, todayLocal, toRecord } from "@/lib/attendanceServer";

export const dynamic = "force-dynamic";

const fail = (error: any) => {
  if (!(error instanceof AuthError)) console.error("Attendance API error:", error);
  return NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });
};

/**
 * ?view=day&date=…   the roll of a day: every person with their status, hours and way of working.
 * ?view=month&month=… the totals of the month per person (used for the monthly sheet and for the payroll).
 */
export async function GET(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    await getStaffCaller(bearer(request), "hr.prepare");
    const url = new URL(request.url);
    const today = todayLocal();
    const now = nowMinutesLocal();
    const [settings, roster, leaves] = await Promise.all([getAttendanceSettings(), attendanceRoster(), approvedLeaves()]);
    const db = getAdminDb();
    if (url.searchParams.get("view") === "month") {
      const month = url.searchParams.get("month") || today.slice(0, 7);
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return NextResponse.json({ error: "Mois invalide." }, { status: 400 });
      const snap = await db.collection("attendance").where("date", ">=", `${month}-01`).where("date", "<=", `${month}-31`).get();
      const recs = snap.docs.map((d) => toRecord(d.id, d.data()));
      const rows = roster.map((p) => ({ ...p, summary: summarizeMonth(month, recs.filter((r) => r.key === p.key), leaves.get(p.uid) || [], settings, today, now) }));
      return NextResponse.json({ month, settings, rows });
    }
    const date = url.searchParams.get("date") || today;
    if (!isDate(date)) return NextResponse.json({ error: "Date invalide." }, { status: 400 });
    const snap = await db.collection("attendance").where("date", "==", date).get();
    const recs = new Map(snap.docs.map((d) => [d.data().key as string, toRecord(d.id, d.data())]));
    const rows = roster.map((p) => {
      const rec = recs.get(p.key);
      const onLeave = (leaves.get(p.uid) || []).some((l) => l.startDate <= date && l.endDate >= date);
      const status = dayStatus(date, rec, onLeave, settings, today, now);
      return { ...p, status, record: rec || null, lateMinutes: rec ? lateMinutes(rec.clockIn, settings) : 0, workedMinutes: rec ? workedMinutes(rec.clockIn, rec.clockOut, settings) : null };
    });
    return NextResponse.json({ date, workday: isWorkday(date, settings), settings, rows });
  } catch (error) {
    return fail(error);
  }
}

/**
 * Human resources fill in or correct a day: for people at the office (the roll call) or anybody without a smartphone/account.
 * Writing over a day that someone already clocked requires a reason; everything is traced.
 */
export async function POST(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request), "hr.prepare");
    const body = await request.json().catch(() => ({}));
    const roster = await attendanceRoster();
    const person = roster.find((p) => p.key === body.key);
    if (!person) return NextResponse.json({ error: "Personne introuvable." }, { status: 404 });
    const date = String(body.date || "");
    const today = todayLocal();
    if (!isDate(date) || date > today) return NextResponse.json({ error: "Date invalide : on ne marque pas l'avenir." }, { status: 400 });
    if (date < new Date(Date.now() - 62 * 86_400_000).toISOString().slice(0, 10)) return NextResponse.json({ error: "Trop ancien : au plus 62 jours en arrière." }, { status: 400 });
    const mark = body.mark as AttendanceMark;
    if (!["present", "justified", "absent"].includes(mark)) return NextResponse.json({ error: "Choisissez présent, absent justifié ou absent." }, { status: 400 });
    const note = String(body.note ?? "").trim().slice(0, 200);
    const ref = getAdminDb().collection("attendance").doc(recordId(date, person.key));
    const existing = await ref.get();
    if (existing.exists && !note) return NextResponse.json({ error: "Cette journée est déjà enregistrée : indiquez le motif de la correction." }, { status: 400 });
    if (mark === "justified" && !note) return NextResponse.json({ error: "Indiquez le motif de l'absence justifiée (mission, maladie…)." }, { status: 400 });
    const doc: Record<string, unknown> = { date, key: person.key, name: person.name, department: person.department, mark, source: "hr", note, markedBy: caller.name, markedAt: new Date() };
    if (mark === "present") {
      if (!isTime(body.clockIn)) return NextResponse.json({ error: "Indiquez l'heure d'arrivée (HH:MM)." }, { status: 400 });
      doc.clockIn = normTime(body.clockIn);
      if (body.clockOut) {
        if (!isTime(body.clockOut) || (toMinutes(normTime(body.clockOut)) ?? 0) <= (toMinutes(doc.clockIn as string) ?? 0)) return NextResponse.json({ error: "L'heure de départ doit suivre l'arrivée." }, { status: 400 });
        doc.clockOut = normTime(body.clockOut);
      }
      doc.mode = (body.mode === "remote" ? "remote" : "office") as AttendanceMode;
    }
    await ref.set(doc);
    await logTrail(caller, {
      action: existing.exists ? "attendance.correct" : "attendance.mark",
      summary: `${existing.exists ? "A corrigé" : "A enregistré"} la présence de ${person.name} le ${date.slice(8)}/${date.slice(5, 7)} : ${mark === "present" ? `présent (arrivée ${doc.clockIn})` : mark === "justified" ? "absent justifié" : "absent"}${note ? ` — ${note}` : ""}`,
      department: person.department === "direction" ? null : (person.department as any),
      target: { type: "attendance", id: ref.id, label: person.name },
    });
    return NextResponse.json({ record: toRecord(ref.id, (await ref.get()).data()) });
  } catch (error) {
    return fail(error);
  }
}
