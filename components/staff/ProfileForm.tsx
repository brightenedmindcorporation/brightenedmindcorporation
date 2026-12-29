"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, CheckCircle2, Eraser, IdCard, Lock, PenLine, Trash2, Upload } from "lucide-react";
import { auth } from "@/lib/firebase";
import { compressImage } from "@/lib/imageClient";
import { ID_STATUS_LABELS, ID_TYPES, REQUIRED_LABELS, type IdStatus } from "@/lib/staffProfile";
import { workspaceTheme } from "@/components/staff/theme";
import PhotoCropper from "@/components/staff/PhotoCropper";
import type { StaffRole } from "@/lib/roles";

interface Profile {
  photoUrl?: string;
  phone?: string;
  hasIdFront?: boolean;
  hasIdBack?: boolean;
  hasSignature?: boolean;
  matricule?: string;
  idStatus?: IdStatus;
  idNote?: string;
  complete?: boolean;
  dateOfBirth?: string;
  address?: string;
  idType?: string;
  idNumber?: string;
  idExpiry?: string;
  emergencyName?: string;
  emergencyPhone?: string;
}

const field = "w-full bg-surface-alt border border-line rounded-xl px-3 py-2.5 text-base text-ink placeholder:text-ink-faint focus:outline-none focus:border-red-600/60 min-h-[44px]";
const label = "block text-sm font-semibold text-ink-soft mb-1";

async function call(url: string, init: RequestInit = {}) {
  const idToken = await auth.currentUser?.getIdToken();
  const response = await fetch(url, { ...init, headers: { Authorization: `Bearer ${idToken}`, ...(init.headers || {}) }, cache: "no-store" });
  if (!response.ok) {
    const result = await response.json().catch(() => ({}));
    throw new Error(result.error || "Erreur serveur");
  }
  return response;
}

/** A picture protected by the sign-in (it cannot sit on a public link), shown through a temporary local address. */
function useProtectedImage(url: string | null, version: number) {
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    let objectUrl = "";
    if (!url) {
      setSrc(null);
      return;
    }
    call(url)
      .then((r) => r.blob())
      .then((b) => {
        if (!alive) return;
        objectUrl = URL.createObjectURL(b);
        setSrc(objectUrl);
      })
      .catch(() => alive && setSrc(null));
    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url, version]);
  return src;
}

/** Draw a signature with a finger or the mouse; sent as a transparent picture. */
function SignaturePad({ onSave, busy }: { onSave: (file: File) => void; busy: boolean }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false);
  const [empty, setEmpty] = useState(true);

  const pos = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const c = ref.current!;
    const r = c.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * c.width, y: ((e.clientY - r.top) / r.height) * c.height };
  };
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const ctx = ref.current!.getContext("2d")!;
    ref.current!.setPointerCapture(e.pointerId);
    drawing.current = true;
    const p = pos(e);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#111";
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current) return;
    const p = pos(e);
    const ctx = ref.current!.getContext("2d")!;
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    setEmpty(false);
  };
  const up = () => {
    drawing.current = false;
  };
  const clear = () => {
    const c = ref.current!;
    c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
    setEmpty(true);
  };
  const save = () => ref.current!.toBlob((b) => b && onSave(new File([b], "signature.png", { type: "image/png" })), "image/png");

  return (
    <div className="space-y-2">
      <canvas
        ref={ref}
        width={900}
        height={300}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerLeave={up}
        className="w-full h-[150px] rounded-xl border-2 border-dashed border-line bg-white touch-none cursor-crosshair"
        aria-label="Zone pour dessiner votre signature"
      />
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={clear} className="inline-flex items-center gap-1.5 px-3 min-h-[44px] rounded-xl border border-line text-sm font-semibold text-ink-soft hover:text-ink"><Eraser size={16} /> Effacer</button>
        <button type="button" onClick={save} disabled={empty || busy} className="inline-flex items-center gap-1.5 px-4 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-bold">Enregistrer ce dessin</button>
      </div>
    </div>
  );
}

