import { NextResponse } from "next/server";
import sharp from "sharp";
import { isAdminConfigured, getAdminDb } from "@/lib/firebase-admin";
import { isCloudinaryConfigured, uploadBufferToCloudinary } from "@/lib/cloudinary";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { getStaffCaller } from "@/lib/staffAuth";
import { logTrail } from "@/lib/auditTrail";
import { refreshComplete } from "@/lib/staffProfileServer";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** My ID photo: upright, cropped square on the face, 480 px, light WebP. */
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
    const file = form.get("photo");
    if (!(file instanceof File) || file.size === 0) return NextResponse.json({ error: "Aucune photo reçue." }, { status: 400 });
    if (file.size > 12 * 1024 * 1024) return NextResponse.json({ error: "Cette photo est trop lourde (12 Mo maximum)." }, { status: 400 });
    if (file.type && !file.type.startsWith("image/")) return NextResponse.json({ error: "Ce fichier n'est pas une image." }, { status: 400 });
    if (!isCloudinaryConfigured()) return NextResponse.json({ error: "L'envoi de photos n'est pas disponible pour le moment." }, { status: 503 });
    let out: Buffer;
    try {
      out = await sharp(Buffer.from(await file.arrayBuffer()), { failOn: "none" }).rotate().resize(480, 480, { fit: "cover", position: sharp.strategy.attention }).webp({ quality: 80, effort: 4 }).toBuffer();
    } catch {
      return NextResponse.json({ error: "Cette image n'a pas pu être lue. Essayez une photo JPG ou PNG." }, { status: 400 });
    }
    const url = await uploadBufferToCloudinary(out, `${target.uid}.webp`, "bm-staff-photos", "image");
    await getAdminDb().collection("staffProfiles").doc(target.uid).set({ photoUrl: url }, { merge: true });
    const pub = await refreshComplete(target.uid);
    await logTrail(caller, { action: "profile.photo", summary: target.uid === caller.uid ? "A changé sa photo de profil" : `A enregistré la photo de ${target.name}`, target: { type: "staff", id: target.uid, label: target.name } });
    return NextResponse.json({ ok: true, url, complete: pub.complete });
  } catch (error: any) {
    if (!(error instanceof AuthError)) console.error("Staff photo upload failed:", error);
    return NextResponse.json({ error: error instanceof AuthError ? error.message : "L'envoi de la photo a échoué. Réessayez." }, { status: error instanceof AuthError ? error.status : 500 });
  }
}
