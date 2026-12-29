import { sealSvg } from "@/lib/seals";
import type { Engagement } from "@/lib/engagement";

const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c] as string);
const fr = (iso?: string) => (iso && /^\d{4}-\d{2}-\d{2}/.test(iso) ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");
const DEPT: Record<string, string> = { academia: "BM Academia", communication: "BM Communication", domestica: "BM Domestica", events: "BM Events", rh: "Ressources Humaines", direction: "Direction Générale" };

/** The work certificate (attestation de travail), A4, numbered. Says what is true of the engagement; never the salary. */
export function workCertificateHtml(e: Partial<Engagement>, opts: { origin: string; number: string; issuedAt: string; signerName: string; signerTitle: string; signature?: string }): string {
  const civility = e.gender === "F" ? "Madame" : "Monsieur";
  const past = e.status === "ended";
  const end = past ? e.endedAt || e.endDate : "";
  const name = `${e.lastName || ""} ${e.middleName || ""} ${e.firstName || ""}`.replace(/\s+/g, " ").trim().toUpperCase();
  const born = [fr(e.dateOfBirth) && `né(e) le ${fr(e.dateOfBirth)}`, e.placeOfBirth && `à ${e.placeOfBirth}`].filter(Boolean).join(" ");
  const sig = opts.signature && /^data:image\//.test(opts.signature) ? `<img class="sig" src="${esc(opts.signature)}" alt="">` : "";
  return `<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Attestation de travail ${esc(opts.number)}</title><style>
@page{size:A4;margin:16mm}*{box-sizing:border-box}
body{font-family:Georgia,'Times New Roman',serif;color:#1b1b22;font-size:14px;line-height:1.8;margin:0;padding:18px;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.bar{position:fixed;top:0;left:0;right:0;background:#7a1f2b;color:#fff;padding:10px 16px;display:flex;gap:12px;align-items:center;font:13px Arial}.bar button{background:#fff;color:#7a1f2b;border:0;border-radius:8px;padding:8px 14px;font-weight:700;cursor:pointer}
.sheet{max-width:720px;margin:46px auto 0;border:2px solid #7a1f2b;padding:34px 40px;position:relative}
.head{display:flex;justify-content:space-between;align-items:center;border-bottom:3px solid #7a1f2b;padding-bottom:12px;font-family:Arial}.head img{height:48px}
.co{font-weight:800;font-size:15px;letter-spacing:.06em;text-transform:uppercase;color:#7a1f2b}.co small{display:block;font-weight:400;font-size:10px;color:#666;text-transform:none;letter-spacing:0;margin-top:2px}
.ref{text-align:right;font-size:11px;color:#555}.ref b{display:block;font-size:13px;color:#1b1b22}
h1{text-align:center;margin:34px 0 26px;font-size:22px;letter-spacing:.22em;text-transform:uppercase;color:#7a1f2b}
p{margin:0 0 16px;text-align:justify}b.n{letter-spacing:.03em}
.sign{display:flex;justify-content:flex-end;margin-top:34px}.sign>div{width:260px;text-align:center;position:relative;height:150px}.sign b{display:block}
.sig{position:absolute;left:50%;top:34px;transform:translateX(-50%);max-height:58px;max-width:70%;mix-blend-mode:multiply}.seal{position:absolute;right:-6px;top:34px;width:92px;height:92px;opacity:.8}
.foot{margin-top:18px;font:10px Arial;color:#888;text-align:center}
@media print{.bar{display:none}.sheet{margin:0 auto}body{padding:0}}
</style></head><body>
<div class="bar"><button onclick="window.print()">Imprimer / Enregistrer en PDF</button><span>Format A4.</span></div>
<div class="sheet">
<div class="head"><div style="display:flex;gap:12px;align-items:center"><img src="${esc(opts.origin)}/logo-bm-red.png" alt=""><div class="co">Brightened Mind Corporation<small>Kasumbalesa, route Lubumbashi, bâtiment Guy Ceta · bmcorporation-cd.com</small></div></div><div class="ref">Attestation n°<b>${esc(opts.number)}</b></div></div>
<h1>Attestation de travail</h1>
<p>Nous soussignés, <b>Brightened Mind Corporation</b>, attestons que ${civility} <b class="n">${esc(name)}</b>${born ? `, ${esc(born)}` : ""}, ${past ? "a été employé(e)" : "est employé(e)"} au sein de notre entreprise, département <b>${esc(DEPT[e.department || ""] || "")}</b>, en qualité de <b>${esc(e.jobTitle || "")}</b>, sous <b>${esc((e.contractType || "").toLowerCase())}</b>, ${past && end ? `du <b>${esc(fr(e.startDate))}</b> au <b>${esc(fr(end))}</b>` : `depuis le <b>${esc(fr(e.startDate))}</b>`}${!past && e.endDate ? ` jusqu'au <b>${esc(fr(e.endDate))}</b>` : ""}.</p>
${e.employeeNo ? `<p>Matricule : <b>${esc(e.employeeNo)}</b>.</p>` : ""}
<p>${past ? "L'intéressé(e) nous a quittés" : "L'intéressé(e) est toujours en fonction à la date de la présente"} ${past ? `le ${esc(fr(end))}` : ""}${e.endReason && past ? ` (${esc(e.endReason)})` : ""}.</p>
<p>La présente attestation est délivrée à l'intéressé(e), sur sa demande, pour servir et valoir ce que de droit.</p>
<div class="sign"><div><span>Fait à Lubumbashi, le ${esc(fr(opts.issuedAt))}</span><b style="margin-top:6px">${esc(opts.signerTitle)}</b>${sig}<div class="seal">${sealSvg("company", { size: 100, idPrefix: "att-seal" })}</div><b style="position:absolute;bottom:0;left:0;right:0">${esc(opts.signerName)}</b></div></div>
<p class="foot">Document n° ${esc(opts.number)} · l'authenticité de cette attestation peut être vérifiée auprès des ressources humaines de BM Corporation.</p>
</div></body></html>`;
}
