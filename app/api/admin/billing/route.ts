import { NextResponse } from "next/server";
import { isAdminConfigured } from "@/lib/firebase-admin";
import { AuthError, bearer, getCaller } from "@/lib/teacherAuth";
import { getStaffCaller } from "@/lib/staffAuth";
import { getFees, remindNow, runBillingSweep, saveFees, setPaidUntil } from "@/lib/academy/billingServer";

export const dynamic = "force-dynamic";

const fail = (error: unknown) => {
  if (error instanceof AuthError) return NextResponse.json({ error: error.message }, { status: error.status });
  console.error("Billing API failed:", error);
  return NextResponse.json({ error: (error as Error)?.message || "Erreur serveur." }, { status: 500 });
};

/** The monthly fees and delays (administration only). */
export async function GET(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    await getStaffCaller(bearer(request), "finance.read");
    return NextResponse.json({ fees: await getFees() });
  } catch (error) {
    return fail(error);
  }
}

/** PATCH { standard?, intensive?, graceDays?, remindDays? } changes the fees and delays. */
export async function PATCH(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    await getCaller(bearer(request), ["admin"]);
    const body = await request.json().catch(() => ({}));
    return NextResponse.json({ fees: await saveFees(body) });
  } catch (error) {
    return fail(error);
  }
}

/**
 * POST { action, enrollmentId?, paidUntil? }
 *  - remind: reminds one student now (notification + e-mail);
 *  - sweep: runs the daily check now (suspensions + reminders);
 *  - setPaidUntil: sets or removes the due date of one enrolment ("" removes the monthly follow-up).
 */
export async function POST(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getCaller(bearer(request), ["admin"]);
    const body = await request.json().catch(() => ({}));
    const action = String(body.action || "");
    const enrollmentId = String(body.enrollmentId || "");

    if (action === "sweep") return NextResponse.json(await runBillingSweep());
    if (!enrollmentId) return NextResponse.json({ error: "enrollmentId requis." }, { status: 400 });
    if (action === "remind") return NextResponse.json(await remindNow(enrollmentId));
    if (action === "setPaidUntil") return NextResponse.json(await setPaidUntil(enrollmentId, String(body.paidUntil || ""), caller.name || caller.email || "admin"));
    return NextResponse.json({ error: "Action inconnue." }, { status: 400 });
  } catch (error) {
    return fail(error);
  }
}
