import QRCode from "qrcode";
import { sealSvg } from "@/lib/seals";

/** The public address that a scanned card opens (always the real site, even when the card is drawn on a test machine). */
const SITE = "https://bmcorporation-cd.com";

/** The QR code as a small SVG (one square per dark module). It opens the verification page with the number and the code already filled in. */
export function qrSvg(text: string): string {
  const qr = QRCode.create(text, { errorCorrectionLevel: "M" });
  const n = qr.modules.size;
  let d = "";
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (qr.modules.get(y, x)) d += `M${x} ${y}h1v1h-1z`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges" role="img" aria-label="QR code de vérification"><path d="${d}" fill="#16161d"/></svg>`;
}

export const verificationUrl = (c: { number?: string; verifyCode?: string }) =>
  c.number && c.verifyCode ? `${SITE}/verification?n=${encodeURIComponent(c.number)}&c=${encodeURIComponent(c.verifyCode)}` : `${SITE}/verification`;

/** Service cards: the staff card of Brightened Mind Corporation. Types, rules and the drawing of the card (shared by the preview and the print). */
export type CardStatus = "submitted" | "approved" | "issued" | "refused" | "revoked" | "withdrawn";

export const CARD_STATUS_LABELS: Record<CardStatus, string> = {
  submitted: "En attente d'approbation",
  approved: "Approuvée · à imprimer",
  issued: "Émise",
  refused: "Refusée",
  revoked: "Révoquée",
  withdrawn: "Retirée",
};

/** What is printed on the card. Everything here is visible to whoever holds the card. */
export interface ServiceCard {
  id: string;
  status: CardStatus;
  /** BMC-2026-0001, given by the administration when the card is approved. */
  number?: string;
  /** Printed on the back; needed with the number to check the card publicly (numbers alone follow each other and could be listed). */
  verifyCode?: string;
  lastName: string;
  middleName: string;
  firstName: string;
  jobTitle: string;
  department: string;
  employeeNo?: string;
  phone?: string;
  photoUrl?: string;
  holderUid?: string;
  validUntil?: string;
  issuedAt?: string;
  printCount?: number;
  requestedByName?: string;
  requestedByUid?: string;
  requestedAt?: string;
  decidedByName?: string;
  decidedAt?: string;
  decisionNote?: string;
  /** Created by the administration itself (no request). */
  direct?: boolean;
}

export const CARD_FIELDS_REQUIRED: { key: keyof ServiceCard; label: string }[] = [
  { key: "lastName", label: "Nom" },
  { key: "firstName", label: "Prénom" },
  { key: "jobTitle", label: "Poste occupé" },
  { key: "department", label: "Département" },
  { key: "photoUrl", label: "Photo" },
];

export const cardMissing = (c: Partial<ServiceCard>): string[] => CARD_FIELDS_REQUIRED.filter((f) => !c[f.key]).map((f) => f.label);

const DEPT_COLOR: Record<string, string> = { academia: "#c0394d", communication: "#6366f1", domestica: "#10b981", events: "#f59e0b", rh: "#c0394d" };
const DEPT_LABEL: Record<string, string> = { academia: "BM Academia", communication: "BM Communication", domestica: "BM Domestica", events: "BM Events", rh: "Ressources Humaines", direction: "Direction Générale" };

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
const fr = (iso?: string) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");
/** Only addresses of this site, an upload host or an inline picture may be put in an <img>. */
const safeSrc = (u?: string) => (u && /^(https:\/\/|\/|data:image\/)/.test(u) ? u : "");

