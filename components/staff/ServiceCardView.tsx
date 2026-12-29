"use client";

import { CARD_CSS, cardFaces, type CardRenderOptions, type ServiceCard } from "@/lib/serviceCard";

/** One face of the service card, drawn exactly as it will be printed (same drawing, scaled to `width` pixels). */
export default function ServiceCardView({ card, side = "front", width = 420, options }: { card: Partial<ServiceCard>; side?: "front" | "back"; width?: number; options?: CardRenderOptions }) {
  const faces = cardFaces(card, options);
  return (
    // The card always fits its box: its size is worked out from the width it actually gets (container units).
    <div style={{ width: `min(100%, ${width}px)`, aspectRatio: "40 / 25.23", containerType: "inline-size" }} className="shrink-0 rounded-[1.5em] shadow-xl shadow-black/30 overflow-hidden">
      <style>{CARD_CSS}</style>
      <div style={{ fontSize: "calc(100cqw / 40)" }} dangerouslySetInnerHTML={{ __html: side === "front" ? faces.front : faces.back }} />
    </div>
  );
}
