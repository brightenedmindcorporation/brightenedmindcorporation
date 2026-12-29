import { NextResponse } from "next/server";
import { isAdminConfigured, getAdminDb } from "@/lib/firebase-admin";
import { rateLimited, tooManyRequests } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";

const DEPT: Record<string, string> = { academia: "BM Academia", communication: "BM Communication", domestica: "BM Domestica", events: "BM Events", rh: "Ressources Humaines", direction: "Direction Générale" };

/**
 * Public check of a service card by its number. It only says whether the card is valid and shows what is printed on it
 * (name, post, department, validity): never a phone number, an address or an identity document.
 */
export async function GET(request: Request) {
  if (rateLimited(request, "card-verify", 20, 10 * 60_000)) return tooManyRequests();
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Service indisponible pour le moment." }, { status: 503 });
    const number = (new URL(request.url).searchParams.get("number") || "").trim().toUpperCase();
    const code = (new URL(request.url).searchParams.get("code") || "").trim().toUpperCase();
    if (!/^BMC-\d{4}-\d{4}$/.test(number)) return NextResponse.json({ error: "Numéro invalide. Il ressemble à BMC-2026-0001." }, { status: 400 });
    if (!/^[A-Z0-9]{6}$/.test(code)) return NextResponse.json({ error: "Saisissez aussi le code de vérification (6 caractères), imprimé au dos de la carte." }, { status: 400 });
    const snap = await getAdminDb().collection("serviceCards").where("number", "==", number).limit(1).get();
    const d = snap.docs[0]?.data();
    if (!d || d.verifyCode !== code || !["issued", "revoked", "approved"].includes(d.status)) return NextResponse.json({ found: false });
    const expired = d.validUntil && d.validUntil < new Date().toISOString().slice(0, 10);
    const state = d.status === "revoked" ? "revoked" : d.status === "approved" ? "not-issued" : expired ? "expired" : "valid";
    return NextResponse.json({
      found: true,
      state,
      number,
      name: `${d.firstName} ${d.lastName}`.trim(),
      jobTitle: d.jobTitle,
      department: DEPT[d.department] || "",
      validUntil: d.validUntil || "",
      photoUrl: state === "valid" ? d.photoUrl || "" : "",
    });
  } catch (error) {
    console.error("Card verification failed:", error);
    return NextResponse.json({ error: "Erreur serveur." }, { status: 500 });
  }
}
