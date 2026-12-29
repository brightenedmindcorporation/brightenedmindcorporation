import { NextResponse } from "next/server";
import { isAdminConfigured } from "@/lib/firebase-admin";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { getStaffCaller } from "@/lib/staffAuth";
import { buildOverview } from "@/lib/overviewServer";

export const dynamic = "force-dynamic";

/** The numbers of the workspace home, scoped to the caller (own work, own department, or everything for the audit firm). */
export async function GET(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request), "audit.self");
    return NextResponse.json({ overview: await buildOverview(caller) });
  } catch (error: any) {
    if (!(error instanceof AuthError)) console.error("Overview failed:", error);
    return NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });
  }
}