/**
 * My personal file: photo, contact, identity card, emergency contact, signature. It is asked at the first sign-in
 * (the workspace stays on this page until the required items are there) and can be corrected at any time.
 * What is confidential is readable only by the person and the Directeur Général.
 */
export default function ProfileForm({ role, department, name, onboarding, onChanged, preview }: { role: StaffRole; department: string | null; name: string; onboarding: boolean; onChanged: () => void; /** Sample file for the local preview page only. */ preview?: { profile: Profile; missing: string[] } }) {
  const theme = workspaceTheme(role, department);
  const [p, setP] = useState<Profile>({});
  const [missing, setMissing] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [version, setVersion] = useState(0);
  const [sigMode, setSigMode] = useState<"scan" | "draw">("scan");
  const [toCrop, setToCrop] = useState<File | null>(null);

  const load = useCallback(async () => {
    if (preview) {
      setP(preview.profile);
      setMissing(preview.missing);
      setLoading(false);
      return;
    }
    try {
      const r = await (await call("/api/staff/profile")).json();
      setP(r.profile || {});
      setMissing(r.missing || []);
    } catch (e: any) {
      setNotice({ ok: false, text: e.message });
    } finally {
      setLoading(false);
    }
  }, [preview]);
  useEffect(() => {
    load();
  }, [load]);

  const frontImg = useProtectedImage(p.hasIdFront ? "/api/staff/profile/id-scan?side=front" : null, version);
  const backImg = useProtectedImage(p.hasIdBack ? "/api/staff/profile/id-scan?side=back" : null, version);
  const sigImg = useProtectedImage(p.hasSignature ? "/api/staff/signature" : null, version);

  const set = (k: keyof Profile) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setP((v) => ({ ...v, [k]: e.target.value }));

  const done = async (text: string) => {
    setNotice({ ok: true, text });
    setVersion((v) => v + 1);
    await load();
    onChanged();
  };
  const fail = (e: any) => setNotice({ ok: false, text: e.message || "Erreur" });

  const save = async () => {
    setBusy("save");
    setNotice(null);
    try {
      await call("/api/staff/profile", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(p) });
      await done("Vos informations sont enregistrées.");
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const upload = async (url: string, fieldName: string, file: File | undefined, extra: Record<string, string>, okText: string, compress = true) => {
    if (!file) return;
    setBusy(url + (extra.side || ""));
    setNotice(null);
    try {
      const form = new FormData();
      form.set(fieldName, compress ? await compressImage(file, 1600, 0.85) : file);
      Object.entries(extra).forEach(([k, v]) => form.set(k, v));
      await call(url, { method: "POST", body: form });
      await done(okText);
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const removeSignature = async () => {
    if (!confirm("Retirer votre signature ? Les reçus que vous établirez ne seront plus signés.")) return;
    try {
      await call("/api/staff/signature", { method: "DELETE" });
      await done("Signature retirée.");
    } catch (e) {
      fail(e);
    }
  };

  const locked = p.idStatus === "verified"; // a verified document is changed by the administration only
  const lockedField = locked ? "opacity-70 cursor-not-allowed" : "";
  const total = REQUIRED_LABELS.length;
  const pct = Math.round(((total - missing.length) / total) * 100);

  if (loading) return <div className="p-6 text-ink-soft">Chargement…</div>;

  return (
    <div className="max-w-4xl mx-auto space-y-6 py-2">
      {toCrop && (
        <PhotoCropper
          file={toCrop}
          aspect={1}
          outputWidth={720}
          title="Cadrer votre photo de profil"
          onCancel={() => setToCrop(null)}
          onDone={(f) => {
            setToCrop(null);
            upload("/api/staff/profile/photo", "photo", f, {}, "Photo enregistrée.", false);
          }}
        />
      )}
      {onboarding && (
        <section className="rounded-3xl text-white p-6 sm:p-8" style={{ background: `linear-gradient(120deg, ${theme.from}, ${theme.to})` }}>
          <h2 className="text-2xl font-black tracking-tight">Bienvenue, {name.split(/\s+/)[0]}</h2>
          <p className="mt-2 text-white/85 max-w-xl">Avant de commencer, complétez votre dossier personnel. Cela prend quelques minutes.</p>
        </section>
      )}

      <section className="rounded-2xl border border-line bg-surface p-5 shadow-sm">
        <div className="flex items-center justify-between gap-3">
          <p className="font-bold text-ink">Dossier complété à {pct} %{p.matricule ? <span className="ml-3 text-sm font-semibold text-ink-soft">· Matricule {p.matricule}</span> : null}</p>
          {missing.length === 0 && <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-600 dark:text-emerald-400"><CheckCircle2 size={18} /> Complet</span>}
        </div>
        <div className="mt-3 h-2.5 rounded-full bg-surface-alt overflow-hidden"><div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: `linear-gradient(90deg, ${theme.from}, ${theme.accent})` }} /></div>
        {missing.length > 0 && <p className="mt-3 text-sm text-ink-soft">Il manque : {missing.join(" · ")}.</p>}
        <p className="mt-3 flex items-start gap-2 text-xs text-ink-faint"><Lock size={14} className="mt-0.5 shrink-0" /> Ces informations sont confidentielles : seuls vous et le Directeur Général pouvez les consulter. Chaque consultation par le DG est enregistrée.</p>
      </section>

      {notice && <div role={notice.ok ? "status" : "alert"} className={`rounded-xl border px-4 py-3 text-sm ${notice.ok ? "border-emerald-600/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "border-red-600/40 bg-red-500/10 text-ink"}`}>{notice.text}</div>}

      {/* Photo */}
      <section className="rounded-2xl border border-line bg-surface p-5 shadow-sm">
        <h3 className="font-bold text-ink mb-4">Photo d&apos;identité</h3>
        <div className="flex flex-wrap items-center gap-5">
          <div className="w-28 h-28 rounded-2xl overflow-hidden border border-line bg-surface-alt flex items-center justify-center shrink-0">
            {p.photoUrl ? <img src={p.photoUrl} alt="Votre photo" className="w-full h-full object-cover" /> : <Camera size={32} className="text-ink-faint" />}
          </div>
          <div className="space-y-2">
            <div className="flex flex-wrap gap-2">
              <label className="inline-flex items-center gap-2 px-4 min-h-[44px] rounded-xl bg-red-700 hover:bg-red-600 text-white text-sm font-bold cursor-pointer">
                <Camera size={17} /> {busy === "/api/staff/profile/photo" ? "Envoi…" : "Prendre une photo"}
                <input type="file" accept="image/*" capture="user" className="sr-only" onChange={(e) => { setToCrop(e.target.files?.[0] ?? null); e.target.value = ""; }} />
              </label>
              <label className="inline-flex items-center gap-2 px-4 min-h-[44px] rounded-xl border border-line text-ink text-sm font-bold cursor-pointer hover:border-red-600/50">
                <Upload size={17} /> Choisir dans la galerie
                <input type="file" accept="image/*" className="sr-only" onChange={(e) => { setToCrop(e.target.files?.[0] ?? null); e.target.value = ""; }} />
              </label>
            </div>
            <p className="text-xs text-ink-faint">Visage de face, fond clair, sans lunettes de soleil. La photo est recadrée automatiquement.</p>
          </div>
        </div>
      </section>

      {/* Identity and contact */}
      <section className="rounded-2xl border border-line bg-surface p-5 shadow-sm space-y-4">
        <h3 className="font-bold text-ink">Coordonnées et pièce d&apos;identité</h3>
        {p.idStatus && (
          <div role="status" className={`rounded-xl border px-4 py-3 text-sm ${p.idStatus === "verified" ? "border-emerald-600/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : p.idStatus === "rejected" ? "border-red-600/40 bg-red-500/10 text-ink" : "border-amber-600/40 bg-amber-500/10 text-ink"}`}>
            <b>{ID_STATUS_LABELS[p.idStatus]}.</b>{" "}
            {p.idStatus === "verified"
              ? "L'administration a comparé les informations avec la photo. Pour les modifier, contactez-la."
              : p.idStatus === "rejected"
                ? `${p.idNote || "Les informations ne correspondent pas à la pièce."} Corrigez-les puis enregistrez : la pièce sera revérifiée.`
                : "L'administration compare le numéro et la date de naissance saisis avec la photo de la pièce. Ils doivent être exactement identiques, et la photo bien lisible."}
          </div>
        )}
        <div className="grid sm:grid-cols-2 gap-4">
          <div><label className={label}>Numéro de téléphone</label><input value={p.phone || ""} onChange={set("phone")} inputMode="tel" placeholder="+243 …" className={field} /></div>
          <div><label className={label}>Date de naissance</label><input type="date" value={p.dateOfBirth || ""} onChange={set("dateOfBirth")} disabled={locked} className={`${field} ${lockedField}`} /></div>
          <div className="sm:col-span-2"><label className={label}>Adresse de résidence</label><input value={p.address || ""} onChange={set("address")} placeholder="Avenue, numéro, quartier, commune, ville" className={field} /></div>
          <div>
            <label className={label}>Type de pièce d&apos;identité</label>
            <select value={p.idType || ""} onChange={set("idType")} disabled={locked} className={`${field} ${lockedField}`}>
              <option value="">Choisir…</option>
              {ID_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
          </div>
          <div><label className={label}>Numéro de la pièce (identique à la photo)</label><input value={p.idNumber || ""} onChange={set("idNumber")} autoComplete="off" disabled={locked} className={`${field} ${lockedField}`} /></div>
          <div><label className={label}>Date d&apos;expiration (si indiquée)</label><input type="date" value={p.idExpiry || ""} onChange={set("idExpiry")} disabled={locked} className={`${field} ${lockedField}`} /></div>
        </div>

        <div className="grid sm:grid-cols-2 gap-4 pt-2">
          {(["front", "back"] as const).map((side) => {
            const img = side === "front" ? frontImg : backImg;
            const has = side === "front" ? p.hasIdFront : p.hasIdBack;
            return (
              <div key={side} className="rounded-xl border border-line bg-surface-alt p-3">
                <p className="text-sm font-semibold text-ink mb-2 flex items-center gap-2"><IdCard size={16} /> Pièce d&apos;identité · {side === "front" ? "recto (obligatoire)" : "verso (facultatif)"}</p>
                <div className="h-32 rounded-lg bg-surface border border-line flex items-center justify-center overflow-hidden">
                  {img ? <img src={img} alt={`Pièce d'identité, ${side}`} className="max-h-full max-w-full object-contain" /> : <span className="text-xs text-ink-faint">{has ? "Chargement…" : "Aucune image"}</span>}
                </div>
                <div className="mt-2 flex flex-wrap gap-2">
                  <label className={`inline-flex items-center gap-2 px-3 min-h-[44px] rounded-xl border border-line text-sm font-semibold text-ink-soft ${locked ? "opacity-60 pointer-events-none" : "hover:text-ink cursor-pointer"}`}>
                    <Camera size={16} /> {busy === `/api/staff/profile/id-scan${side}` ? "Envoi…" : "Photographier"}
                    <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => { upload("/api/staff/profile/id-scan", "file", e.target.files?.[0], { side }, "Pièce d'identité enregistrée."); e.target.value = ""; }} />
                  </label>
                  <label className={`inline-flex items-center gap-2 px-3 min-h-[44px] rounded-xl border border-line text-sm font-semibold text-ink-soft ${locked ? "opacity-60 pointer-events-none" : "hover:text-ink cursor-pointer"}`}>
                    <Upload size={16} /> Galerie
                    <input type="file" accept="image/*" className="sr-only" onChange={(e) => { upload("/api/staff/profile/id-scan", "file", e.target.files?.[0], { side }, "Pièce d'identité enregistrée."); e.target.value = ""; }} />
                  </label>
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Emergency contact */}
      <section className="rounded-2xl border border-line bg-surface p-5 shadow-sm space-y-4">
        <h3 className="font-bold text-ink">Personne à prévenir en cas d&apos;urgence</h3>
        <div className="grid sm:grid-cols-2 gap-4">
          <div><label className={label}>Nom complet</label><input value={p.emergencyName || ""} onChange={set("emergencyName")} className={field} /></div>
          <div><label className={label}>Téléphone</label><input value={p.emergencyPhone || ""} onChange={set("emergencyPhone")} inputMode="tel" placeholder="+243 …" className={field} /></div>
        </div>
        <button onClick={save} disabled={busy === "save"} className="glow-accent bg-gradient-to-br from-red-600 to-red-900 hover:from-red-500 hover:to-red-800 disabled:opacity-60 text-white text-sm font-bold px-6 rounded-xl min-h-[48px]">
          {busy === "save" ? "Enregistrement…" : "Enregistrer mes informations"}
        </button>
      </section>

      {/* Signature */}
      <section className="rounded-2xl border border-line bg-surface p-5 shadow-sm space-y-4">
        <div>
          <h3 className="font-bold text-ink flex items-center gap-2"><PenLine size={18} /> Ma signature</h3>
          <p className="text-sm text-ink-soft mt-1">Une fois enregistrée, elle est apposée automatiquement sur les reçus que vous établissez, avec votre nom et votre poste. Facultatif, mais recommandé.</p>
        </div>
        {p.hasSignature && (
          <div className="flex flex-wrap items-center gap-4 rounded-xl border border-line bg-white p-3">
            {sigImg ? <img src={sigImg} alt="Votre signature" className="max-h-20" /> : <span className="text-xs text-ink-faint">Chargement…</span>}
            <button onClick={removeSignature} className="ml-auto inline-flex items-center gap-1.5 px-3 min-h-[44px] rounded-xl text-sm font-semibold text-red-500 hover:bg-red-500/10"><Trash2 size={16} /> Retirer</button>
          </div>
        )}
        <div className="flex gap-2">
          {(["scan", "draw"] as const).map((m) => (
            <button key={m} onClick={() => setSigMode(m)} className={`px-4 min-h-[44px] rounded-xl border text-sm font-bold ${sigMode === m ? "bg-red-700 text-white border-red-700" : "border-line text-ink-soft hover:text-ink"}`}>{m === "scan" ? "Scanner ou photographier" : "Dessiner"}</button>
          ))}
        </div>
        {sigMode === "scan" ? (
          <div className="space-y-2">
            <label className="inline-flex items-center gap-2 px-4 min-h-[44px] rounded-xl bg-red-700 hover:bg-red-600 text-white text-sm font-bold cursor-pointer">
              <Upload size={17} /> {busy === "/api/staff/signature" ? "Traitement…" : p.hasSignature ? "Remplacer ma signature" : "Choisir l'image de ma signature"}
              <input type="file" accept="image/*" className="sr-only" onChange={(e) => upload("/api/staff/signature", "file", e.target.files?.[0], {}, "Signature enregistrée : le fond blanc a été retiré automatiquement.", false)} />
            </label>
            <p className="text-xs text-ink-faint">Signez à l&apos;encre foncée sur une feuille blanche, photographiez ou scannez bien à plat. Le fond blanc est retiré automatiquement.</p>
          </div>
        ) : (
          <SignaturePad busy={busy === "/api/staff/signature"} onSave={(f) => upload("/api/staff/signature", "file", f, {}, "Signature enregistrée.", false)} />
        )}
      </section>
    </div>
  );
}
