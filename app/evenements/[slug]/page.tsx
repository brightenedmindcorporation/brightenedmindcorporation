import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { CheckCircle2, ChevronDown } from "lucide-react";
import EventIcon from "@/components/events/EventIcon";
import { EVENT_SERVICES, SHOW_EXAMPLE_PRICES, findEventService } from "@/content/events";

export function generateStaticParams() {
  return EVENT_SERVICES.map((s) => ({ slug: s.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const s = findEventService((await params).slug);
  if (!s) return {};
  return { title: `${s.title} — BM Events, Lubumbashi`, description: `${s.tagline} ${s.items[0]}. Demandez un devis gratuit à BM Events.` };
}

const WHATSAPP = "https://wa.me/243988830799?text=";

export default async function EventServicePage({ params }: { params: Promise<{ slug: string }> }) {
  const s = findEventService((await params).slug);
  if (!s) notFound();
  const others = EVENT_SERVICES.filter((o) => o.slug !== s.slug);
  const quoteHref = `/evenements/${s.slug}/devis`;

  return (
    <main className="min-h-screen bg-page text-ink font-sans antialiased">
      {/* HERO */}
      <section className="relative overflow-hidden bg-gradient-to-br from-red-950 via-red-900 to-black text-white pt-32 pb-14 md:pt-40 md:pb-20 px-6">
        {s.image && <Image src={s.image} alt="" fill priority sizes="100vw" className="object-cover opacity-25" />}
        <div className="absolute inset-0 bg-gradient-to-t from-black/60 to-transparent pointer-events-none" aria-hidden="true" />
        <div className="relative max-w-4xl mx-auto">
          <nav aria-label="Fil d'Ariane" className="text-sm text-white/70 mb-6">
            <Link href="/evenements" className="hover:text-white">BM Events</Link> <span aria-hidden="true">/</span> <span className="text-white">{s.title}</span>
          </nav>
          <div className="flex items-center gap-4 mb-5">
            <span className="p-4 rounded-2xl bg-white/10 border border-white/25"><EventIcon name={s.icon} className="h-9 w-9 text-[#ffb3bd]" aria-hidden="true" /></span>
            <span className="inline-block px-4 py-1.5 rounded-full bg-white/10 text-red-200 font-semibold text-xs tracking-[0.2em] uppercase border border-red-300/40">BM EVENTS</span>
          </div>
          <h1 className="text-4xl min-[400px]:text-5xl md:text-6xl font-extrabold tracking-tight mb-5">{s.title}</h1>
          <p className="text-xl text-white/90 leading-relaxed max-w-2xl mb-9">{s.tagline}</p>
          <div className="flex flex-col sm:flex-row gap-4">
            <Link href={quoteHref} className="glow-accent bg-gradient-to-br from-red-600 to-red-800 hover:from-red-500 hover:to-red-700 text-white font-bold px-8 min-h-[52px] inline-flex items-center justify-center rounded-xl text-lg transition">
              Demander un devis gratuit
            </Link>
            <a href={`${WHATSAPP}${encodeURIComponent(`Bonjour BM Events, je souhaite des informations sur : ${s.title}.`)}`} target="_blank" rel="noopener noreferrer" className="bg-white/10 text-white font-bold px-8 min-h-[52px] inline-flex items-center justify-center rounded-xl text-lg hover:bg-white/20 transition border border-white/40">
              Écrire sur WhatsApp
            </a>
          </div>
        </div>
      </section>

      {/* INTRO + CONTENT */}
      <section className="max-w-6xl mx-auto px-6 py-12 md:py-20 grid gap-12 lg:grid-cols-[1.3fr_1fr]">
        <div>
          <h2 className="text-2xl md:text-3xl font-bold mb-4 flex items-center gap-3"><span className="w-2 h-8 bg-red-600 rounded" /> En quoi consiste ce service</h2>
          <p className="text-lg text-ink-soft leading-relaxed">{s.intro}</p>
          <h3 className="text-xl font-bold mt-10 mb-4">Ce qui est proposé</h3>
          <ul className="space-y-3">
            {s.items.map((item) => (
              <li key={item} className="flex gap-3 text-ink-soft leading-relaxed">
                <CheckCircle2 className="h-6 w-6 shrink-0 text-red-500 mt-0.5" aria-hidden="true" />
                {item}
              </li>
            ))}
          </ul>
        </div>

        <aside className="space-y-6">
          <div className="rounded-3xl border border-line bg-surface p-6">
            <p className="text-xs font-bold uppercase tracking-wide text-ink-faint mb-3">Tarifs indicatifs{SHOW_EXAMPLE_PRICES ? " (exemples)" : ""}</p>
            <dl className="space-y-2.5 text-sm">
              {s.prices.map(([label, price]) => (
                <div key={label} className="flex items-baseline justify-between gap-3 border-b border-line/60 pb-2 last:border-0 last:pb-0">
                  <dt className="text-ink-soft">{label}</dt>
                  <dd className="font-bold text-ink whitespace-nowrap">{price}</dd>
                </div>
              ))}
            </dl>
            <p className="text-xs text-ink-faint mt-4 leading-relaxed">Le prix exact dépend de la date, du lieu et du matériel : chaque demande reçoit un devis personnalisé et gratuit.{SHOW_EXAMPLE_PRICES ? " (Prix d'exemple, à confirmer avant publication définitive.)" : ""}</p>
            <Link href={quoteHref} className="mt-5 inline-flex w-full items-center justify-center min-h-[48px] rounded-xl bg-red-700 hover:bg-red-600 text-white font-bold transition">Demander mon devis</Link>
          </div>
          <div className="rounded-3xl border border-line bg-surface-alt/50 p-6">
            <p className="text-xs font-bold uppercase tracking-wide text-ink-faint mb-3">Idéal pour</p>
            <ul className="flex flex-wrap gap-2">
              {s.ideal.map((i) => <li key={i} className="px-3 py-1.5 rounded-full bg-surface border border-line text-sm font-semibold text-ink-soft">{i}</li>)}
            </ul>
          </div>
        </aside>
      </section>

      {/* STRENGTHS */}
      <section className="bg-surface-sunken border-y border-line py-12 md:py-16 px-6">
        <div className="max-w-6xl mx-auto grid gap-6 md:grid-cols-3">
          {s.strengths.map((x) => (
            <div key={x.title} className="rounded-3xl border border-line bg-surface p-6">
              <p className="text-lg font-bold text-ink">{x.title}</p>
              <p className="mt-2 text-sm text-ink-soft leading-relaxed">{x.text}</p>
            </div>
          ))}
        </div>
      </section>

      {/* STEPS */}
      <section className="max-w-6xl mx-auto px-6 py-12 md:py-20">
        <h2 className="text-2xl md:text-3xl font-bold mb-10 text-center">Comment ça se passe</h2>
        <ol className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
          {s.steps.map((st, i) => (
            <li key={st.t} className="rounded-3xl border border-line bg-surface p-6">
              <span className="text-4xl font-black text-red-600/30 leading-none">{String(i + 1).padStart(2, "0")}</span>
              <p className="mt-3 text-lg font-bold">{st.t}</p>
              <p className="mt-1 text-sm text-ink-soft leading-relaxed">{st.d}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* FAQ */}
      <section className="bg-surface-sunken border-t border-line py-12 md:py-16 px-6">
        <div className="max-w-3xl mx-auto">
          <h2 className="text-2xl md:text-3xl font-bold mb-8 text-center">Questions fréquentes</h2>
          <div className="space-y-3">
            {s.faq.map((f) => (
              <details key={f.q} className="group rounded-2xl border border-line bg-surface p-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-bold text-ink min-h-[44px]">
                  {f.q}
                  <ChevronDown className="h-5 w-5 shrink-0 text-red-500 transition group-open:rotate-180" aria-hidden="true" />
                </summary>
                <p className="mt-3 text-ink-soft leading-relaxed">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-14 md:py-20 px-6 text-center border-t border-line">
        <div className="max-w-3xl mx-auto">
          <h2 className="text-2xl md:text-4xl font-extrabold mb-4">Prêt à organiser votre événement ?</h2>
          <p className="text-lg text-ink-soft mb-8">Quelques questions précises sur votre {s.title.toLowerCase()}, et nous vous répondons avec un devis clair, gratuit et sans engagement.</p>
          <Link href={quoteHref} className="glow-accent inline-flex items-center min-h-[56px] bg-gradient-to-br from-red-600 to-red-900 hover:from-red-500 hover:to-red-800 text-white font-bold px-10 rounded-xl text-lg transition">
            Demander un devis pour ce service
          </Link>
        </div>
      </section>

      {/* OTHER SERVICES */}
      <section className="max-w-6xl mx-auto px-6 pb-16">
        <h2 className="text-xl font-bold mb-5">Les autres services BM Events</h2>
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {others.map((o) => (
            <li key={o.slug}>
              <Link href={`/evenements/${o.slug}`} className="flex items-center gap-3 min-h-[56px] rounded-2xl border border-line bg-surface p-4 hover:border-red-600/50 transition">
                <EventIcon name={o.icon} className="h-5 w-5 text-red-500 shrink-0" aria-hidden="true" />
                <span className="font-semibold text-sm">{o.title}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </main>
  );
}
