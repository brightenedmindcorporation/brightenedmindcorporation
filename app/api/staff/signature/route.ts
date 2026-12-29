import { NextResponse } from "next/server";
import sharp from "sharp";
import { isAdminConfigured, getAdminDb } from "@/lib/firebase-admin";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { getStaffCaller } from "@/lib/staffAuth";
import { logTrail } from "@/lib/auditTrail";
import { can, oversees } from "@/lib/roles";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Turns a scan, a phone photo or a drawing of a signature into a transparent PNG: the paper becomes see-through,
 * the ink stays, and the picture is cropped around the signature. Returns null when no ink is found.
 */
async function toTransparentSignature(input: Buffer): Promise<Buffer | null> {
  const { data, info } = await sharp(input, { failOn: "none" })
    .rotate()
    .resize({ width: 900, height: 450, fit: "inside", withoutEnlargement: true })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const { width, height } = info;
  let minX = width, minY = height, maxX = -1, maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      // Paper (light) → transparent; pen (dark) → opaque. A drawing on a transparent canvas keeps its own alpha.
      const dark = Math.min(1, Math.max(0, (225 - lum) / 105));
      const alpha = Math.round(data[i + 3] * dark);
      data[i] = Math.round(data[i] * 0.55);
      data[i + 1] = Math.round(data[i + 1] * 0.55);
      data[i + 2] = Math.round(data[i + 2] * 0.7);
      data[i + 3] = alpha;
      if (alpha > 40) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0 || (maxX - minX) * (maxY - minY) < 400) return null;
  const m = 8;
  const left = Math.max(0, minX - m), top = Math.max(0, minY - m);
  const w = Math.min(width, maxX + m) - left, h = Math.min(height, maxY + m) - top;
  return sharp(data, { raw: { width, height, channels: 4 } }).extract({ left, top, width: w, height: h }).png({ compressionLevel: 9 }).toBuffer();
}

/** I register (or replace) my own signature. */
export async function POST(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request));
    const file = (await request.formData()).get("file");
    if (!(file instanceof File) || file.size === 0) return NextResponse.json({ error: "Aucune image reçue." }, { status: 400 });
    if (file.size > 15 * 1024 * 1024) return NextResponse.json({ error: "Image trop lourde (15 Mo maximum)." }, { status: 400 });
    if (file.type && !file.type.startsWith("image/")) return NextResponse.json({ error: "Envoyez une image de votre signature (JPG ou PNG)." }, { status: 400 });
    let png: Buffer | null;
    try {
      png = await toTransparentSignature(Buffer.from(await file.arrayBuffer()));
    } catch {
      return NextResponse.json({ error: "Cette image n'a pas pu être lue. Essayez une photo JPG ou PNG." }, { status: 400 });
    }
    if (!png) return NextResponse.json({ error: "Aucune signature détectée. Signez à l'encre foncée sur une feuille blanche, bien éclairée, puis recommencez." }, { status: 400 });
    if (png.length > 400_000) return NextResponse.json({ error: "Signature trop détaillée : reprenez la photo plus près, sans fond." }, { status: 400 });
    const db = getAdminDb();
    await db.collection("staffSignatures").doc(caller.uid).set({ uid: caller.uid, mime: "image/png", data: png, at: new Date().toISOString() });
    await db.collection("staffProfiles").doc(caller.uid).set({ hasSignature: true }, { merge: true });
    await logTrail(caller, { action: "profile.signature", summary: "A enregistré sa signature (apposée sur les reçus qu'il établit)", target: { type: "staff", id: caller.uid, label: caller.name } });
    return NextResponse.json({ ok: true });
  } catch (error: any) {
    if (!(error instanceof AuthError)) console.error("Signature upload failed:", error);
    return NextResponse.json({ error: error instanceof AuthError ? error.message : "L'enregistrement a échoué. Réessayez." }, { status: error instanceof AuthError ? error.status : 500 });
  }
}

/** I remove my signature: documents are no longer signed for me. */
export async function DELETE(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request));
    const db = getAdminDb();
    await db.collection("staffSignatures").doc(caller.uid).delete();
    await db.collection("staffProfiles").doc(caller.uid).set({ hasSignature: false }, { merge: true });
    await logTrail(caller, { action: "profile.signature", summary: "A retiré sa signature", target: { type: "staff", id: caller.uid, label: caller.name } });
    return NextResponse.json({ ok: true });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });
  }
}

/**
 * ?uid=… (default: mine). Needed to sign the receipts a colleague of the same department established, so the DG,
 * the person and their department colleagues may read it. Never cached, never on a public link.
 */
export async function GET(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request));
    const uid = new URL(request.url).searchParams.get("uid") || caller.uid;
    if (uid !== caller.uid && !oversees(caller.role) && !can(caller.role, "hr.prepare", caller.department)) {
      const target = (await getAdminDb().collection("staff").doc(uid).get()).data();
      if (caller.role === "auditor" || !target || target.department !== caller.department) throw new AuthError("Non autorisé.", 403);
    }
    const snap = await getAdminDb().collection("staffSignatures").doc(uid).get();
    if (!snap.exists) return NextResponse.json({ error: "Aucune signature." }, { status: 404 });
    const d = snap.data()!;
    const bytes: Buffer = Buffer.isBuffer(d.data) ? d.data : Buffer.from(d.data?.toUint8Array ? d.data.toUint8Array() : d.data);
    return new NextResponse(new Uint8Array(bytes), { headers: { "Content-Type": d.mime || "image/png", "Cache-Control": "no-store, private" } });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });
  }
}
