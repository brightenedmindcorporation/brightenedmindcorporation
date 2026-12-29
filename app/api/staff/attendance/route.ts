import { NextResponse } from "next/server";
import { isAdminConfigured, getAdminDb } from "@/lib/firebase-admin";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { getStaffCaller } from "@/lib/staffAuth";
import { isWorkday, lateMinutes, summarizeMonth, type AttendanceMode } from "@/lib/attendance";
import { approvedLeaves, getAttendanceSettings, nowHHMM, nowMinutesLocal, recordId, todayLocal, toRecord } from "@/lib/attendanceServer";

export const dynamic = "force-dynamic";

const fail = (error: any) => NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });

/** My attendance: today, this month's days, and the month's totals. */
export async function GET(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request));
    const today = todayLocal();
    const month = new URL(request.url).searchParams.get("month") || today.slice(0, 7);
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) return NextResponse.json({ error: "Mois invalide." }, { status: 400 });
    const [settings, snap, leaves] = await Promise.all([getAttendanceSettings(), getAdminDb().collection("attendance").where("key", "==", caller.uid).get(), approvedLeaves()]);
    const all = snap.docs.map((d) => toRecord(d.id, d.data()));
    const records = all.filter((r) => r.date.startsWith(month)).sort((a, b) => b.date.localeCompare(a.date));
    const mine = leaves.get(caller.uid) || [];
    return NextResponse.json({
      settings: { start: settings.start, end: settings.end, breakMinutes: settings.breakMinutes },
      today: { date: today, record: all.find((r) => r.date === today) || null, workday: isWorkday(today, settings), onLeave: mine.some((l) => l.startDate <= today && l.endDate >= today), now: nowHHMM() },
      month: { month, records, summary: summarizeMonth(month, records, mine, settings, today, nowMinutesLocal()) },
    });
  } catch (error) {
    return fail(error);
  }
}

/**
 * I clock in (arrival) or out (departure). The time is the SERVER's, never the phone's, so it cannot be changed from the device.
 * One arrival and one departure per day; a mistake is corrected by human resources, with a reason, and it is traced.
 */
export async function POST(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request));
    if (caller.role === "dg" || caller.role === "auditor") return NextResponse.json({ error: "Ce compte ne pointe pas." }, { status: 403 });
    const body = await request.json().catch(() => ({}));
    const today = todayLocal();
    const ref = getAdminDb().collection("attendance").doc(recordId(today, caller.uid));
    const snap = await ref.get();
    const settings = await getAttendanceSettings();
    if (body.action === "in") {
      if (snap.exists && snap.data()?.mark === "present") return NextResponse.json({ error: `Vous avez déjà pointé votre arrivée à ${snap.data()?.clockIn}.` }, { status: 409 });
      if (snap.exists) return NextResponse.json({ error: "Les ressources humaines ont déjà enregistré votre journée. Contactez-les pour la corriger." }, { status: 409 });
      const mode: AttendanceMode = body.mode === "remote" ? "remote" : "office";
      const clockIn = nowHHMM();
      await ref.set({ date: today, key: caller.uid, name: caller.name, department: caller.department || "direction", mark: "present", mode, clockIn, source: "self", createdAt: new Date() });
      return NextResponse.json({ record: toRecord(ref.id, (await ref.get()).data()), late: lateMinutes(clockIn, settings) });
    }
    if (body.action === "out") {
      if (!snap.exists || snap.data()?.mark !== "present" || !snap.data()?.clockIn) return NextResponse.json({ error: "Pointez d'abord votre arrivée." }, { status: 400 });
      if (snap.data()?.clockOut) return NextResponse.json({ error: `Votre départ est déjà pointé à ${snap.data()?.clockOut}.` }, { status: 409 });
      const out = nowHHMM();
      if (out <= snap.data()?.clockIn) return NextResponse.json({ error: "Le départ doit être après l'arrivée." }, { status: 400 });
      await ref.update({ clockOut: out });
      return NextResponse.json({ record: toRecord(ref.id, (await ref.get()).data()) });
    }
    return NextResponse.json({ error: "Action inconnue." }, { status: 400 });
  } catch (error) {
    return fail(error);
  }
}
