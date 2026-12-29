import "server-only";
import { randomBytes } from "crypto";
import { getAdminDb } from "@/lib/firebase-admin";
import { ensureStaffMatricule, nextMatricule } from "@/lib/matriculeServer";
import type { ServiceCard } from "@/lib/serviceCard";

const iso = (v: any): string => (v?.toDate ? v.toDate().toISOString() : v ? String(v) : "");
const text = (v: unknown, max: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, max);

export function toCard(id: string, d: any): ServiceCard {
  return {
    id,
    status: d.status,
    number: d.number || undefined,
    verifyCode: d.verifyCode || undefined,
    lastName: d.lastName || "",
    middleName: d.middleName || "",
    firstName: d.firstName || "",
    jobTitle: d.jobTitle || "",
    department: d.department || "",
    employeeNo: d.employeeNo || undefined,
    phone: d.phone || undefined,
    photoUrl: d.photoUrl || undefined,
    holderUid: d.holderUid || undefined,
    validUntil: d.validUntil || undefined,
    issuedAt: iso(d.issuedAt) || undefined,
    printCount: d.printCount || 0,
    requestedByName: d.requestedByName || undefined,
    requestedByUid: d.requestedByUid || undefined,
    requestedAt: iso(d.requestedAt) || undefined,
    decidedByName: d.decidedByName || undefined,
    decidedAt: iso(d.decidedAt) || undefined,
    decisionNote: d.decisionNote || undefined,
    direct: Boolean(d.direct),
  };
}

/** The fields the person typed, cleaned. Returns an error message or the values. */
export function cleanCardInput(body: any): { error: string } | { fields: Record<string, string> } {
  const f = {
    lastName: text(body.lastName, 40).toUpperCase(),
    middleName: text(body.middleName, 40).toUpperCase(),
    firstName: text(body.firstName, 40),
    jobTitle: text(body.jobTitle, 80),
    phone: text(body.phone, 24),
    photoUrl: text(body.photoUrl, 300),
    holderUid: text(body.holderUid, 128),
  };
  if (!f.lastName) return { error: "Indiquez le nom." };
  if (!f.firstName) return { error: "Indiquez le prénom." };
  if (!f.jobTitle) return { error: "Indiquez le poste occupé." };
  if (f.photoUrl && !/^https:\/\/res\.cloudinary\.com\//.test(f.photoUrl)) return { error: "Photo invalide : envoyez-la depuis le formulaire." };
  if (!f.photoUrl) return { error: "La photo du titulaire est obligatoire." };
  return { fields: f };
}

/** BMC-2026-0001, BMC-2026-0002… never reused. */
export async function nextCardNumber(): Promise<string> {
  const db = getAdminDb();
  const ref = db.collection("counters").doc("serviceCards");
  const year = new Date().getFullYear();
  const n = await db.runTransaction(async (tx) => {
    const data = ((await tx.get(ref)).data() || {}) as { year?: number; n?: number };
    const next = data.year === year ? (data.n || 0) + 1 : 1;
    tx.set(ref, { year, n: next }, { merge: true });
    return next;
  });
  return `BMC-${year}-${String(n).padStart(4, "0")}`;
}

/** 6 characters, no look-alikes (0/O, 1/I): about a billion combinations, so numbers cannot be walked through. */
export function newVerifyCode(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(6);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

/**
 * The matricule printed on a card: the one of the holder's staff account when the card is made for a member of the team,
 * otherwise a new one (an outside person). Automatic: nobody types it.
 */
export async function matriculeForCard(holderUid?: string): Promise<string> {
  if (holderUid) {
    const m = await ensureStaffMatricule(holderUid);
    if (m) return m;
  }
  return nextMatricule();
}

const norm = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);

/**
 * A card typed by hand (no person picked from the team) is linked to the member of the team it obviously belongs to:
 * only when exactly ONE active account carries all the first and last names of the card. Two people with the same names,
 * or no match, leave the card as it is.
 */
export async function findHolderByName(card: { firstName?: string; lastName?: string; middleName?: string }, staffDocs: { id: string; name?: string; active?: boolean; role?: string }[]): Promise<string | null> {
  const wanted = [...norm(card.lastName || ""), ...norm(card.firstName || "")];
  if (wanted.length < 2) return null;
  const hits = staffDocs.filter((s) => s.active !== false && s.role !== "auditor" && wanted.every((w) => norm(s.name || "").includes(w)));
  return hits.length === 1 ? hits[0].id : null;
}

export const addMonths = (months: number) => {
  const d = new Date();
  d.setMonth(d.getMonth() + months);
  return d.toISOString().slice(0, 10);
};
export const isDate = (v: unknown) => /^\d{4}-\d{2}-\d{2}$/.test(String(v)) && !isNaN(new Date(`${v}T12:00:00`).getTime());
