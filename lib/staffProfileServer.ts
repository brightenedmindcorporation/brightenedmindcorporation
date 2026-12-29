import "server-only";
import { getAdminDb } from "@/lib/firebase-admin";
import { ID_TYPES, isPhone, missingFields, type PrivateProfile, type PublicProfile } from "@/lib/staffProfile";

const text = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const date = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(String(v)) && !isNaN(new Date(`${v}T12:00:00`).getTime()) ? String(v) : "");

export async function readProfile(uid: string): Promise<{ pub: PublicProfile; priv: PrivateProfile }> {
  const db = getAdminDb();
  const [p, s] = await Promise.all([db.collection("staffProfiles").doc(uid).get(), db.collection("staffPrivate").doc(uid).get()]);
  const pub = (p.data() || {}) as Partial<PublicProfile>;
  const priv = (s.data() || {}) as PrivateProfile;
  return { pub: { ...pub, complete: missingFields(pub, priv).length === 0 }, priv };
}

/** Re-computes and stores whether the file is complete (called after every change). */
export async function refreshComplete(uid: string): Promise<PublicProfile> {
  const { pub, priv } = await readProfile(uid);
  await getAdminDb().collection("staffProfiles").doc(uid).set({ complete: pub.complete, updatedAt: new Date().toISOString() }, { merge: true });
  return { ...pub, updatedAt: new Date().toISOString() };
}

/** Cleans what the person typed. Returns the error message, or the values to save. */
export function cleanProfileInput(body: any): { error: string } | { pub: Partial<PublicProfile>; priv: PrivateProfile } {
  const phone = text(body.phone, 24);
  if (phone && !isPhone(phone)) return { error: "Numéro de téléphone invalide." };
  const emergencyPhone = text(body.emergencyPhone, 24);
  if (emergencyPhone && !isPhone(emergencyPhone)) return { error: "Le téléphone de la personne à prévenir est invalide." };
  const idType = text(body.idType, 40);
  if (idType && !(ID_TYPES as readonly string[]).includes(idType)) return { error: "Type de pièce d'identité invalide." };
  const dob = body.dateOfBirth ? date(body.dateOfBirth) : "";
  if (body.dateOfBirth && !dob) return { error: "Date de naissance invalide." };
  if (dob) {
    const age = (Date.now() - new Date(`${dob}T12:00:00`).getTime()) / (365.25 * 86_400_000);
    if (age < 16 || age > 100) return { error: "Date de naissance invraisemblable." };
  }
  const expiry = body.idExpiry ? date(body.idExpiry) : "";
  if (body.idExpiry && !expiry) return { error: "Date d'expiration invalide." };
  return {
    pub: { phone },
    priv: {
      dateOfBirth: dob,
      address: text(body.address, 200),
      idType,
      idNumber: text(body.idNumber, 40),
      idExpiry: expiry,
      emergencyName: text(body.emergencyName, 80),
      emergencyPhone,
    },
  };
}
