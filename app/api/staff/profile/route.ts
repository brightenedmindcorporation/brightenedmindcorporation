import { NextResponse } from "next/server";
import { isAdminConfigured, getAdminDb } from "@/lib/firebase-admin";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { getStaffCaller } from "@/lib/staffAuth";
import { logTrail } from "@/lib/auditTrail";
import { applyProfileChange, cleanProfileInput, readProfile, refreshComplete } from "@/lib/staffProfileServer";
import { missingFields } from "@/lib/staffProfile";
import { ensureStaffMatricule } from "@/lib/matriculeServer";

export const dynamic = "force-dynamic";

const fail = (error: any) => NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });

/** My own file (I may read everything I entered myself). */
export async function GET(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request));
    const { pub, priv } = await readProfile(caller.uid);
    const matricule = caller.role === "dg" ? "" : (await ensureStaffMatricule(caller.uid)) || "";
    return NextResponse.json({ profile: { ...pub, ...priv, matricule }, missing: missingFields(pub, priv) });
  } catch (error) {
    return fail(error);
  }
}

/** I fill in or correct my own file. The photo and the ID card pictures have their own routes. */
export async function PUT(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request));
    const cleaned = cleanProfileInput(await request.json().catch(() => ({})));
    if ("error" in cleaned) return NextResponse.json({ error: cleaned.error }, { status: 400 });
    const applied = await applyProfileChange(caller.uid, cleaned, "self");
    if (applied.error) return NextResponse.json({ error: applied.error }, { status: 400 });
    await refreshComplete(caller.uid);
    const { pub, priv } = await readProfile(caller.uid);
    await logTrail(caller, { action: "profile.update", summary: pub.complete ? "A mis à jour son dossier personnel (complet)" : "A mis à jour son dossier personnel", target: { type: "staff", id: caller.uid, label: caller.name } });
    return NextResponse.json({ profile: { ...pub, ...priv }, missing: missingFields(pub, priv) });
  } catch (error) {
    return fail(error);
  }
}
