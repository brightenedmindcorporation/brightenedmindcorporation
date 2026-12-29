import { NextResponse } from "next/server";
import { isAdminConfigured } from "@/lib/firebase-admin";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { getStaffCaller } from "@/lib/staffAuth";
import { logTrail } from "@/lib/auditTrail";
import { getAttendanceSettings, saveAttendanceSettings } from "@/lib/attendanceServer";

export const dynamic = "force-dynamic";

/** The working hours, the tolerance and the public holidays. Everybody in HR may read; the director of HR changes them. */
export async function GET(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    await getStaffCaller(bearer(request), "hr.prepare");
    return NextResponse.json({ settings: await getAttendanceSettings() });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request), "hr.manage");
    let settings;
    try {
      settings = await saveAttendanceSettings(await request.json().catch(() => ({})), caller.email);
    } catch (e: any) {
      return NextResponse.json({ error: e.message }, { status: 400 });
    }
    await logTrail(caller, { action: "attendance.settings", summary: `A réglé le pointage : ${settings.start} à ${settings.end}, repos ${settings.breakMinutes} min, tolérance ${settings.lateGraceMinutes} min, ${settings.holidays.length} jour(s) férié(s)`, department: null });
    return NextResponse.json({ settings });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });
  }
}
