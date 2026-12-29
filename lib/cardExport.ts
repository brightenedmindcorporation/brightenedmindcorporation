"use client";

import { CARD_CSS, cardFaces, type ServiceCard } from "@/lib/serviceCard";
import { pdfFromJpegs } from "@/lib/pdfImages";

const W = 856; // the card is drawn 40 em wide; 1 em = 21.4 px
const H = 540;

async function toDataUrl(url: string): Promise<string> {
  const response = await fetch(url, { mode: "cors", cache: "force-cache" });
  if (!response.ok) throw new Error("image");
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}

/** One face of the card as a picture. `square` gives straight corners (for print), otherwise the card keeps its rounded corners. */
export async function renderCardFace(card: Partial<ServiceCard>, side: "front" | "back", opts: { scale?: number; format?: "png" | "jpeg"; square?: boolean; holderSignature?: string } = {}): Promise<Blob> {
  const scale = opts.scale ?? 2;
  const faces = cardFaces(card, { origin: window.location.origin, holderSignature: opts.holderSignature });
  const holder = document.createElement("div");
  holder.innerHTML = side === "front" ? faces.front : faces.back;
  // Pictures are embedded in the drawing (an outside address would make the result unreadable by the browser).
  for (const img of Array.from(holder.querySelectorAll("img"))) {
    const src = img.getAttribute("src") || "";
    if (src && !src.startsWith("data:")) {
      try {
        img.setAttribute("src", await toDataUrl(src.startsWith("/") ? window.location.origin + src : src));
      } catch {
        throw new Error("La photo de la carte n'a pas pu être chargée pour le téléchargement. Vérifiez votre connexion et réessayez.");
      }
    }
  }
  const inner = new XMLSerializer().serializeToString(holder);
  const css = CARD_CSS + (opts.square ? ".bmc{border-radius:0!important}" : "");
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><foreignObject x="0" y="0" width="${W}" height="${H}"><div xmlns="http://www.w3.org/1999/xhtml" style="width:${W}px;height:${H}px;font-size:${W / 40}px;overflow:hidden"><style>${css}</style>${inner}</div></foreignObject></svg>`;
  const image = new Image();
  await new Promise<void>((resolve, reject) => {
    image.onload = () => resolve();
    image.onerror = () => reject(new Error("Le dessin de la carte n'a pas pu être préparé."));
    image.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  });
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(W * scale);
  canvas.height = Math.round(H * scale);
  const ctx = canvas.getContext("2d")!;
  if (opts.format === "jpeg") {
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob: Blob | null = await new Promise((resolve) => canvas.toBlob(resolve, opts.format === "jpeg" ? "image/jpeg" : "image/png", 0.95));
  if (!blob) throw new Error("L'image de la carte n'a pas pu être créée.");
  return blob;
}

/** A PDF of the card at its real size (85,6 × 54 mm): page 1 the front, page 2 the back. */
export async function renderCardPdf(card: Partial<ServiceCard>, holderSignature?: string): Promise<Blob> {
  const pages: { jpeg: Uint8Array; width: number; height: number }[] = [];
  for (const side of ["front", "back"] as const) {
    const blob = await renderCardFace(card, side, { scale: 2.5, format: "jpeg", square: true, holderSignature });
    pages.push({ jpeg: new Uint8Array(await blob.arrayBuffer()), width: Math.round(W * 2.5), height: Math.round(H * 2.5) });
  }
  return pdfFromJpegs(pages, 85.6, 54);
}

export function downloadBlob(blob: Blob, filename: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
}

export const cardFileName = (card: Partial<ServiceCard>, suffix: string) => `Carte-${card.number || "BM"}-${suffix}`;
