import { NextResponse } from "next/server";
import { isAdminConfigured, getAdminDb } from "@/lib/firebase-admin";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { getStaffCaller } from "@/lib/staffAuth";
import { logTrail } from "@/lib/auditTrail";
import { cleanLines, figures, getPayrollSettings, toPayslip } from "@/lib/payrollServer";
import { PAYMENT_MODES } from "@/lib/engagement";
import { monthLabel } from "@/lib/payroll";

export const dynamic = "force-dynamic";

/** Adjusts one payslip while the payroll is still in preparation: bonuses, deductions, dependants, way of paying. The trail never carries amounts. */
export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request), "hr.prepare");
    const { id } = await params;
    const body = await request.json().catch(() => ({}));
    const ref = getAdminDb().collection("payslips").doc(id);
    const snap = await ref.get();
    if (!snap.exists) return NextResponse.json({ error: "Fiche introuvable." }, { status: 404 });
    const s = toPayslip(id, snap.data());
    if (s.status !== "draft") return NextResponse.json({ error: "Cette paie est verrouillée. Rouvrez-la pour corriger une fiche." }, { status: 400 });
    const earnings = body.earnings !== undefined ? cleanLines(body.earnings) : s.earnings;
    if (!earnings.length) return NextResponse.json({ error: "Une fiche a au moins une ligne de rémunération." }, { status: 400 });
    const deductions = body.deductions !== undefined ? cleanLines(body.deductions) : s.deductions;
    const dependants = body.dependants !== undefined ? Math.min(20, Math.max(0, Math.round(Number(body.dependants) || 0))) : s.dependants;
    const paymentMode = body.paymentMode !== undefined ? ((PAYMENT_MODES as readonly string[]).includes(body.paymentMode) ? body.paymentMode : "") : s.paymentMode;
    const settings = await getPayrollSettings();
    const nums = figures({ currency: s.currency, earnings, deductions, dependants }, settings);
    if (nums.net < 0) return NextResponse.json({ error: "Les retenues dépassent la rémunération : le net serait négatif." }, { status: 400 });
    await ref.update({ earnings, deductions, dependants, paymentMode, ...nums });
    await logTrail(caller, { action: "payroll.adjust", summary: `A ajusté la fiche de paie de ${s.name} (${monthLabel(s.month)})`, department: null, target: { type: "payslip", id, label: s.name } });
    return NextResponse.json({ payslip: toPayslip(id, (await ref.get()).data()) });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });
  }
}
