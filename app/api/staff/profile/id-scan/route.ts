import { NextResponse } from "next/server";
import sharp from "sharp";
import { isAdminConfigured, getAdminDb } from "@/lib/firebase-admin";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { getStaffCaller } from "@/lib/staffAuth";
import { logTrail } from "@/lib/auditTrail";
import { refreshComplete, syncIdStatus } from "@/lib/staffProfileServer";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const side = (v: unknown) => (v === "back" ? "back" : "front");

/**
 * The picture of the ID card is NEVER put on a public link: it is stored inside the database, readable only
 * through this route, by the person themselves or by the Directeur Général (each reading by the DG is traced).
 */
export async function POST(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request));
    // The DG can complete the file of a team member (at the creation of the account); everybody else only their own.
    const form = await request.formData();
    const asked = String(form.get("uid") || "");
    let target = { uid: caller.uid, name: caller.name };
    if (asked && asked !== caller.uid) {
      if (caller.role !== "dg") throw new AuthError("Vous ne pouvez compléter que votre propre dossier.", 403);
      const member = (await getAdminDb().collection("staff").doc(asked).get()).data();
      if (!member) return NextResponse.json({ error: "Compte introuvable." }, { status: 404 });
      target = { uid: asked, name: member.name || asked };
    }
    const s = side(form.get("side"));
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) return NextResponse.json({ error: "Aucune image reçue." }, { status: 400 });
    if (file.size > 15 * 1024 * 1024) return NextResponse.json({ error: "Image trop lourde (15 Mo maximum)." }, { status: 400 });
    if (file.type && !file.type.startsWith("image/")) return NextResponse.json({ error: "Envoyez une photo de la pièce (JPG ou PNG)." }, { status: 400 });

    // A verified document cannot be swapped by the person: what was compared with the number stays what is on file.
    if (target.uid === caller.uid && caller.role !== "dg") {
      const st = (await getAdminDb().collection("staffProfiles").doc(caller.uid).get()).data()?.idStatus;
      if (st === "verified") return NextResponse.json({ error: "Votre pièce d'identité a déjà été vérifiée : la photo ne se remplace plus ici. Demandez-le à l'administration." }, { status: 403 });
    }

    let out: Buffer = Buffer.alloc(0);
    try {
      const input = Buffer.from(await file.arrayBuffer());
      for (const q of [72, 62, 52, 42]) {
        out = await sharp(input, { failOn: "none" }).rotate().resize({ width: 1400, height: 1400, fit: "inside", withoutEnlargement: true }).webp({ quality: q, effort: 4 }).toBuffer();
        if (out.length <= 380_000) break;
      }
    } catch {
      return NextResponse.json({ error: "Cette image n'a pas pu être lue. Essayez une photo JPG ou PNG." }, { status: 400 });
    }
    if (out.length > 600_000) return NextResponse.json({ error: "Image trop détaillée : reprenez la photo plus simplement." }, { status: 400 });

    const db = getAdminDb();
    await db.collection("staffIdScans").doc(`${target.uid}_${s}`).set({ uid: target.uid, side: s, mime: "image/webp", data: out, at: new Date().toISOString() });
    await db.collection("staffProfiles").doc(target.uid).set(s === "front" ? { hasIdFront: true } : { hasIdBack: true }, { merge: true });
    await syncIdStatus(target.uid, { changed: true });
    const pub = await refreshComplete(target.uid);
    await logTrail(caller, { action: "profile.id-scan", summary: `A enregistré la photo de ${target.uid === caller.uid ? "sa" : `la`} pièce d'identité${target.uid === caller.uid ? "" : ` de ${target.name}`} (${s === "front" ? "recto" : "verso"})`, target: { type: "staff", id: target.uid, label: target.name } });
    return NextResponse.json({ ok: true, side: s, complete: pub.complete });
  } catch (error: any) {
    if (!(error instanceof AuthError)) console.error("Staff ID scan upload failed:", error);
    return NextResponse.json({ error: error instanceof AuthError ? error.message : "L'envoi a échoué. Réessayez." }, { status: error instanceof AuthError ? error.status : 500 });
  }
}

/** ?side=front|back (mine) · ?uid=…&side=… (DG only, written in the trail). Returns the picture itself, never cached. */
export async function GET(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request));
    const url = new URL(request.url);
    const s = side(url.searchParams.get("side"));
    const uid = url.searchParams.get("uid") || caller.uid;
    if (uid !== caller.uid && caller.role !== "dg") throw new AuthError("Seul le Directeur Général peut consulter la pièce d'identité d'un autre membre.", 403);
    const snap = await getAdminDb().collection("staffIdScans").doc(`${uid}_${s}`).get();
    if (!snap.exists) return NextResponse.json({ error: "Aucune image enregistrée." }, { status: 404 });
    const d = snap.data()!;
    if (uid !== caller.uid) {
      await logTrail(caller, { action: "profile.view-id", summary: `A consulté la pièce d'identité (${s === "front" ? "recto" : "verso"}) de ${(await getAdminDb().collection("staff").doc(uid).get()).data()?.name || uid}`, target: { type: "staff", id: uid } });
    }
    const bytes: Buffer = Buffer.isBuffer(d.data) ? d.data : Buffer.from(d.data?.toUint8Array ? d.data.toUint8Array() : d.data);
    return new NextResponse(new Uint8Array(bytes), { headers: { "Content-Type": d.mime || "image/webp", "Cache-Control": "no-store, private" } });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });
  }
}
