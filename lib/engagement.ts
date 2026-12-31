import { sealSvg } from "@/lib/seals";

/** The engagement form of a member of staff (hiring form). Types, choices and the printable document. */
export type EngagementStatus = "draft" | "signed" | "ended";

export const ENGAGEMENT_STATUS_LABELS: Record<EngagementStatus, string> = { draft: "Brouillon", signed: "Signé · en cours", ended: "Terminé" };

export const CONTRACT_TYPES = ["Contrat à durée indéterminée", "Contrat à durée déterminée", "Période d'essai", "Stage", "Prestation de services"] as const;
export const PAYMENT_MODES = ["Espèces", "Mobile money", "Virement bancaire"] as const;
export const MOBILE_OPERATORS = ["Airtel Money", "Orange Money", "M-Pesa (Vodacom)", "Africell Money", "Autre"] as const;
/** The details to pay a person: bank account (transfer) or mobile money number, according to the mode of payment. */
export const PAYMENT_DETAIL_KEYS = ["bankName", "bankAccount", "accountHolder", "mobileOperator", "mobileNumber", "mobileHolder"] as const;
export type PaymentDetailKey = (typeof PAYMENT_DETAIL_KEYS)[number];
/** Keeps only the details that belong to the mode (a bank account is not kept for a mobile money payment). */
export const paymentDetailsFor = (mode: string, d: Partial<Record<PaymentDetailKey, string>>): Record<PaymentDetailKey, string> => {
  const bank = mode === "Virement bancaire";
  const mobile = mode === "Mobile money";
  return {
    bankName: bank ? d.bankName || "" : "", bankAccount: bank ? d.bankAccount || "" : "", accountHolder: bank ? d.accountHolder || "" : "",
    mobileOperator: mobile ? d.mobileOperator || "" : "", mobileNumber: mobile ? d.mobileNumber || "" : "", mobileHolder: mobile ? d.mobileHolder || "" : "",
  };
};
export const MARITAL_STATUS = ["Célibataire", "Marié(e)", "Divorcé(e)", "Veuf / Veuve"] as const;
export const DOCUMENTS_RECEIVED = ["Curriculum vitae", "Copie de la pièce d'identité", "Photos d'identité", "Copies des diplômes et attestations", "Certificat de bonne vie et mœurs", "Attestation de résidence"] as const;

export interface SalaryChange {
  fromMonth: string; // YYYY-MM: the first month paid at the new salary
  amount: string;
  currency: "USD" | "CDF";
  reason?: string;
  by?: string;
}

/** The base salary in force for a month: the starting salary of the form, then each change whose month has come. */
export function salaryFor(e: { salaryAmount: string; salaryCurrency: "USD" | "CDF"; salaryHistory?: SalaryChange[] }, month: string): { amount: number; currency: "USD" | "CDF" } {
  let amount = Number(e.salaryAmount);
  let currency = e.salaryCurrency;
  for (const c of [...(e.salaryHistory || [])].sort((a, b) => a.fromMonth.localeCompare(b.fromMonth))) {
    if (c.fromMonth <= month) {
      amount = Number(c.amount);
      currency = c.currency;
    }
  }
  return { amount, currency };
}

export interface Engagement {
  id: string;
  number?: string;
  status: EngagementStatus;
  lastName: string;
  middleName: string;
  firstName: string;
  gender: "M" | "F" | "";
  dateOfBirth: string;
  placeOfBirth: string;
  nationality: string;
  maritalStatus: string;
  address: string;
  phone: string;
  email: string;
  idType: string;
  idNumber: string;
  jobTitle: string;
  department: string;
  supervisor: string;
  workplace: string;
  contractType: string;
  startDate: string;
  endDate: string;
  probationMonths: string;
  schedule: string;
  salaryAmount: string;
  salaryCurrency: "USD" | "CDF";
  paymentMode: string;
  bankName?: string;
  bankAccount?: string;
  accountHolder?: string;
  mobileOperator?: string;
  mobileNumber?: string;
  mobileHolder?: string;
  benefits: string;
  documents: string[];
  particularClauses: string;
  staffUid?: string;
  /** Changes of the base salary (avenants): each applies from its month. The salary written on the form is the starting one. */
  salaryHistory?: SalaryChange[];
  /** The staff matricule (BM-0001), given automatically; empty when the person has no account. */
  employeeNo?: string;
  createdByName?: string;
  createdAt?: string;
  signedAt?: string;
  endedAt?: string;
  endReason?: string;
}

