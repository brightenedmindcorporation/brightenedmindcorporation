/** The personal file of a team member: shared by the server and the profile form (no secrets in this file). */
export const ID_TYPES = ["Carte d'électeur", "Passeport", "Permis de conduire", "Carte de service", "Autre pièce officielle"] as const;

/** Shown to everyone in the team (name card, team list). */
export interface PublicProfile {
  photoUrl?: string;
  phone?: string;
  hasIdFront?: boolean;
  hasIdBack?: boolean;
  /** A signature is registered: it is put on the receipts this person establishes. */
  hasSignature?: boolean;
  complete: boolean;
  updatedAt?: string;
}

/** Confidential: only the person and the Directeur Général can read it, and every reading by the DG is written in the trail. */
export interface PrivateProfile {
  dateOfBirth?: string;
  address?: string;
  idType?: string;
  idNumber?: string;
  idExpiry?: string;
  emergencyName?: string;
  emergencyPhone?: string;
}

export const REQUIRED_LABELS: { key: string; label: string }[] = [
  { key: "photo", label: "Photo d'identité" },
  { key: "phone", label: "Numéro de téléphone" },
  { key: "dateOfBirth", label: "Date de naissance" },
  { key: "address", label: "Adresse" },
  { key: "idType", label: "Type de pièce d'identité" },
  { key: "idNumber", label: "Numéro de la pièce d'identité" },
  { key: "idFront", label: "Photo de la pièce d'identité (recto)" },
  { key: "emergencyName", label: "Personne à prévenir (nom)" },
  { key: "emergencyPhone", label: "Personne à prévenir (téléphone)" },
];

/** The list of what is still missing (empty = the file is complete). */
export function missingFields(pub: Partial<PublicProfile>, priv: Partial<PrivateProfile>): string[] {
  const have: Record<string, boolean> = {
    photo: Boolean(pub.photoUrl),
    phone: Boolean(pub.phone),
    dateOfBirth: Boolean(priv.dateOfBirth),
    address: Boolean(priv.address),
    idType: Boolean(priv.idType),
    idNumber: Boolean(priv.idNumber),
    idFront: Boolean(pub.hasIdFront),
    emergencyName: Boolean(priv.emergencyName),
    emergencyPhone: Boolean(priv.emergencyPhone),
  };
  return REQUIRED_LABELS.filter((r) => !have[r.key]).map((r) => r.label);
}

export const isPhone = (v: string) => /^\+?[0-9 ().-]{8,20}$/.test(v) && v.replace(/\D/g, "").length >= 8;
