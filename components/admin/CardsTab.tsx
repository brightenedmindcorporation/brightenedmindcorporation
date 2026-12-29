"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { auth } from "@/lib/firebase";
import { compressImage } from "@/lib/imageClient";
import { CARD_STATUS_LABELS, cardMissing, printableCardsHtml, type CardStatus, type ServiceCard } from "@/lib/serviceCard";
import { DEPARTMENTS, departmentLabel, type StaffRole } from "@/lib/roles";
import ServiceCardView from "@/components/staff/ServiceCardView";
import PhotoCropper from "@/components/staff/PhotoCropper";
import { cardFileName, downloadBlob, renderCardFace, renderCardPdf } from "@/lib/cardExport";
import { fetchSignatureDataUrl, useHolderSignature } from "@/lib/cardSignature";

const field = "w-full bg-surface-alt border border-line rounded-xl px-3 py-2.5 text-base text-ink placeholder:text-ink-faint focus:outline-none focus:border-red-600/60 min-h-[44px]";
const label = "block text-sm font-semibold text-ink-soft mb-1";
const ghost = "px-3 min-h-[40px] rounded-lg border border-line text-sm font-semibold text-ink-soft hover:text-ink hover:border-red-600/50";

async function api(url: string, init: RequestInit = {}) {
  const idToken = await auth.currentUser?.getIdToken();
  const response = await fetch(url, { ...init, headers: { ...(init.body instanceof FormData ? {} : { "Content-Type": "application/json" }), Authorization: `Bearer ${idToken}`, ...(init.headers || {}) }, cache: "no-store" });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.error || "Erreur serveur");
  return result;
}

interface Person {
  uid: string;
  name: string;
  jobTitle: string;
  department: string;
  matricule?: string;
  photoUrl: string;
}

const blank = (department: string): Partial<ServiceCard> => ({ lastName: "", middleName: "", firstName: "", jobTitle: "", department, employeeNo: "", photoUrl: "" });

const STATUS_TONE: Record<CardStatus, string> = {
  submitted: "bg-amber-500/15 text-amber-600 border-amber-600/30",
  approved: "bg-sky-500/15 text-sky-600 border-sky-600/30",
  issued: "bg-emerald-500/15 text-emerald-600 border-emerald-600/30",
  refused: "bg-red-500/15 text-red-500 border-red-600/30",
  revoked: "bg-red-500/15 text-red-500 border-red-600/30",
  withdrawn: "bg-surface-alt text-ink-faint border-line",
};

/**
 * Service cards. Anybody in the team can fill in a request and see the card before sending it; only the
 * administration (DG) approves, creates directly, prints and revokes.
 */
