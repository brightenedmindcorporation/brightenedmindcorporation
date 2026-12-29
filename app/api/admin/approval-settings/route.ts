import { NextResponse } from "next/server";
import { isAdminConfigured } from "@/lib/firebase-admin";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { getStaffCaller } from "@/lib/staffAuth";
import { getApprovalSettings, saveApprovalSettings } from "@/lib/approval";
import { logTrail } from "@/lib/auditTrail";

export const dynamic = "force-dynamic";

const fail = (error: any) =>
  NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });

/** The approval threshold: everybody who reads the finances may see it. */
export async function GET(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    await getStaffCaller(bearer(request), "finance.read");
    return NextResponse.json({ settings: await getApprovalSettings() });
  } catch (error) {
    return fail(error);
  }
}

/** Only the DG changes the threshold; the change is written in the trail. */
export async function PATCH(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const dg = await getStaffCaller(bearer(request), "expense.approve");
    const before = await getApprovalSettings();
    let settings;
    try {
      settings = await saveApprovalSettings(await request.json().catch(() => ({})), dg.email);
    } catch (error: any) {
      return NextResponse.json({ error: error.message }, { status: 400 });
    }
    await logTrail(dg, {
      action: "settings.approval",
      summary: `A réglé le seuil d'approbation des dépenses à ${settings.thresholdUsd} $ (taux ${settings.cdfPerUsd} FC/$)`,
      department: null,
      details: { before, after: settings },
    });
    return NextResponse.json({ settings });
  } catch (error) {
    return fail(error);
  }
}