export const emptyEngagement = (): Omit<Engagement, "id" | "status"> => ({
  lastName: "", middleName: "", firstName: "", gender: "", dateOfBirth: "", placeOfBirth: "", nationality: "Congolaise", maritalStatus: "", address: "", phone: "", email: "", idType: "", idNumber: "",
  jobTitle: "", department: "academia", supervisor: "", workplace: "Lubumbashi", contractType: CONTRACT_TYPES[0], startDate: "", endDate: "", probationMonths: "", schedule: "Du lundi au vendredi, de 9 h 30 à 17 h",
  salaryAmount: "", salaryCurrency: "USD", paymentMode: "", bankName: "", bankAccount: "", accountHolder: "", mobileOperator: "", mobileNumber: "", mobileHolder: "", benefits: "", documents: [], particularClauses: "",
});

export const ENGAGEMENT_REQUIRED: { key: keyof Engagement; label: string }[] = [
  { key: "lastName", label: "Nom" },
  { key: "firstName", label: "Prénom" },
  { key: "jobTitle", label: "Poste" },
  { key: "contractType", label: "Type de contrat" },
  { key: "startDate", label: "Date de début" },
];
export const engagementMissing = (e: Partial<Engagement>) => ENGAGEMENT_REQUIRED.filter((f) => !e[f.key]).map((f) => f.label);

const DEPT: Record<string, string> = { academia: "BM Academia", communication: "BM Communication", domestica: "BM Domestica", events: "BM Events", rh: "Ressources Humaines", direction: "Direction Générale" };
const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
const fr = (iso?: string) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");

