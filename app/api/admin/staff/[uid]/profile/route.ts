import { NextResponse } from "next/server";
import { isAdminConfigured, getAdminDb } from "@/lib/firebase-admin";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { getStaffCaller } from "@/lib/staffAuth";
import { logTrail } from "@/lib/auditTrail";
import { applyProfileChange, cleanProfileInput, decideIdentity, readProfile, refreshComplete } from "@/lib/staffProfileServer";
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
    const applied = await applyProfileChange(uid, cleaned, "admin");
    if (applied.error) return NextResponse.json({ error: applied.error }, { status: 400 });
    await refreshComplete(uid);
    await logTrail(dg, { action: "profile.update", summary: `A renseigné le dossier personnel de ${staff.data()?.name || uid}`, department: staff.data()?.department ?? null, target: { type: "staff", id: uid, label: staff.data()?.name } });
    const { pub, priv } = await readProfile(uid);
    return NextResponse.json({ profile: { ...pub, ...priv }, missing: missingFields(pub, priv) });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });
  }
}

/**
 * The administration's control of the identity document: it compares the number, the birth date and the name typed in the
 * file with the photo of the document, then says "conforme" (verify) or "non conforme" (reject, with the reason).
 */
export async function PATCH(request: Request, { params }: { params: Promise<{ uid: string }> }) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const dg = await getStaffCaller(bearer(request), "team.manage");
    const { uid } = await params;
    const body = await request.json().catch(() => ({}));
    const staff = await getAdminDb().collection("staff").doc(uid).get();
    if (!staff.exists) return NextResponse.json({ error: "Compte introuvable." }, { status: 404 });
    const decision = body.action === "verify" ? "verify" : body.action === "reject" ? "reject" : null;
    if (!decision) return NextResponse.json({ error: "Action inconnue." }, { status: 400 });
    const note = String(body.note ?? "").trim().slice(0, 300);
    if (decision === "reject" && !note) return NextResponse.json({ error: "Indiquez ce qui ne correspond pas (numéro, nom, date de naissance, photo illisible…)." }, { status: 400 });
    const result = await decideIdentity(uid, decision, note, dg.name);
    if (result.error) return NextResponse.json({ error: result.error }, { status: 400 });
    await logTrail(dg, {
      action: decision === "verify" ? "profile.id-verify" : "profile.id-reject",
      summary: `${decision === "verify" ? "A vérifié la pièce d'identité de" : "A déclaré non conforme la pièce d'identité de"} ${staff.data()?.name || uid}${note ? ` — ${note}` : ""}`,
      department: staff.data()?.department ?? null,
      target: { type: "staff", id: uid, label: staff.data()?.name },
    });
    const { pub, priv } = await readProfile(uid);
    return NextResponse.json({ profile: { ...pub, ...priv }, missing: missingFields(pub, priv) });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });
  }
}