export const CARD_CSS = `
.bmc{--ink:#16161d;position:relative;width:40em;height:25.23em;border-radius:1.5em;overflow:hidden;font-family:Arial,Helvetica,sans-serif;color:var(--ink);background:#fff;box-sizing:border-box;line-height:1.25}
.bmc *{box-sizing:border-box;margin:0;padding:0}
.bmc .guil{position:absolute;inset:0;background:repeating-radial-gradient(circle at 88% 78%,rgba(122,31,43,.055) 0 .12em,transparent .12em .55em),repeating-radial-gradient(circle at 12% 120%,rgba(122,31,43,.04) 0 .1em,transparent .1em .5em)}
.bmc .band{position:absolute;left:0;top:0;right:0;height:8.4em;background:linear-gradient(112deg,#8a2433 0%,#5a1220 55%,#3b0a14 100%);clip-path:polygon(0 0,100% 0,100% 58%,0 100%)}
.bmc .band:after{content:"";position:absolute;inset:0;background:repeating-linear-gradient(115deg,rgba(255,255,255,.05) 0 .15em,transparent .15em .7em)}
.bmc .logo{position:absolute;left:2em;top:1.35em;height:3.5em;display:flex;align-items:center;gap:.8em;color:#fff}
.bmc .logo img{height:3.5em;width:auto;display:block}
.bmc .logo b{display:block;font-size:1.02em;letter-spacing:.12em;font-weight:800;text-transform:uppercase}
.bmc .logo small{display:block;font-size:.62em;letter-spacing:.3em;opacity:.8;margin-top:.35em;text-transform:uppercase}
.bmc .kind{position:absolute;right:2.78em;top:2.08em;text-align:right;color:#fff;font-size:.72em;letter-spacing:.32em;font-weight:700;text-transform:uppercase;opacity:.95}
.bmc .kind span{display:block;font-size:.8em;letter-spacing:.2em;opacity:.7;margin-top:.5em;font-weight:500}
.bmc .photo{position:absolute;left:2em;top:6.1em;width:9.2em;height:11.9em;border-radius:.9em;overflow:hidden;background:#e9e6e8;border:.32em solid #fff;box-shadow:0 .25em .9em rgba(0,0,0,.28),0 0 0 .1em #7a1f2b}
.bmc .photo img{width:100%;height:100%;object-fit:cover;display:block}
.bmc .photo i{position:absolute;inset:0;display:flex;align-items:flex-end;justify-content:center;background:linear-gradient(#efecee,#d9d4d7)}
.bmc .photo i:before{content:"";width:5.2em;height:5.2em;border-radius:50%;background:#bdb6ba;position:absolute;top:2.2em}
.bmc .photo i:after{content:"";width:8em;height:4.6em;border-radius:4em 4em 0 0;background:#bdb6ba}
.bmc .who{position:absolute;left:12.9em;right:2em;top:8.9em}
.bmc .who .ln{font-size:1.5em;font-weight:800;letter-spacing:.02em;text-transform:uppercase;color:#1b1b22;line-height:1.1}
.bmc .who .fn{font-size:1.32em;font-weight:600;margin-top:.15em;color:#35353f}
.bmc .who .job{margin-top:.7em;font-size:1.04em;font-weight:800;color:#7a1f2b;letter-spacing:.02em}
.bmc .who .dep{display:inline-block;margin-top:.45em;padding:.22em .8em;border-radius:2em;font-size:.76em;font-weight:700;letter-spacing:.1em;text-transform:uppercase;color:#fff}
.bmc .meta{position:absolute;left:17.9em;right:2.8em;top:23.7em;display:flex;gap:2.2em;font-size:.72em}
.bmc .meta div span{display:block;font-size:.78em;letter-spacing:.14em;text-transform:uppercase;color:#7b7b86;font-weight:700}
.bmc .meta div b{display:block;font-size:1.12em;margin-top:.15em;font-variant-numeric:tabular-nums;letter-spacing:.03em}
.bmc .foot{position:absolute;left:0;right:0;bottom:0;height:3.1em;display:flex;align-items:center;justify-content:space-between;padding:0 2.95em;font-size:.68em;color:#fff;font-weight:600;letter-spacing:.06em}
.bmc .seal{position:absolute;right:1.4em;bottom:2.5em;width:5em;height:5em;opacity:.85}
.bmc .qr{position:absolute;right:2em;bottom:3.2em;width:5.6em;height:5.6em;background:#fff;border-radius:.55em;padding:.45em;box-shadow:0 0 0 .1em rgba(122,31,43,.28),0 .2em .6em rgba(0,0,0,.12)}
.bmc .qr svg{width:100%;height:100%;display:block}
.bmc .seal svg{width:100%;height:100%}
.bmc.back{background:linear-gradient(150deg,#2b0a11 0%,#4a0f1a 60%,#6c1a29 100%);color:#fff}
.bmc.back .guil{background:repeating-radial-gradient(circle at 10% 90%,rgba(255,255,255,.05) 0 .12em,transparent .12em .55em)}
.bmc.back .strip{position:absolute;left:0;right:0;top:2.1em;height:3.1em;background:linear-gradient(#0d0d10,#1b1b22)}
.bmc.back .text{position:absolute;left:2.7em;right:2.7em;top:8.4em;font-size:.74em;line-height:1.45;color:rgba(255,255,255,.88)}
.bmc.back .text b{color:#fff}
.bmc.back .contact{position:absolute;left:2.85em;top:18em;font-size:.7em;line-height:1.55;color:rgba(255,255,255,.78)}
.bmc.back .contact b{display:block;color:#fff;letter-spacing:.14em;text-transform:uppercase;font-size:.9em;margin-bottom:.3em}
.bmc.back .sigs{position:absolute;left:2em;right:2em;bottom:3.4em;display:flex;align-items:flex-end}
.bmc.back .sig{flex:1;background:rgba(255,255,255,.96);border-radius:.6em;height:7.4em;position:relative;color:#444;font-size:.6em}
.bmc.back .sig em{position:absolute;left:1.5em;bottom:.8em;font-style:normal;letter-spacing:.06em}
.bmc.back .verify{position:absolute;left:0;right:0;bottom:0;height:3.9em;display:flex;align-items:center;justify-content:space-between;padding:0 3.1em;background:rgba(0,0,0,.35);font-size:.64em;color:rgba(255,255,255,.85);letter-spacing:.05em}
.bmc.back .verify b{color:#fff;letter-spacing:.1em}
.bmc.back .seal{right:2em;bottom:auto;top:11.6em;width:6.2em;height:6.2em;opacity:.55;filter:brightness(0) invert(1)}
.bmc.back .sig img{position:absolute;left:50%;top:.3em;transform:translateX(-50%);max-height:5.3em;max-width:80%;mix-blend-mode:multiply}
`;