/** The printable engagement form (A4). `signature` is the signature picture of the person who signs for the company, when there is one. */
export function engagementHtml(e: Partial<Engagement>, opts: { origin: string; signature?: string }): string {
  const row = (k: string, v?: string) => `<tr><td class="k">${esc(k)}</td><td class="v">${v ? esc(v) : "&nbsp;"}</td></tr>`;
  const name = `${e.lastName || ""} ${e.middleName || ""} ${e.firstName || ""}`.replace(/\s+/g, " ").trim().toUpperCase();
  const salary = e.salaryAmount ? `${Number(e.salaryAmount).toLocaleString("fr-FR")} ${e.salaryCurrency === "CDF" ? "FC" : "$"} par mois` : "";
  const docs = (DOCUMENTS_RECEIVED as readonly string[]).map((d) => `<li><span class="box">${(e.documents || []).includes(d) ? "✔" : ""}</span> ${esc(d)}</li>`).join("");
  const sig = opts.signature && /^data:image\//.test(opts.signature) ? `<img class="sig" src="${esc(opts.signature)}" alt="">` : "";
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Formulaire d'engagement ${esc(e.number || "")}</title><style>
@page{size:A4;margin:14mm}
*{box-sizing:border-box}
body{font-family:Arial,Helvetica,sans-serif;color:#1b1b22;font-size:11.5px;line-height:1.45;margin:0;padding:18px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.bar{position:fixed;top:0;left:0;right:0;background:#7a1f2b;color:#fff;padding:10px 16px;display:flex;gap:12px;align-items:center;font-size:13px}
.bar button{background:#fff;color:#7a1f2b;border:0;border-radius:8px;padding:8px 14px;font-weight:700;cursor:pointer}
.sheet{max-width:760px;margin:46px auto 0}
.head{display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid #7a1f2b;padding-bottom:10px}
.head img{height:46px}.head .co{font-weight:800;font-size:15px;letter-spacing:.06em;text-transform:uppercase;color:#7a1f2b}.head small{display:block;font-weight:400;font-size:10px;color:#666;letter-spacing:.02em;text-transform:none;margin-top:2px}
.ref{text-align:right;font-size:10.5px;color:#555}.ref b{display:block;font-size:13px;color:#1b1b22}
h1{text-align:center;margin:16px 0 2px;font-size:19px;letter-spacing:.18em;text-transform:uppercase;color:#7a1f2b}
.sub{text-align:center;color:#666;margin-bottom:12px;font-size:11px}
h2{font-size:11.5px;letter-spacing:.14em;text-transform:uppercase;background:#f4eaec;color:#7a1f2b;padding:5px 9px;margin:14px 0 4px;border-left:4px solid #7a1f2b}
table{width:100%;border-collapse:collapse}
td{padding:4px 8px;border-bottom:1px solid #e3dde0;vertical-align:top}
td.k{width:30%;color:#6a6a74}td.v{font-weight:700}
.two{display:grid;grid-template-columns:1fr 1fr;gap:0 18px}
ul.docs{list-style:none;padding:0;margin:4px 0;columns:2}ul.docs li{margin:3px 0}.box{display:inline-block;width:13px;height:13px;border:1.4px solid #7a1f2b;border-radius:2px;text-align:center;line-height:11px;font-size:11px;color:#7a1f2b;vertical-align:-2px}
ol.c{margin:4px 0 0 16px;padding:0}ol.c li{margin:3px 0}
.sign{display:flex;justify-content:space-between;gap:24px;margin-top:22px}
.sign>div{flex:1;border:1px solid #d9d2d5;border-radius:6px;padding:10px 12px;height:118px;position:relative}
.sign b{display:block;font-size:10.5px;letter-spacing:.08em;text-transform:uppercase;color:#7a1f2b}
.sign em{position:absolute;left:12px;bottom:8px;font-style:normal;font-size:10px;color:#777}
.sign .sig{position:absolute;left:14px;top:28px;max-height:50px;max-width:46%;mix-blend-mode:multiply}
.sign .seal{position:absolute;right:8px;top:18px;width:78px;height:78px;opacity:.85}
.foot{margin-top:14px;text-align:center;font-size:9.5px;color:#888}
@media print{.bar{display:none}.sheet{margin:0 auto}body{padding:0}}
</style></head><body>
<div class="bar"><button onclick="window.print()">Imprimer / Enregistrer en PDF</button><span>Format A4 · dans la fenêtre d'impression, laissez l'échelle à 100 %.</span></div>
<div class="sheet">
<div class="head"><div style="display:flex;gap:12px;align-items:center"><img src="${esc(opts.origin)}/logo-bm-red.png" alt=""><div class="co">Brightened Mind Corporation<small>Kasumbalesa, route Lubumbashi, bâtiment Guy Ceta · bmcorporation-cd.com</small></div></div><div class="ref">Formulaire n°<b>${esc(e.number || "—")}</b></div></div>
<h1>Formulaire d'engagement</h1>
<div class="sub">Engagement d'un membre du personnel</div>

<h2>1. Identité de l'agent</h2>
<table>${row("Nom, postnom et prénom", name)}${e.employeeNo ? row("Matricule", e.employeeNo) : ""}${row("Sexe", e.gender === "M" ? "Masculin" : e.gender === "F" ? "Féminin" : "")}${row("Date et lieu de naissance", [fr(e.dateOfBirth), e.placeOfBirth].filter(Boolean).join(" à "))}${row("Nationalité", e.nationality)}${row("État civil", e.maritalStatus)}${row("Adresse de résidence", e.address)}${row("Téléphone", e.phone)}${row("E-mail", e.email)}${row("Pièce d'identité", [e.idType, e.idNumber].filter(Boolean).join(" n° "))}</table>

<h2>2. Poste et conditions d'engagement</h2>
<table>${row("Poste occupé", e.jobTitle)}${row("Département", DEPT[e.department || ""] || "")}${row("Supérieur hiérarchique", e.supervisor)}${row("Lieu de travail", e.workplace)}${row("Type de contrat", e.contractType)}${row("Date de début", fr(e.startDate))}${e.endDate ? row("Date de fin", fr(e.endDate)) : ""}${e.probationMonths ? row("Période d'essai", `${e.probationMonths} mois`) : ""}${row("Horaires de travail", e.schedule)}</table>

<h2>3. Rémunération</h2>
<table>${row("Rémunération convenue", salary)}${row("Mode de paiement", e.paymentMode)}${e.paymentMode === "Virement bancaire" ? row("Banque", e.bankName) + row("Numéro de compte", e.bankAccount) + row("Titulaire du compte", e.accountHolder) : ""}${e.paymentMode === "Mobile money" ? row("Opérateur mobile money", e.mobileOperator) + row("Numéro de téléphone", e.mobileNumber) + row("Titulaire du compte", e.mobileHolder) : ""}${row("Autres avantages", e.benefits)}</table>

<h2>4. Pièces remises par l'agent</h2>
<ul class="docs">${docs}</ul>

<h2>5. Engagements de l'agent</h2>
<ol class="c">
<li>Respecter le règlement intérieur, les procédures et les consignes de l'entreprise.</li>
<li>Garder confidentielles les informations de l'entreprise, de ses clients et de ses étudiants, pendant et après son engagement.</li>
<li>Utiliser avec soin et pour le seul compte de l'entreprise son compte sur la plateforme, son matériel et sa carte de service, et les restituer à la fin de l'engagement.</li>
<li>Accepter que ses actions sur la plateforme soient enregistrées (traçabilité).</li>
<li>Déclarer sans délai à l'administration tout changement de ses coordonnées.</li>
</ol>
${e.particularClauses ? `<h2>6. Clauses particulières</h2><p>${esc(e.particularClauses).replace(/\n/g, "<br>")}</p>` : ""}

<div class="sign">
<div><b>L'agent</b><span style="font-size:10px;color:#666">Lu et approuvé</span><em>Nom, date et signature</em></div>
<div><b>Pour l'entreprise</b>${sig}<div class="seal">${sealSvg("company", { size: 120, idPrefix: "eng-seal" })}</div><em>Le Directeur Général / l'administration</em></div>
</div>
<p class="foot">Fait à Lubumbashi, le ${esc(fr(e.signedAt) || "____ / ____ / ________")} · Document établi en deux exemplaires, un pour chaque partie.</p>
</div></body></html>`;
}
