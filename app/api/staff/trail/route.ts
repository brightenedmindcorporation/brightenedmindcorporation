import { NextResponse } from "next/server";
import { isAdminConfigured, getAdminDb } from "@/lib/firebase-admin";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { getStaffCaller } from "@/lib/staffAuth";
import { isDepartment, oversees } from "@/lib/roles";

export const dynamic = "force-dynamic";

/**
 * The trail, scoped by who asks:
 *  - DG and auditors: every department (optional ?department= and ?actor= filters)
 *  - director: their own department only
 *  - agent: only their own actions
 * Only single-field queries are used (no composite index needed); the rest is filtered here.
 */
export async function GET(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request), "audit.self");
    const url = new URL(request.url);
    const wantDept = url.searchParams.get("department");
    const wantActor = url.searchParams.get("actor");
    const since = url.searchParams.get("since"); // ISO date
    const limit = Math.min(Math.max(Number(url.searchParams.get("limit")) || 200, 1), 500);

    const col = getAdminDb().collection("auditTrail");
    let docs;
    if (caller.role === "agent") {
      docs = (await col.where("actorUid", "==", caller.uid).limit(1000).get()).docs;
    } else if (caller.role === "director") {
      docs = (await col.where("department", "==", caller.department).limit(1000).get()).docs;
    } else {
      docs = (await col.orderBy("at", "desc").limit(1000).get()).docs;
    }

    let entries = docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
    if ((oversees(caller.role) || caller.role === "auditor") && wantDept && isDepartment(wantDept)) entries = entries.filter((e) => e.department === wantDept);
    if (caller.role !== "agent" && wantActor) entries = entries.filter((e) => e.actorUid === wantActor);
    if (since) entries = entries.filter((e) => e.at >= since);
    entries.sort((a, b) => String(b.at).localeCompare(String(a.at)));
    return NextResponse.json({ entries: entries.slice(0, limit), scope: caller.role });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });
  }
}
