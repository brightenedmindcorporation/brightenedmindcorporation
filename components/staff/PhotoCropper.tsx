"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { RotateCw, ZoomIn, ZoomOut } from "lucide-react";

/**
 * Crop a photo before it is sent: drag to move, pinch / slider / wheel to zoom, a button to turn it. What is inside
 * the frame is exactly what is kept (fixed shape, so the result always fits the profile or the card).
 */
export default function PhotoCropper({
  file,
  aspect,
  outputWidth,
  title,
  guide = "face",
  onCancel,
  onDone,
}: {
  file: File;
  /** width / height of the frame, e.g. 1 for a square, 600/780 for the card portrait. */
  aspect: number;
  outputWidth: number;
  title: string;
  guide?: "face" | "none";
  onCancel: () => void;
  onDone: (cropped: File) => void;
}) {
  const VIEW_W = 300;
  const VIEW_H = Math.round(VIEW_W / aspect);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [source, setSource] = useState<HTMLCanvasElement | null>(null);
  const [zoom, setZoom] = useState(1); // 1 = the photo just covers the frame
  const [pos, setPos] = useState({ x: 0, y: 0 }); // offset of the photo centre from the frame centre, in frame pixels
  const [error, setError] = useState("");
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<{ dist: number; zoom: number } | null>(null);

  // Loads the photo upright (phone photos carry a rotation), into a canvas we can also turn by hand.
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
        const scale = Math.min(1, 1800 / Math.max(bmp.width, bmp.height));
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.round(bmp.width * scale));
        c.height = Math.max(1, Math.round(bmp.height * scale));
        c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
        bmp.close?.();
        if (alive) setSource(c);
      } catch {
        if (alive) setError("Cette image n'a pas pu être lue. Essayez une photo JPG ou PNG.");
      }
    })();
    return () => {
      alive = false;
    };
  }, [file]);

  const baseScale = source ? Math.max(VIEW_W / source.width, VIEW_H / source.height) : 1;
  const clamp = useCallback(
    (p: { x: number; y: number }, z: number) => {
      if (!source) return p;
      const s = baseScale * z;
      const maxX = Math.max(0, (source.width * s - VIEW_W) / 2);
      const maxY = Math.max(0, (source.height * s - VIEW_H) / 2);
      return { x: Math.min(maxX, Math.max(-maxX, p.x)), y: Math.min(maxY, Math.max(-maxY, p.y)) };
    },
    [source, baseScale, VIEW_H]
  );

  const draw = useCallback(() => {
    const c = canvasRef.current;
    if (!c || !source) return;
    const ctx = c.getContext("2d")!;
    const s = baseScale * zoom;
    ctx.fillStyle = "#111";
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);
    ctx.drawImage(source, VIEW_W / 2 + pos.x - (source.width * s) / 2, VIEW_H / 2 + pos.y - (source.height * s) / 2, source.width * s, source.height * s);
  }, [source, baseScale, zoom, pos, VIEW_H]);
  useEffect(draw, [draw]);

  const changeZoom = (z: number) => {
    const next = Math.min(4, Math.max(1, z));
    setZoom(next);
    setPos((p) => clamp(p, next));
  };

  const rotate = () => {
    if (!source) return;
    const c = document.createElement("canvas");
    c.width = source.height;
    c.height = source.width;
    const ctx = c.getContext("2d")!;
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(source, -source.width / 2, -source.height / 2);
    setSource(c);
    setZoom(1);
    setPos({ x: 0, y: 0 });
  };

  const down = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom };
    }
  };
  const move = (e: React.PointerEvent) => {
    const prev = pointers.current.get(e.pointerId);
    if (!prev) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointers.current.size === 2 && pinch.current) {
      const [a, b] = [...pointers.current.values()];
      changeZoom((pinch.current.zoom * Math.hypot(a.x - b.x, a.y - b.y)) / pinch.current.dist);
    } else if (pointers.current.size === 1) {
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      const k = VIEW_W / rect.width;
      setPos((p) => clamp({ x: p.x + (e.clientX - prev.x) * k, y: p.y + (e.clientY - prev.y) * k }, zoom));
    }
  };
  const up = (e: React.PointerEvent) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size < 2) pinch.current = null;
  };

  const confirm = () => {
    if (!source) return;
    const outW = outputWidth;
    const outH = Math.round(outputWidth / aspect);
    const out = document.createElement("canvas");
    out.width = outW;
    out.height = outH;
    const s = baseScale * zoom;
    // The part of the photo that is inside the frame.
    const sx = (source.width * s - VIEW_W) / 2 / s - pos.x / s;
    const sy = (source.height * s - VIEW_H) / 2 / s - pos.y / s;
    out.getContext("2d")!.drawImage(source, sx, sy, VIEW_W / s, VIEW_H / s, 0, 0, outW, outH);
    out.toBlob((b) => b && onDone(new File([b], "photo.jpg", { type: "image/jpeg" })), "image/jpeg", 0.92);
  };

  return (
    <div className="fixed inset-0 z-[90] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="w-full max-w-sm rounded-2xl bg-surface border border-line p-5 text-ink shadow-2xl">
        <h3 className="font-bold text-lg">{title}</h3>
        <p className="text-sm text-ink-soft mt-1">Déplacez la photo avec le doigt ou la souris, agrandissez avec le curseur. Ce qui est dans le cadre sera gardé.</p>

        {error ? (
          <p className="mt-4 text-sm text-red-500">{error}</p>
        ) : (
          <>
            <div
              className="relative mx-auto mt-4 rounded-xl overflow-hidden touch-none cursor-grab active:cursor-grabbing select-none"
              style={{ width: "100%", maxWidth: VIEW_W, aspectRatio: `${VIEW_W} / ${VIEW_H}` }}
              onPointerDown={down}
              onPointerMove={move}
              onPointerUp={up}
              onPointerCancel={up}
              onWheel={(e) => changeZoom(zoom - e.deltaY * 0.0015)}
            >
              <canvas ref={canvasRef} width={VIEW_W} height={VIEW_H} className="w-full h-full block" />
              {guide === "face" && (
                <svg className="absolute inset-0 w-full h-full pointer-events-none" viewBox={`0 0 ${VIEW_W} ${VIEW_H}`} aria-hidden>
                  <ellipse cx={VIEW_W / 2} cy={VIEW_H * 0.44} rx={VIEW_W * 0.27} ry={VIEW_H * 0.3} fill="none" stroke="rgba(255,255,255,.75)" strokeWidth="1.5" strokeDasharray="5 5" />
                </svg>
              )}
              <div className="absolute inset-0 pointer-events-none ring-1 ring-inset ring-white/30 rounded-xl" />
            </div>
            <div className="mt-4 flex items-center gap-3">
              <button type="button" onClick={() => changeZoom(zoom - 0.2)} aria-label="Réduire" className="w-11 h-11 rounded-xl border border-line flex items-center justify-center text-ink-soft"><ZoomOut size={18} /></button>
              <input type="range" min={1} max={4} step={0.01} value={zoom} onChange={(e) => changeZoom(Number(e.target.value))} aria-label="Zoom" className="flex-1 accent-red-600" />
              <button type="button" onClick={() => changeZoom(zoom + 0.2)} aria-label="Agrandir" className="w-11 h-11 rounded-xl border border-line flex items-center justify-center text-ink-soft"><ZoomIn size={18} /></button>
              <button type="button" onClick={rotate} aria-label="Tourner la photo" className="w-11 h-11 rounded-xl border border-line flex items-center justify-center text-ink-soft"><RotateCw size={18} /></button>
            </div>
          </>
        )}
        <div className="mt-5 flex gap-2 justify-end">
          <button type="button" onClick={onCancel} className="px-4 min-h-[44px] rounded-xl border border-line text-sm font-semibold text-ink-soft">Annuler</button>
          <button type="button" onClick={confirm} disabled={!source || !!error} className="px-5 min-h-[44px] rounded-xl bg-red-700 hover:bg-red-600 disabled:opacity-50 text-white text-sm font-bold">Valider le cadrage</button>
        </div>
      </div>
    </div>
  );
}
