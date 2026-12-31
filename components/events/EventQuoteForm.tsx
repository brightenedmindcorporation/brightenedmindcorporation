"use client";

import { useState } from "react";
import Link from "next/link";
import { CheckCircle2, Paperclip, X } from "lucide-react";
import { OCCASIONS, type EventService, type QuoteField } from "@/content/events";
import EventIcon from "@/components/events/EventIcon";

const WHATSAPP = "243988830799";
const input = "w-full min-h-[48px] bg-surface-sunken/60 border border-line rounded-xl px-4 py-3 text-ink focus:outline-none focus:border-red-600/60 focus:ring-2 focus:ring-red-600/30 transition";
const labelCls = "block text-sm font-semibold text-ink mb-2";
const todayIso = () => new Date().toISOString().slice(0, 10);
const frDate = (iso: string) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");

type Values = Record<string, string | string[]>;

/** The quote request of one BM Events service: the questions common to every event, then the ones of this service. */
export default function EventQuoteForm({ service }: { service: EventService }) {
  const [v, setV] = useState<Values>({ occasion: OCCASIONS[0], setting: "Je ne sais pas encore" });
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("+243 ");
  const [notes, setNotes] = useState("");
  const [photo, setPhoto] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<string | null>(null);

  const text = (k: string) => (typeof v[k] === "string" ? (v[k] as string) : "");
  const set = (k: string, value: string | string[]) => { setV((x) => ({ ...x, [k]: value })); setErrors((e) => (e[k] ? { ...e, [k]: "" } : e)); };
  const toggle = (k: string, option: string) => {
    const cur = Array.isArray(v[k]) ? (v[k] as string[]) : [];
    set(k, cur.includes(option) ? cur.filter((o) => o !== option) : [...cur, option]);
  };

  const specific = (f: QuoteField) => {
    const id = `q-${f.id}`;
    return (
      <div key={f.id} className={f.type === "textarea" || f.type === "checks" ? "sm:col-span-2" : ""}>
        <label htmlFor={id} className={labelCls}>{f.label}</label>
        {f.type === "text" && <input id={id} className={input} value={text(f.id)} placeholder={f.placeholder} onChange={(e) => set(f.id, e.target.value)} />}
        {f.type === "number" && <input id={id} type="number" inputMode="numeric" min={f.min ?? 0} className={input} value={text(f.id)} placeholder={f.placeholder} onChange={(e) => set(f.id, e.target.value)} />}
        {f.type === "textarea" && <textarea id={id} rows={3} className={input} value={text(f.id)} placeholder={f.placeholder} onChange={(e) => set(f.id, e.target.value)} />}
        {f.type === "select" && (
          <select id={id} className={input} value={text(f.id)} onChange={(e) => set(f.id, e.target.value)}>
            <option value="">— Choisir —</option>
            {f.options.map((o) => <option key={o} value={o}>{o}</option>)}
          </select>
        )}
        {f.type === "checks" && (
          <div id={id} className="grid gap-2 sm:grid-cols-2">
            {f.options.map((o) => {
              const on = Array.isArray(v[f.id]) && (v[f.id] as string[]).includes(o);
              return (
                <button type="button" key={o} onClick={() => toggle(f.id, o)} aria-pressed={on} className={`flex items-center gap-3 text-left min-h-[48px] px-4 rounded-xl border text-sm font-semibold transition ${on ? "border-red-600 bg-red-600/10 text-ink" : "border-line bg-surface-sunken/60 text-ink-soft hover:border-red-600/40"}`}>
                  <span className={`h-5 w-5 shrink-0 rounded-md border flex items-center justify-center ${on ? "bg-red-600 border-red-600 text-white" : "border-line"}`}>{on && <CheckCircle2 size={14} aria-hidden="true" />}</span>
                  {o}
                </button>
              );
            })}
          </div>
        )}
        {f.hint && <p className="mt-1.5 text-xs text-ink-faint">{f.hint}</p>}
      </div>
    );
  };

  /** The request written as plain lines: this is what the administration reads in its "Devis" tab and e-mail. */
  const buildMessage = () => {
    const lines: string[] = [`Demande de devis : ${service.title}`, "", "— L'ÉVÉNEMENT —", `Occasion : ${text("occasion")}`, `Date : ${frDate(text("date"))}`, `Lieu : ${text("place")}`, `Nombre d'invités : ${text("guests")}`, `Intérieur ou extérieur : ${text("setting")}`];
    if (text("budget").trim()) lines.push(`Budget approximatif : ${text("budget").trim()}`);
    lines.push("", `— ${service.title.toUpperCase()} —`);
    for (const f of service.fields) {
      const value = Array.isArray(v[f.id]) ? (v[f.id] as string[]).join(", ") : text(f.id).trim();
      if (value) lines.push(`${f.label} : ${value}`);
    }
    if (notes.trim()) lines.push("", "— PRÉCISIONS —", notes.trim());
    return lines.join("\n");
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const errs: Record<string, string> = {};
    if (!text("date")) errs.date = "Indiquez la date de l'événement.";
    else if (text("date") < todayIso()) errs.date = "Cette date est déjà passée.";
    if (text("place").trim().length < 3) errs.place = "Indiquez le lieu (quartier, salle ou adresse).";
    if (!(Number(text("guests")) >= 1)) errs.guests = "Indiquez le nombre d'invités, même approximatif.";
    if (name.trim().length < 3) errs.name = "Écrivez votre nom complet.";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email.trim())) errs.email = "Cette adresse e-mail n'est pas complète. Exemple : prenom@gmail.com";
    if (phone.replace(/\D/g, "").length < 8) errs.phone = "Indiquez un numéro pour vous joindre rapidement (idéalement WhatsApp).";
    setErrors(errs);
    if (Object.keys(errs).length) {
      document.querySelector<HTMLElement>("[aria-invalid='true']")?.focus();
      return;
    }
    setSubmitting(true);
    try {
      const form = new FormData();
      form.append("name", name.trim());
      form.append("email", email.trim());
      form.append("phone", phone.trim());
      form.append("service", service.quote);
      form.append("message", buildMessage());
      if (photo) form.append("attachment", photo);
      const response = await fetch("/api/devis/submit", { method: "POST", body: form });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || "Erreur serveur");
      setSent(buildMessage());
    } catch (err: any) {
      setError(err.message || "Une erreur est survenue. Réessayez ou écrivez-nous sur WhatsApp.");
    } finally {
      setSubmitting(false);
    }
  };

  const err = (k: string) => (errors[k] ? <p role="alert" className="field-error">{errors[k]}</p> : null);
  const whatsappText = encodeURIComponent(`Bonjour BM Events, je viens d'envoyer une demande de devis pour : ${service.title} (${frDate(text("date"))}, ${text("place")}).`);

  if (sent) {
    return (
      <main className="min-h-screen bg-page text-ink font-sans pt-32 pb-16 px-4 sm:px-6">
        <div className="max-w-2xl mx-auto rounded-3xl border border-red-600/40 bg-red-600/5 p-6 sm:p-10 text-center">
          <CheckCircle2 className="h-12 w-12 text-emerald-500 mx-auto mb-4" aria-hidden="true" />
          <h1 role="status" className="text-2xl md:text-3xl font-extrabold mb-3">Demande bien reçue. Merci !</h1>
          <p className="text-ink-soft">L&apos;équipe de BM Events vous répond en général dans la journée (au plus tard sous 24 heures ouvrables), sur votre e-mail ou votre WhatsApp.</p>
          <pre className="mt-6 text-left whitespace-pre-wrap rounded-2xl border border-line bg-surface p-4 text-sm text-ink-soft font-sans">{sent}</pre>
          <div className="mt-8 flex flex-col sm:flex-row gap-3 justify-center">
            <a href={`https://wa.me/${WHATSAPP}?text=${whatsappText}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center justify-center min-h-[48px] px-6 rounded-xl bg-green-600 hover:bg-green-700 text-white font-bold">Écrire sur WhatsApp pour aller plus vite</a>
            <Link href="/evenements" className="inline-flex items-center justify-center min-h-[48px] px-6 rounded-xl border border-line font-bold text-ink hover:border-red-600/50">Retour à BM Events</Link>
          </div>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-page text-ink font-sans pt-28 pb-16 px-4 sm:px-6">
      <div className="max-w-6xl mx-auto grid gap-8 lg:grid-cols-[1fr_320px]">
        <form onSubmit={submit} noValidate className="glass-panel rounded-3xl p-5 sm:p-8 md:p-10 space-y-10 shadow-2xl shadow-black/30">
          <header>
            <nav aria-label="Fil d'Ariane" className="text-sm text-ink-faint mb-3">
              <Link href="/evenements" className="hover:text-ink">BM Events</Link> / <Link href={`/evenements/${service.slug}`} className="hover:text-ink">{service.title}</Link> / <span className="text-ink">Devis</span>
            </nav>
            <h1 className="text-3xl md:text-4xl font-extrabold">Devis : {service.title}</h1>
            <p className="text-ink-soft mt-2">Quelques questions précises pour vous répondre avec un devis juste. Cela prend environ trois minutes. Rien ne vous engage.</p>
          </header>

          {error && <p role="alert" className="field-error text-center">{error}</p>}

          <fieldset className="space-y-6">
            <legend className="text-xl font-bold flex items-center gap-3 mb-2"><span className="w-8 h-8 rounded-full bg-red-600 text-white text-sm flex items-center justify-center">1</span> Votre événement</legend>
            <div className="grid gap-6 sm:grid-cols-2">
              <div>
                <label htmlFor="occasion" className={labelCls}>Occasion</label>
                <select id="occasion" className={input} value={text("occasion")} onChange={(e) => set("occasion", e.target.value)}>{OCCASIONS.map((o) => <option key={o} value={o}>{o}</option>)}</select>
              </div>
              <div>
                <label htmlFor="date" className={labelCls}>Date de l&apos;événement *</label>
                <input id="date" type="date" min={todayIso()} className={input} value={text("date")} aria-invalid={!!errors.date} onChange={(e) => set("date", e.target.value)} />
                {err("date")}
              </div>
              <div>
                <label htmlFor="place" className={labelCls}>Lieu *</label>
                <input id="place" className={input} value={text("place")} placeholder="Quartier, salle ou adresse" aria-invalid={!!errors.place} onChange={(e) => set("place", e.target.value)} />
                {err("place")}
              </div>
              <div>
                <label htmlFor="guests" className={labelCls}>Nombre d&apos;invités *</label>
                <input id="guests" type="number" inputMode="numeric" min={1} className={input} value={text("guests")} placeholder="ex. 150" aria-invalid={!!errors.guests} onChange={(e) => set("guests", e.target.value)} />
                {err("guests")}
              </div>
              <div>
                <label htmlFor="setting" className={labelCls}>Intérieur ou extérieur</label>
                <select id="setting" className={input} value={text("setting")} onChange={(e) => set("setting", e.target.value)}>{["Intérieur (salle)", "Extérieur (plein air)", "Les deux", "Je ne sais pas encore"].map((o) => <option key={o} value={o}>{o}</option>)}</select>
              </div>
              <div>
                <label htmlFor="budget" className={labelCls}>Budget approximatif (facultatif)</label>
                <input id="budget" className={input} value={text("budget")} placeholder="ex. 500 $" onChange={(e) => set("budget", e.target.value)} />
                <p className="mt-1.5 text-xs text-ink-faint">Cela nous aide à proposer ce qui compte le plus pour vous.</p>
              </div>
            </div>
          </fieldset>

          <fieldset className="space-y-6">
            <legend className="text-xl font-bold flex items-center gap-3 mb-2"><span className="w-8 h-8 rounded-full bg-red-600 text-white text-sm flex items-center justify-center">2</span> Votre besoin : {service.title.toLowerCase()}</legend>
            <div className="grid gap-6 sm:grid-cols-2">{service.fields.map(specific)}</div>
            {service.photo && (
              <div>
                <label className={labelCls}>Une photo d&apos;inspiration (facultatif)</label>
                {photo ? (
                  <div className="inline-flex items-center gap-2 rounded-xl border border-line bg-surface px-3 py-2 text-sm">
                    <Paperclip size={15} aria-hidden="true" /> {photo.name}
                    <button type="button" onClick={() => setPhoto(null)} aria-label="Retirer la photo" className="ml-1 text-ink-faint hover:text-red-500"><X size={16} /></button>
                  </div>
                ) : (
                  <input type="file" accept="image/*,.pdf" onChange={(e) => setPhoto(e.target.files?.[0] ?? null)} className="block text-sm text-ink" />
                )}
              </div>
            )}
          </fieldset>

          <fieldset className="space-y-6">
            <legend className="text-xl font-bold flex items-center gap-3 mb-2"><span className="w-8 h-8 rounded-full bg-red-600 text-white text-sm flex items-center justify-center">3</span> Vos coordonnées</legend>
            <div className="grid gap-6 sm:grid-cols-2">
              <div>
                <label htmlFor="name" className={labelCls}>Nom complet *</label>
                <input id="name" autoComplete="name" className={input} value={name} aria-invalid={!!errors.name} onChange={(e) => { setName(e.target.value); setErrors((x) => ({ ...x, name: "" })); }} />
                {err("name")}
              </div>
              <div>
                <label htmlFor="email" className={labelCls}>Adresse e-mail *</label>
                <input id="email" type="email" inputMode="email" autoComplete="email" className={input} value={email} placeholder="votre@email.com" aria-invalid={!!errors.email} onChange={(e) => { setEmail(e.target.value); setErrors((x) => ({ ...x, email: "" })); }} />
                {err("email")}
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="phone" className={labelCls}>Téléphone / WhatsApp *</label>
                <input id="phone" type="tel" inputMode="tel" autoComplete="tel" className={input} value={phone} aria-invalid={!!errors.phone} onChange={(e) => { setPhone(e.target.value); setErrors((x) => ({ ...x, phone: "" })); }} />
                {err("phone")}
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="notes" className={labelCls}>Autre chose à nous dire ? (facultatif)</label>
                <textarea id="notes" rows={3} className={input} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Horaires, contraintes du lieu, demande particulière…" />
              </div>
            </div>
          </fieldset>

          <div>
            <button type="submit" disabled={submitting} className="glow-accent w-full sm:w-auto min-h-[56px] px-10 rounded-xl bg-gradient-to-br from-red-600 to-red-900 hover:from-red-500 hover:to-red-800 disabled:opacity-60 text-white font-bold text-lg transition">
              {submitting ? "Envoi…" : "Envoyer ma demande de devis"}
            </button>
            <p className="mt-3 text-sm text-ink-faint">Réponse en général dans la journée, au plus tard sous 24 heures ouvrables. Devis gratuit et sans engagement.</p>
          </div>
        </form>

        <aside className="lg:sticky lg:top-28 self-start space-y-4">
          <div className="rounded-3xl border border-line bg-surface p-6">
            <div className="flex items-center gap-3 mb-4">
              <span className="p-3 rounded-2xl bg-surface-alt border border-line"><EventIcon name={service.icon} className="h-6 w-6 text-red-500" aria-hidden="true" /></span>
              <div><p className="text-xs font-bold uppercase tracking-wide text-ink-faint">Votre demande</p><p className="font-bold">{service.title}</p></div>
            </div>
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between gap-3"><dt className="text-ink-soft">Occasion</dt><dd className="font-semibold text-right">{text("occasion")}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-ink-soft">Date</dt><dd className="font-semibold text-right">{text("date") ? frDate(text("date")) : "—"}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-ink-soft">Lieu</dt><dd className="font-semibold text-right">{text("place") || "—"}</dd></div>
              <div className="flex justify-between gap-3"><dt className="text-ink-soft">Invités</dt><dd className="font-semibold text-right">{text("guests") || "—"}</dd></div>
            </dl>
          </div>
          <div className="rounded-3xl border border-line bg-surface-alt/50 p-6 text-sm text-ink-soft leading-relaxed">
            <p className="font-bold text-ink mb-1">Plus simple sur WhatsApp ?</p>
            <p>Écrivez-nous directement, nous vous posons les questions un par un.</p>
            <a href={`https://wa.me/${WHATSAPP}?text=${encodeURIComponent(`Bonjour BM Events, je souhaite un devis pour : ${service.title}.`)}`} target="_blank" rel="noopener noreferrer" className="mt-3 inline-flex items-center min-h-[44px] font-bold text-emerald-700 dark:text-emerald-300 underline">Ouvrir WhatsApp</a>
          </div>
        </aside>
      </div>
    </main>
  );
}
