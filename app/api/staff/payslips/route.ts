import { NextResponse } from "next/server";
import { isAdminConfigured, getAdminDb } from "@/lib/firebase-admin";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { getStaffCaller } from "@/lib/staffAuth";
import { toPayslip } from "@/lib/payrollServer";

export const dynamic = "force-dynamic";

/** My own payslips, once they are paid. Nobody else can read them through this route. */
export async function GET(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request));
    const snap = await getAdminDb().collection("payslips").where("uid", "==", caller.uid).where("status", "==", "paid").get();
    const payslips = snap.docs.map((d) => toPayslip(d.id, d.data())).sort((a, b) => b.month.localeCompare(a.month));
    return NextResponse.json({ payslips });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });
  }
}