export interface CardRenderOptions {
  /** Absolute address of the site, needed when the card is printed in a new window. */
  origin?: string;
  /** Shows a mention instead of a missing number / date (preview before approval). */
  preview?: boolean;
  /** The holder's own signature (a picture), put in the "Signature du titulaire" box on the back. */
  holderSignature?: string;
}

function frontHtml(c: Partial<ServiceCard>, o: CardRenderOptions): string {
  const origin = o.origin ?? "";
  const color = DEPT_COLOR[c.department || ""] || "#c0394d";
  const photo = safeSrc(c.photoUrl);
  const number = c.number || (o.preview ? "à l'approbation" : "—");
  const valid = fr(c.validUntil);
  const validText = valid ? `Valable jusqu'au ${valid}` : o.preview ? "Validité fixée à l'approbation" : "—";
  return `<div class="bmc front"><div class="guil"></div><div class="band"></div>
<div class="logo"><img src="${origin}/logo-bm-white.png" alt=""><div><b>Brightened Mind</b><small>Corporation</small></div></div>
<div class="kind">Carte de service<span>Service card</span></div>
<div class="photo">${photo ? `<img src="${esc(photo)}" alt="">` : "<i></i>"}</div>
<div class="who"><div class="ln">${esc(`${c.lastName || "NOM"} ${c.middleName || ""}`.trim())}</div><div class="fn">${esc(c.firstName || "Prénom")}</div>
<div class="job">${esc(c.jobTitle || "Poste occupé")}</div><span class="dep" style="background:${color}">${esc(DEPT_LABEL[c.department || ""] || "Département")}</span></div>
<div class="meta"><div><span>N° de carte</span><b>${esc(number)}</b></div><div><span>Matricule</span><b>${esc(c.employeeNo || (o.preview ? "automatique" : "—"))}</b></div></div>
<div class="qr">${qrSvg(verificationUrl(c))}</div>
<div class="foot" style="background:linear-gradient(90deg,${color},#4a0f1a)"><span>${esc(validText)}</span><span>bmcorporation-cd.com</span></div></div>`;
}

