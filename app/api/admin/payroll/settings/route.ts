import { NextResponse } from "next/server";
import { isAdminConfigured } from "@/lib/firebase-admin";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { getStaffCaller } from "@/lib/staffAuth";
import { logTrail } from "@/lib/auditTrail";
import { getPayrollSettings, savePayrollSettings } from "@/lib/payrollServer";

export const dynamic = "force-dynamic";

/** The rates used for the legal deductions (OFF until the accountant has confirmed them). */
export async function GET(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    await getStaffCaller(bearer(request), "hr.prepare");
    return NextResponse.json({ settings: await getPayrollSettings() });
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
      settings = await savePayrollSettings(await request.json().catch(() => ({})), caller.email);
    } catch (e: any) {
      return NextResponse.json({ error: e.message }, { status: 400 });
    }
    await logTrail(caller, { action: "payroll.settings", summary: `A réglé les retenues de la paie : ${settings.statutoryEnabled ? `activées (CNSS ${settings.cnssEmployeePct} % salarié, ${settings.cnssEmployerPct} % employeur${settings.iprEnabled ? ", IPR" : ""})` : "désactivées"}`, department: null });
    return NextResponse.json({ settings });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });
  }
}