export default function CardsTab({ role, department }: { role: StaffRole; department: string | null }) {
  const isDG = role === "dg" || role === "general";
  const [cards, setCards] = useState<ServiceCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [editing, setEditing] = useState<Partial<ServiceCard> | null>(null);
  const [filter, setFilter] = useState<"todo" | "print" | "issued" | "other">(isDG ? "todo" : "other");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [viewing, setViewing] = useState<ServiceCard | null>(null);

  const load = useCallback(async () => {
    try {
      setCards((await api("/api/admin/cards")).cards || []);
    } catch (e: any) {
      setNotice({ ok: false, text: e.message });
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  const act = async (c: ServiceCard, body: object, ok: string) => {
    try {
      await api(`/api/admin/cards/${c.id}`, { method: "PATCH", body: JSON.stringify(body) });
      setNotice({ ok: true, text: ok });
      await load();
    } catch (e: any) {
      setNotice({ ok: false, text: e.message });
    }
  };

  const approve = (c: ServiceCard) => {
    const until = window.prompt("Cette carte est valable jusqu'au (AAAA-MM-JJ) :", new Date(Date.now() + 730 * 86400_000).toISOString().slice(0, 10));
    if (until) act(c, { action: "approve", validUntil: until }, `Carte approuvée pour ${c.firstName} ${c.lastName}. Elle est prête à imprimer.`);
  };
  const refuse = (c: ServiceCard) => {
    const reason = window.prompt("Motif du refus (visible par le demandeur) :", "");
    if (reason && reason.trim()) act(c, { action: "refuse", reason }, "Demande refusée.");
  };
  const revoke = (c: ServiceCard) => {
    const reason = window.prompt("Motif de la révocation (perte, départ, remplacement…) :", "");
    if (reason && reason.trim()) act(c, { action: "revoke", reason }, "Carte révoquée : elle n'est plus valable.");
  };

  /** Opens the print window at once (browsers block it otherwise), then marks the cards as printed. */
  const print = async (list: ServiceCard[]) => {
    const w = window.open("", "_blank");
    if (!w) {
      setNotice({ ok: false, text: "Autorisez l'ouverture de fenêtres pour imprimer les cartes." });
      return;
    }
    const withSignatures = await Promise.all(list.map(async (card) => ({ card, holderSignature: await fetchSignatureDataUrl(card.holderUid) })));
    w.document.write(printableCardsHtml(withSignatures, window.location.origin));
    w.document.close();
    try {
      for (const c of list) await api(`/api/admin/cards/${c.id}`, { method: "PATCH", body: JSON.stringify({ action: "print" }) });
      setSelected(new Set());
      setNotice({ ok: true, text: `${list.length} carte(s) envoyée(s) à l'impression et marquée(s) comme émise(s).` });
      await load();
    } catch (e: any) {
      setNotice({ ok: false, text: e.message });
    }
  };

  const groups = useMemo(
    () => ({
      todo: cards.filter((c) => c.status === "submitted"),
      print: cards.filter((c) => c.status === "approved"),
      issued: cards.filter((c) => c.status === "issued"),
      other: cards.filter((c) => !["submitted", "approved", "issued"].includes(c.status) || !isDG),
    }),
    [cards, isDG]
  );
  const shown = isDG ? groups[filter] : cards;

  if (editing) {
    return <CardForm role={role} department={department} initial={editing} onCancel={() => setEditing(null)} onDone={async (text) => { setEditing(null); setNotice({ ok: true, text }); await load(); }} />;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-ink-soft max-w-2xl">
          {isDG
            ? "Vous seul approuvez, imprimez et révoquez les cartes de service. Vous pouvez aussi créer directement la carte de quelqu'un."
            : "Remplissez la demande, regardez la carte, puis envoyez-la à l'administration. Après approbation, l'administration l'imprime et vous la remet."}
        </p>
        <button onClick={() => setEditing(blank(isDG ? "academia" : department || ""))} className="glow-accent bg-gradient-to-br from-red-600 to-red-900 text-white text-sm font-bold px-5 rounded-xl min-h-[44px]">
          {isDG ? "+ Créer une carte" : "+ Nouvelle demande de carte"}
        </button>
      </div>

      {viewing && <CardViewer card={viewing} onClose={() => setViewing(null)} />}

      {notice && (
        <div role={notice.ok ? "status" : "alert"} className={`rounded-xl border px-4 py-3 text-sm flex justify-between gap-3 ${notice.ok ? "border-emerald-600/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "border-red-600/40 bg-red-500/10 text-ink"}`}>
          <span>{notice.text}</span>
          <button onClick={() => setNotice(null)} aria-label="Fermer">✕</button>
        </div>
      )}

      {isDG && (
        <div className="flex flex-wrap gap-2">
          {([["todo", "À approuver"], ["print", "À imprimer"], ["issued", "Émises"], ["other", "Autres"]] as const).map(([id, text]) => (
            <button key={id} onClick={() => { setFilter(id); setSelected(new Set()); }} className={`px-4 min-h-[44px] rounded-xl border text-sm font-bold ${filter === id ? "bg-red-700 text-white border-red-700" : "border-line text-ink-soft hover:text-ink"}`}>
              {text} <span className="opacity-70">({groups[id].length})</span>
            </button>
          ))}
          {filter === "print" && groups.print.length > 0 && (
            <button onClick={() => print(groups.print.filter((c) => selected.has(c.id)))} disabled={selected.size === 0} className="ml-auto px-4 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-bold">
              Imprimer la sélection ({selected.size})
            </button>
          )}
        </div>
      )}

      {loading ? (
        <div className="p-4 rounded-2xl border border-line bg-surface text-ink-soft">Chargement…</div>
      ) : shown.length === 0 ? (
        <div className="p-6 rounded-2xl border border-line bg-surface text-ink-soft text-sm">Aucune carte ici pour le moment.</div>
      ) : (
        <ul className="grid lg:grid-cols-2 gap-4">
          {shown.map((c) => (
            <li key={c.id} className="rounded-2xl border border-line bg-surface p-4 shadow-sm">
              <div className="flex flex-wrap gap-4">
                <button onClick={() => setViewing(c)} aria-label={`Voir la carte de ${c.firstName} ${c.lastName}`} className="text-left rounded-xl focus:outline-none focus:ring-2 focus:ring-red-600"><ServiceCardView card={c} width={250} options={{ preview: true }} /></button>
                <div className="min-w-0 flex-1 basis-48">
                  <p className="font-bold text-ink">{c.firstName} {c.lastName}</p>
                  <p className="text-sm text-ink-soft">{c.jobTitle} · {c.department === "direction" ? "Direction Générale" : departmentLabel(c.department)}</p>
                  <p className="mt-2 flex flex-wrap gap-1.5">
                    <span className={`text-[11px] font-bold px-2 py-0.5 rounded-full border ${STATUS_TONE[c.status]}`}>{CARD_STATUS_LABELS[c.status]}</span>
                    {c.number && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-surface-alt border border-line text-ink-soft">{c.number}</span>}
                    {c.direct && <span className="text-[11px] font-bold px-2 py-0.5 rounded-full bg-surface-alt border border-line text-ink-soft">Créée par l&apos;administration</span>}
                  </p>
                  <p className="text-xs text-ink-faint mt-2">
                    {c.requestedByName ? `Demandée par ${c.requestedByName}` : ""}{c.validUntil ? ` · valable jusqu'au ${c.validUntil.slice(8, 10)}/${c.validUntil.slice(5, 7)}/${c.validUntil.slice(0, 4)}` : ""}{c.printCount ? ` · imprimée ${c.printCount} fois` : ""}
                  </p>
                  {c.decisionNote && <p className="text-sm text-ink mt-2">Motif : {c.decisionNote}</p>}
                  <div className="flex flex-wrap gap-2 mt-3">
                    <button onClick={() => setViewing(c)} className="px-3 min-h-[40px] rounded-lg border border-line text-sm font-bold text-ink hover:border-red-600/50">{["approved", "issued"].includes(c.status) ? "Voir et télécharger la carte" : "Voir la carte"}</button>
                    {isDG && c.status === "approved" && filter === "print" && (
                      <label className="inline-flex items-center gap-2 text-sm font-semibold text-ink-soft min-h-[40px]">
                        <input type="checkbox" checked={selected.has(c.id)} onChange={() => setSelected((s) => { const n = new Set(s); n.has(c.id) ? n.delete(c.id) : n.add(c.id); return n; })} /> Sélectionner
                      </label>
                    )}
                    {isDG && c.status === "submitted" && <button onClick={() => approve(c)} className="px-3 min-h-[40px] rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold">Approuver</button>}
                    {isDG && ["submitted", "approved"].includes(c.status) && <button onClick={() => refuse(c)} className="px-3 min-h-[40px] rounded-lg border border-red-600/50 text-red-500 text-sm font-bold">Refuser</button>}
                    {isDG && ["approved", "issued"].includes(c.status) && <button onClick={() => print([c])} className="px-3 min-h-[40px] rounded-lg bg-red-700 hover:bg-red-600 text-white text-sm font-bold">{c.status === "issued" ? "Réimprimer" : "Imprimer"}</button>}
                    {isDG && ["approved", "issued"].includes(c.status) && <button onClick={() => revoke(c)} className={ghost}>Révoquer</button>}
                    {((isDG && ["submitted", "approved"].includes(c.status)) || (!isDG && c.status === "submitted")) && <button onClick={() => setEditing(c)} className={ghost}>Modifier</button>}
                    {!isDG && c.status === "submitted" && <button onClick={() => act(c, { action: "withdraw" }, "Demande retirée.")} className={ghost}>Retirer ma demande</button>}
                  </div>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The request form with the card drawn live beside it, so the person sees what will be printed before sending. */
function CardForm({ role, department, initial, onCancel, onDone }: { role: StaffRole; department: string | null; initial: Partial<ServiceCard>; onCancel: () => void; onDone: (text: string) => void }) {
  const isDG = role === "dg" || role === "general";
  const [c, setC] = useState<Partial<ServiceCard>>(initial);
  const [people, setPeople] = useState<Person[]>([]);
  const [side, setSide] = useState<"front" | "back">("front");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [toCrop, setToCrop] = useState<File | null>(null);
  const editingId = initial.id;
  const holderSignature = useHolderSignature(c.holderUid);

  useEffect(() => {
    api("/api/staff/directory").then((r) => setPeople(r.people || [])).catch(() => {});
  }, []);

  const set = (k: keyof ServiceCard) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setC((v) => ({ ...v, [k]: e.target.value }));
  const missing = cardMissing(c);

  const prefill = (uid: string) => {
    const p = people.find((x) => x.uid === uid);
    if (!p) return;
    const parts = p.name.trim().split(/\s+/);
    // "Prénom Nom Postnom" is the usual order in the team list: the first word is taken as the first name, the rest is up to the person to adjust.
    setC((v) => ({ ...v, holderUid: p.uid, firstName: parts[0] || "", lastName: (parts[1] || "").toUpperCase(), middleName: parts.slice(2).join(" ").toUpperCase(), jobTitle: p.jobTitle || v.jobTitle, department: isDG ? p.department || v.department : v.department, photoUrl: p.photoUrl || v.photoUrl, employeeNo: p.matricule || "" }));
  };

  const upload = async (file?: File) => {
    if (!file) return;
    setBusy("photo");
    setError("");
    try {
      const form = new FormData();
      form.set("photo", file);
      const r = await api("/api/admin/cards/photo", { method: "POST", body: form });
      setC((v) => ({ ...v, photoUrl: r.url }));
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  const submit = async () => {
    setBusy("save");
    setError("");
    try {
      if (editingId) {
        await api(`/api/admin/cards/${editingId}`, { method: "PATCH", body: JSON.stringify({ action: "update", ...c }) });
        onDone("Demande corrigée.");
      } else {
        const r = await api("/api/admin/cards", { method: "POST", body: JSON.stringify(c) });
        onDone(isDG ? `Carte créée (${r.card.number}). Elle est prête à imprimer dans « À imprimer ».` : "Demande envoyée à l'administration. Vous serez prévenu de la décision.");
      }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="space-y-5">
      {toCrop && (
        <PhotoCropper file={toCrop} aspect={600 / 780} outputWidth={900} title="Cadrer la photo de la carte" onCancel={() => setToCrop(null)} onDone={(f) => { setToCrop(null); upload(f); }} />
      )}
      <button onClick={onCancel} className={ghost}>← Retour aux cartes</button>
      <div className="grid xl:grid-cols-2 gap-6 items-start">
        <section className="rounded-2xl border border-line bg-surface p-5 shadow-sm space-y-4">
          <h3 className="font-bold text-ink">{editingId ? "Modifier la demande" : isDG ? "Créer une carte de service" : "Demande de carte de service"}</h3>
          {people.length > 0 && (
            <div>
              <label className={label}>Remplir avec une personne de l&apos;équipe</label>
              <select value={c.holderUid || ""} onChange={(e) => prefill(e.target.value)} className={field}>
                <option value="">— Saisir à la main —</option>
                {people.map((p) => <option key={p.uid} value={p.uid}>{p.name}{p.jobTitle ? ` · ${p.jobTitle}` : ""}</option>)}
              </select>
            </div>
          )}
          <div className="grid sm:grid-cols-3 gap-3">
            <div><label className={label}>Nom</label><input value={c.lastName || ""} onChange={set("lastName")} className={field} /></div>
            <div><label className={label}>Postnom</label><input value={c.middleName || ""} onChange={set("middleName")} className={field} /></div>
            <div><label className={label}>Prénom</label><input value={c.firstName || ""} onChange={set("firstName")} className={field} /></div>
          </div>
          <div className="grid sm:grid-cols-2 gap-3">
            <div className="sm:col-span-2"><label className={label}>Poste occupé</label><input value={c.jobTitle || ""} onChange={set("jobTitle")} maxLength={80} className={field} /></div>
            <div>
              <label className={label}>Département</label>
              {isDG ? (
                <select value={c.department || "academia"} onChange={set("department")} className={field}>
                  {DEPARTMENTS.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
                  <option value="direction">Direction Générale</option>
                </select>
              ) : (
                <input value={departmentLabel(department)} disabled className={`${field} opacity-70`} />
              )}
            </div>
            <div><label className={label}>Matricule</label><p className="min-h-[44px] flex items-center px-3 rounded-xl border border-dashed border-line text-sm text-ink-soft">{c.employeeNo || "Attribué automatiquement"}</p></div>
            {isDG && <div><label className={label}>Valable jusqu'au</label><input type="date" value={c.validUntil || ""} onChange={set("validUntil")} className={field} /></div>}
          </div>
          <div className="flex flex-wrap items-center gap-4">
            <div className="w-20 h-26 rounded-xl overflow-hidden border border-line bg-surface-alt shrink-0" style={{ height: 104 }}>
              {c.photoUrl ? <img src={c.photoUrl} alt="" className="w-full h-full object-cover" /> : null}
            </div>
            <div>
              <label className="inline-flex items-center gap-2 px-4 min-h-[44px] rounded-xl bg-red-700 hover:bg-red-600 text-white text-sm font-bold cursor-pointer">
                {busy === "photo" ? "Envoi…" : c.photoUrl ? "Changer la photo" : "Ajouter la photo (obligatoire)"}
                <input type="file" accept="image/*" className="sr-only" onChange={(e) => { setToCrop(e.target.files?.[0] ?? null); e.target.value = ""; }} />
              </label>
              <p className="text-xs text-ink-faint mt-1">Visage de face, fond clair. Recadrée automatiquement en portrait.</p>
            </div>
          </div>
          {error && <div role="alert" className="rounded-xl border border-red-600/40 bg-red-500/10 px-3 py-2 text-sm text-ink">{error}</div>}
          {missing.length > 0 && <p className="text-sm text-amber-600">Il manque : {missing.join(" · ")}.</p>}
          <div className="flex flex-wrap gap-2">
            <button onClick={submit} disabled={busy !== null || missing.length > 0} className="glow-accent bg-gradient-to-br from-red-600 to-red-900 disabled:opacity-50 text-white text-sm font-bold px-6 rounded-xl min-h-[48px]">
              {busy === "save" ? "Envoi…" : editingId ? "Enregistrer les corrections" : isDG ? "Créer la carte" : "Soumettre à l'administration"}
            </button>
            <button onClick={onCancel} className={ghost}>Annuler</button>
          </div>
        </section>

        <section className="rounded-2xl border border-line bg-surface p-5 shadow-sm space-y-4 xl:sticky xl:top-4">
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-bold text-ink">Aperçu de la carte</h3>
            <div className="flex gap-2">
              {(["front", "back"] as const).map((s) => (
                <button key={s} onClick={() => setSide(s)} className={`px-4 min-h-[40px] rounded-xl border text-sm font-bold ${side === s ? "bg-red-700 text-white border-red-700" : "border-line text-ink-soft"}`}>{s === "front" ? "Recto" : "Verso"}</button>
              ))}
            </div>
          </div>
          <div className="flex justify-center"><ServiceCardView card={c} side={side} width={420} options={{ preview: true, holderSignature }} /></div>
          <p className="text-xs text-ink-faint">Le numéro de carte et la date de validité sont fixés par l&apos;administration à l&apos;approbation. Ce que vous voyez est ce qui sera imprimé.</p>
        </section>
      </div>
    </div>
  );
}

/**
 * The card on screen, front and back, as soon as it is approved: its holder (and the person who asked) can take it as a
 * PDF at the real card size, or as a picture of each face. It never replaces the printed card: the QR code and the
 * verification code still tell whether it is valid.
 */
function CardViewer({ card, onClose }: { card: ServiceCard; onClose: () => void }) {
  const [side, setSide] = useState<"front" | "back">("front");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const ready = card.status === "approved" || card.status === "issued";
  const holderSignature = useHolderSignature(card.holderUid);

  const run = async (what: string, job: () => Promise<void>) => {
    setBusy(what);
    setError("");
    try {
      await job();
    } catch (e: any) {
      setError(e?.message || "Le téléchargement a échoué. Réessayez.");
    } finally {
      setBusy(null);
    }
  };
  const pdf = () => run("pdf", async () => downloadBlob(await renderCardPdf(card, holderSignature), `${cardFileName(card, "pdf").replace(/-pdf$/, "")}.pdf`));
  const png = (s: "front" | "back") => run(s, async () => downloadBlob(await renderCardFace(card, s, { scale: 2, format: "png", holderSignature }), `${cardFileName(card, s === "front" ? "recto" : "verso")}.png`));
  const btn = "px-4 min-h-[44px] rounded-xl text-sm font-bold disabled:opacity-60";

  return (
    <div className="fixed inset-0 z-[90] bg-black/75 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Carte de service">
      <div className="w-full max-w-xl max-h-[92vh] overflow-y-auto rounded-2xl bg-surface border border-line p-5 text-ink shadow-2xl">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="font-bold text-lg">{card.firstName} {card.lastName}</h3>
            <p className="text-sm text-ink-soft">{card.jobTitle}{card.number ? ` · ${card.number}` : ""}</p>
          </div>
          <button onClick={onClose} aria-label="Fermer" className="w-10 h-10 rounded-lg text-ink-faint hover:text-ink">✕</button>
        </div>

        <div className="flex gap-2 mt-4">
          {(["front", "back"] as const).map((s) => (
            <button key={s} onClick={() => setSide(s)} className={`px-4 min-h-[40px] rounded-xl border text-sm font-bold ${side === s ? "bg-red-700 text-white border-red-700" : "border-line text-ink-soft"}`}>{s === "front" ? "Recto" : "Verso"}</button>
          ))}
        </div>
        <div className="mt-4 flex justify-center"><ServiceCardView card={card} side={side} width={480} options={{ preview: !ready, holderSignature }} /></div>

        {ready ? (
          <div className="mt-5 space-y-3">
            <p className="text-sm text-ink-soft">{card.status === "issued" ? "Votre carte est émise." : "Votre carte est approuvée : l'administration va l'imprimer."} Prenez-la dès maintenant :</p>
            <div className="flex flex-wrap gap-2">
              <button onClick={pdf} disabled={busy !== null} className={`${btn} bg-red-700 hover:bg-red-600 text-white`}>{busy === "pdf" ? "Préparation…" : "Télécharger en PDF"}</button>
              <button onClick={() => png("front")} disabled={busy !== null} className={`${btn} border border-line text-ink hover:border-red-600/50`}>{busy === "front" ? "Préparation…" : "Photo du recto"}</button>
              <button onClick={() => png("back")} disabled={busy !== null} className={`${btn} border border-line text-ink hover:border-red-600/50`}>{busy === "back" ? "Préparation…" : "Photo du verso"}</button>
            </div>
            {error && <p role="alert" className="text-sm text-red-500">{error}</p>}
            <p className="text-xs text-ink-faint">Le PDF est au format réel d'une carte (85,6 × 54 mm), recto puis verso. Le code QR au dos permet de vérifier que la carte est authentique.</p>
          </div>
        ) : (
          <p className="mt-5 text-sm text-ink-soft">{card.status === "submitted" ? "Aperçu de la demande. Le téléchargement sera possible dès l'approbation par l'administration." : "Cette carte n'est plus valable : le téléchargement n'est pas disponible."}</p>
        )}
      </div>
    </div>
  );
}
