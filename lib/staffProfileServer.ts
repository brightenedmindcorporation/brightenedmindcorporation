import "server-only";
import { createHash } from "crypto";
import { FieldValue } from "firebase-admin/firestore";
import { getAdminDb } from "@/lib/firebase-admin";
import { ID_TYPES, idKey, isPhone, missingFields, type PrivateProfile, type PublicProfile } from "@/lib/staffProfile";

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
  const idNumber = text(body.idNumber, 40);
  if (idNumber && !/^[A-Za-z0-9][A-Za-z0-9 ./-]{3,38}[A-Za-z0-9]$/.test(idNumber)) return { error: "Numéro de pièce invalide : 5 à 40 caractères (lettres, chiffres, espaces, points, tirets ou barres)." };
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
      idNumber,
      idExpiry: expiry,
      emergencyName: text(body.emergencyName, 80),
      emergencyPhone,
    },
  };
}

const sha = (b: Buffer) => createHash("sha256").update(b).digest("hex");

async function frontScanHash(uid: string): Promise<string> {
  const d = (await getAdminDb().collection("staffIdScans").doc(`${uid}_front`).get()).data()?.data;
  if (!d) return "";
  const buf: Buffer = Buffer.isBuffer(d) ? d : Buffer.from(d.toUint8Array ? d.toUint8Array() : d);
  return sha(buf);
}

const ID_FIELDS = ["idType", "idNumber", "idExpiry", "dateOfBirth"] as const;
const same = (a: unknown, b: unknown) => String(a ?? "").trim() === String(b ?? "").trim();

/**
 * Writes the typed profile, with the identity safeguards:
 *  - one document number can belong to ONE account only (spaces, dashes and case do not count);
 *  - once the administration has verified the document, the person cannot change the identity fields any more
 *    (they ask the administration), so what was compared with the photo stays what is on file;
 *  - any change by the administration puts the document back to "à vérifier".
 */
export async function applyProfileChange(uid: string, cleaned: { pub: Partial<PublicProfile>; priv: PrivateProfile }, actor: "self" | "admin"): Promise<{ error?: string }> {
  const db = getAdminDb();
  const [pubSnap, privSnap] = await Promise.all([db.collection("staffProfiles").doc(uid).get(), db.collection("staffPrivate").doc(uid).get()]);
  const curPub = (pubSnap.data() || {}) as Partial<PublicProfile>;
  const curPriv = (privSnap.data() || {}) as Record<string, unknown>;
  const changed = ID_FIELDS.some((k) => !same((cleaned.priv as any)[k], curPriv[k]));

  if (curPub.idStatus === "verified" && actor === "self" && changed) {
    return { error: "Votre pièce d'identité a déjà été vérifiée : ces informations ne se modifient plus ici. Demandez-le à l'administration." };
  }
  let key = "";
  if (cleaned.priv.idType && cleaned.priv.idNumber) {
    key = idKey(cleaned.priv.idType, cleaned.priv.idNumber);
    const clash = await db.collection("staffPrivate").where("idKey", "==", key).limit(3).get();
    if (clash.docs.some((d) => d.id !== uid)) return { error: "Cette pièce d'identité est déjà enregistrée pour un autre compte. Vérifiez le numéro, ou contactez l'administration." };
  }
  await Promise.all([
    db.collection("staffProfiles").doc(uid).set(cleaned.pub, { merge: true }),
    db.collection("staffPrivate").doc(uid).set({ ...cleaned.priv, idKey: key, updatedAt: new Date().toISOString() }, { merge: true }),
  ]);
  await syncIdStatus(uid, { changed });
  return {};
}

/**
 * Keeps the document's control state honest after any change of the numbers or of the photo:
 * nothing to control without type, number and front photo; first complete file → "à vérifier"; a verified document whose
 * number, birth date or photo no longer match what was verified → back to "à vérifier"; a rejected one that was corrected → "à vérifier".
 */
export async function syncIdStatus(uid: string, opts: { changed?: boolean } = {}): Promise<void> {
  const db = getAdminDb();
  const [pubSnap, privSnap] = await Promise.all([db.collection("staffProfiles").doc(uid).get(), db.collection("staffPrivate").doc(uid).get()]);
  const pub = (pubSnap.data() || {}) as Partial<PublicProfile>;
  const priv = (privSnap.data() || {}) as Record<string, any>;
  const complete = Boolean(priv.idType && priv.idNumber && pub.hasIdFront);
  let next: "pending" | "" | undefined = undefined;
  if (!complete) {
    if (pub.idStatus) next = "";
  } else if (!pub.idStatus) {
    next = "pending";
  } else if (pub.idStatus === "verified") {
    const v = priv.idVerified || {};
    const now = { idKey: priv.idKey || "", dateOfBirth: priv.dateOfBirth || "", scanHash: await frontScanHash(uid) };
    if (v.idKey !== now.idKey || v.dateOfBirth !== now.dateOfBirth || v.scanHash !== now.scanHash) next = "pending";
  } else if (pub.idStatus === "rejected" && opts.changed) {
    next = "pending";
  }
  if (next === undefined) return;
  const patch: Record<string, unknown> = { idStatus: next || FieldValue.delete() };
  if (next === "pending") Object.assign(patch, { idNote: "", idVerifiedAt: "" });
  await db.collection("staffProfiles").doc(uid).set(patch, { merge: true });
}

/** The administration's decision after comparing the typed data with the photo of the document. */
export async function decideIdentity(uid: string, decision: "verify" | "reject", note: string, byName: string): Promise<{ error?: string }> {
  const db = getAdminDb();
  await syncIdStatus(uid);
  const [pubSnap, privSnap] = await Promise.all([db.collection("staffProfiles").doc(uid).get(), db.collection("staffPrivate").doc(uid).get()]);
  const pub = (pubSnap.data() || {}) as Partial<PublicProfile>;
  const priv = (privSnap.data() || {}) as Record<string, any>;
  if (!(priv.idType && priv.idNumber && pub.hasIdFront)) return { error: "Le dossier d'identité est incomplet : il manque le type, le numéro ou la photo de la pièce." };
  const at = new Date().toISOString();
  if (decision === "verify") {
    await db.collection("staffPrivate").doc(uid).set({ idVerified: { idKey: priv.idKey || "", dateOfBirth: priv.dateOfBirth || "", scanHash: await frontScanHash(uid) } }, { merge: true });
    await db.collection("staffProfiles").doc(uid).set({ idStatus: "verified", idVerifiedAt: at, idVerifiedBy: byName, idNote: note }, { merge: true });
  } else {
    await db.collection("staffProfiles").doc(uid).set({ idStatus: "rejected", idVerifiedAt: at, idVerifiedBy: byName, idNote: note }, { merge: true });
  }
  return {};
}
