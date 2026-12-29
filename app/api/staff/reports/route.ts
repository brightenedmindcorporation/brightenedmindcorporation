import { NextResponse } from "next/server";
import { isAdminConfigured, getAdminDb } from "@/lib/firebase-admin";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { getStaffCaller } from "@/lib/staffAuth";
import { buildReport, ensureDueReports, periodContaining, saveReport, scopeReport } from "@/lib/reportsServer";
import { logTrail } from "@/lib/auditTrail";
import type { ReportPeriod, TeamReport } from "@/lib/reports";

export const dynamic = "force-dynamic";

const fail = (error: any) => NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });
const isPeriod = (v: unknown): v is ReportPeriod => v === "day" || v === "week" || v === "month";

/** The reports of one kind, newest first, each cut down to what the caller may see. */
export async function GET(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request), "audit.self");
    const period = new URL(request.url).searchParams.get("period");
    if (!isPeriod(period)) return NextResponse.json({ error: "Période invalide." }, { status: 400 });
    // Opening the tab also catches up on anything the daily job has not made yet (e.g. a quiet weekend).
    try {
      await ensureDueReports();
    } catch (error) {
      console.error("Catching up the team reports failed (non-fatal):", error);
    }
    const snap = await getAdminDb().collection("teamReports").where("period", "==", period).get();
    const reports = snap.docs
      .map((d) => d.data() as TeamReport)
      .sort((a, b) => b.from.localeCompare(a.from))
      .slice(0, 60)
      .map((r) => scopeReport(r, caller));
    return NextResponse.json({ reports });
  } catch (error) {
    return fail(error);
  }
}

/** DG only: (re)builds the report of the period containing a date ("generate now"). The e-mail is not sent again. */
export async function POST(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const dg = await getStaffCaller(bearer(request), "team.manage");
    const body = await request.json().catch(() => ({}));
    if (!isPeriod(body.period)) return NextResponse.json({ error: "Période invalide." }, { status: 400 });
    const date = /^\d{4}-\d{2}-\d{2}$/.test(String(body.date)) ? String(body.date) : new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 10);
    const { from, to } = periodContaining(body.period, date);
    const report = await buildReport(body.period, from, to);
    await saveReport(report, { overwrite: true, email: false });
    await logTrail(dg, { action: "report.generate", summary: `A généré le rapport ${body.period === "day" ? "journalier" : body.period === "week" ? "hebdomadaire" : "mensuel"} ${from === to ? from : `${from} → ${to}`}`, department: null });
    return NextResponse.json({ report });
  } catch (error) {
    return fail(error);
  }
}
