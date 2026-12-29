import { NextResponse } from "next/server";
import { isAdminConfigured, getAdminDb } from "@/lib/firebase-admin";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { getStaffCaller } from "@/lib/staffAuth";
import { logTrail } from "@/lib/auditTrail";
import { cleanProfileInput, readProfile, refreshComplete } from "@/lib/staffProfileServer";
import { missingFields } from "@/lib/staffProfile";

export const dynamic = "force-dynamic";

/** The full personal file of a team member, for the Directeur Général only. Every opening is written in the trail. */
export async function GET(request: Request, { params }: { params: Promise<{ uid: string }> }) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const dg = await getStaffCaller(bearer(request), "team.manage");
    const { uid } = await params;
    const staff = await getAdminDb().collection("staff").doc(uid).get();
    if (!staff.exists) return NextResponse.json({ error: "Compte introuvable." }, { status: 404 });
    const { pub, priv } = await readProfile(uid);
    await logTrail(dg, { action: "profile.view", summary: `A consulté le dossier personnel de ${staff.data()?.name || uid}`, department: staff.data()?.department ?? null, target: { type: "staff", id: uid, label: staff.data()?.name } });
    return NextResponse.json({ profile: { ...pub, ...priv }, missing: missingFields(pub, priv) });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });
  }
}

/** The DG fills in (or corrects) the file of a team member, e.g. when creating the account. Written in the trail. */
export async function PUT(request: Request, { params }: { params: Promise<{ uid: string }> }) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const dg = await getStaffCaller(bearer(request), "team.manage");
    const { uid } = await params;
    const staff = await getAdminDb().collection("staff").doc(uid).get();
    if (!staff.exists) return NextResponse.json({ error: "Compte introuvable." }, { status: 404 });
    const cleaned = cleanProfileInput(await request.json().catch(() => ({})));
    if ("error" in cleaned) return NextResponse.json({ error: cleaned.error }, { status: 400 });
    const db = getAdminDb();
    await Promise.all([
      db.collection("staffProfiles").doc(uid).set(cleaned.pub, { merge: true }),
      db.collection("staffPrivate").doc(uid).set({ ...cleaned.priv, updatedAt: new Date().toISOString() }, { merge: true }),
    ]);
    await refreshComplete(uid);
    await logTrail(dg, { action: "profile.update", summary: `A renseigné le dossier personnel de ${staff.data()?.name || uid}`, department: staff.data()?.department ?? null, target: { type: "staff", id: uid, label: staff.data()?.name } });
    const { pub, priv } = await readProfile(uid);
    return NextResponse.json({ profile: { ...pub, ...priv }, missing: missingFields(pub, priv) });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });
  }
}
