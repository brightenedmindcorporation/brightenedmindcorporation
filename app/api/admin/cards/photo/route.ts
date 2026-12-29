import { NextResponse } from "next/server";
import sharp from "sharp";
import { isAdminConfigured } from "@/lib/firebase-admin";
import { isCloudinaryConfigured, uploadBufferToCloudinary } from "@/lib/cloudinary";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { getStaffCaller } from "@/lib/staffAuth";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** The photo printed on a card: portrait 3:4, centred on the face, light WebP. */
export async function POST(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request), "cards.request");
    const file = (await request.formData()).get("photo");
    if (!(file instanceof File) || file.size === 0) return NextResponse.json({ error: "Aucune photo reçue." }, { status: 400 });
    if (file.size > 12 * 1024 * 1024) return NextResponse.json({ error: "Cette photo est trop lourde (12 Mo maximum)." }, { status: 400 });
    if (file.type && !file.type.startsWith("image/")) return NextResponse.json({ error: "Ce fichier n'est pas une image." }, { status: 400 });
    if (!isCloudinaryConfigured()) return NextResponse.json({ error: "L'envoi de photos n'est pas disponible pour le moment." }, { status: 503 });
    let out: Buffer;
    try {
      out = await sharp(Buffer.from(await file.arrayBuffer()), { failOn: "none" }).rotate().resize(600, 780, { fit: "cover", position: sharp.strategy.attention }).webp({ quality: 85, effort: 4 }).toBuffer();
    } catch {
      return NextResponse.json({ error: "Cette image n'a pas pu être lue. Essayez une photo JPG ou PNG." }, { status: 400 });
    }
    const url = await uploadBufferToCloudinary(out, `card-${caller.uid}-${Date.now()}.webp`, "bm-card-photos", "image");
    return NextResponse.json({ url });
  } catch (error: any) {
    if (!(error instanceof AuthError)) console.error("Card photo upload failed:", error);
    return NextResponse.json({ error: error instanceof AuthError ? error.message : "L'envoi de la photo a échoué. Réessayez." }, { status: error instanceof AuthError ? error.status : 500 });
  }
}