function backHtml(c: Partial<ServiceCard>, o: CardRenderOptions): string {
  const sig = safeSrc(o.holderSignature);
  return `<div class="bmc back"><div class="guil"></div><div class="strip"></div>
<div class="text"><b>Cette carte est strictement personnelle</b> et reste la propriété de Brightened Mind Corporation. Elle atteste que son titulaire fait partie du personnel de l'entreprise. En cas de perte ou de vol, prévenir immédiatement l'administration. Si vous trouvez cette carte, merci de la rapporter à l'adresse ci-dessous.</div>
<div class="contact"><b>Brightened Mind Corporation</b>Kasumbalesa, route Lubumbashi, bâtiment Guy Ceta<br>+243 988 830 799 · info@bmcorporation-cd.com<br>bmcorporation-cd.com</div>
<div class="seal">${sealSvg("company", { size: 140, idPrefix: `cs-${esc(c.id || "p")}-b` })}</div>
<div class="sigs"><div class="sig">${sig ? `<img src="${esc(sig)}" alt="">` : ""}<em>Signature du titulaire</em></div></div>
<div class="verify"><span>Vérifier : bmcorporation-cd.com/verification</span><b>${esc(c.number ? `${c.number} · ${c.verifyCode || ""}` : "N° à l'approbation")}</b></div></div>`;
}

/** The two faces of the card as HTML (without the style). The same drawing is used for the preview and for the print. */
export function cardFaces(c: Partial<ServiceCard>, o: CardRenderOptions = {}): { front: string; back: string } {
  return { front: frontHtml(c, o), back: backHtml(c, o) };
}

/** A page ready to print on a card printer: page 1 the front, page 2 the back, at the real size (85,6 × 54 mm). */
export function printableCardsHtml(cards: { card: Partial<ServiceCard>; holderSignature?: string }[], origin: string): string {
  const pages = cards
    .map(({ card, holderSignature }) => {
      const f = cardFaces(card, { origin, holderSignature });
      return `<section class="pg">${f.front}</section><section class="pg">${f.back}</section>`;
    })
    .join("");
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Cartes de service</title><style>
@page{size:85.6mm 54mm;margin:0}
html,body{margin:0;padding:0;background:#fff;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.pg{width:85.6mm;height:54mm;overflow:hidden;page-break-after:always;break-after:page;font-size:2.14mm}
.pg .bmc{border-radius:0;box-shadow:none;width:85.6mm;height:54mm;font-size:inherit}
.bar{position:fixed;top:0;left:0;right:0;padding:10px 16px;background:#7a1f2b;color:#fff;font:14px Arial;z-index:9;display:flex;gap:12px;align-items:center}
.bar button{background:#fff;color:#7a1f2b;border:0;border-radius:8px;padding:8px 14px;font-weight:700;cursor:pointer}
@media print{.bar{display:none}}
@media screen{body{padding-top:54px;background:#ddd}.pg{margin:12px auto;box-shadow:0 2px 12px rgba(0,0,0,.3)}}
${CARD_CSS}
</style></head><body><div class="bar"><button onclick="window.print()">Imprimer</button><span>Format carte 85,6 × 54 mm · page 1 = recto, page 2 = verso · Dans la fenêtre d'impression : marges « Aucune », échelle 100 %.</span></div>${pages}</body></html>`;
}
