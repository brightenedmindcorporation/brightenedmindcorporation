import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { Armchair, Boxes, Lightbulb, Mic2, Sparkles, Speaker, Tent, Truck } from "lucide-react";

export const metadata: Metadata = {
  title: "BM Events — Sonorisation, décoration et logistique événementielle",
  description:
    "BM Events : location de sonorisation (baffles, micros), décoration, chaises, tables, bâches et logistique pour vos mariages, conférences, anniversaires et cérémonies à Lubumbashi.",
};

// Draft content: the list of items and services is to be confirmed by the administration.
// The prices below are INVENTED EXAMPLES (US dollars) to design the page: replace them with the real tariff, then set SHOW_EXAMPLE_NOTICE to false.
const SHOW_EXAMPLE_NOTICE = true;
const categories = [
  {
    icon: Speaker,
    title: "Sonorisation",
    image: "/events/sonorisation.webp",
    quote: "Événements — Sonorisation",
    items: ["Location de baffles et enceintes", "Micros filaires et sans fil", "Table de mixage et amplificateurs", "Installation et technicien son sur place"],
    prices: [["Baffle 500 W (par jour)", "25 $"], ["Micro sans fil (par jour)", "10 $"], ["Table de mixage (par jour)", "30 $"], ["Technicien son (par événement)", "50 $"]],
  },
  {
    icon: Sparkles,
    title: "Décoration",
    image: "/events/decoration.webp",
    quote: "Événements — Décoration",
    items: ["Décoration de salle et de scène", "Fonds de scène, rideaux et tentures", "Éclairage d'ambiance", "Arche, tapis et accessoires"],
    prices: [["Décoration de scène simple", "150 $"], ["Arche fleurie", "80 $"], ["Tapis rouge (par mètre)", "5 $"], ["Rideaux et fond de scène", "100 $"]],
  },
  {
    icon: Armchair,
    title: "Mobilier",
    image: "/events/mobilier.webp",
    quote: "Événements — Location de mobilier",
    items: ["Location de chaises", "Location de tables", "Nappes et housses", "Fauteuils et espace d'honneur"],
    prices: [["Chaise avec housse (l'unité)", "1,5 $"], ["Table ronde (l'unité)", "8 $"], ["Nappe et chemin de table", "3 $"], ["Fauteuil d'honneur", "15 $"]],
  },
  {
    icon: Tent,
    title: "Bâches et chapiteaux",
    image: "",
    quote: "Événements — Bâches et chapiteaux",
    items: ["Bâches et chapiteaux de différentes tailles", "Montage et démontage", "Espaces couverts pour cérémonies en plein air"],
    prices: [["Bâche 10 × 10 m", "120 $"], ["Chapiteau 10 × 20 m", "300 $"], ["Montage et démontage", "60 $"]],
  },
  {
    icon: Truck,
    title: "Logistique",
    image: "",
    quote: "Événements — Logistique",
    items: ["Transport du matériel", "Livraison et installation sur le lieu", "Coordination le jour J", "Reprise du matériel après l'événement"],
    prices: [["Transport en ville (par trajet)", "40 $"], ["Installation et reprise", "60 $"], ["Coordinateur le jour J", "50 $"]],
  },
  {
    icon: Boxes,
    title: "Pack sur mesure",
    image: "",
    quote: "Événements — Pack complet",
    items: ["Sonorisation + décoration + mobilier réunis", "Un seul interlocuteur pour tout l'événement", "Tarif adapté à votre budget"],
    prices: [["Pack Essentiel (50 invités)", "à partir de 350 $"], ["Pack Confort (150 invités)", "à partir de 900 $"], ["Pack Prestige (300 invités)", "à partir de 1 800 $"]],
  },
];

const occasions = ["Mariages et dots", "Anniversaires", "Conférences et séminaires", "Cultes et cérémonies", "Fêtes d'entreprise", "Funérailles et deuils"];

const steps = [
  { n: "01", t: "Votre demande", d: "Date, lieu, nombre d'invités et matériel souhaité : par le formulaire ou sur WhatsApp." },
  { n: "02", t: "Le devis", d: "Nous vous répondons avec une proposition claire, écrite avant tout engagement." },
  { n: "03", t: "La livraison", d: "Le matériel est transporté, installé et testé avant l'arrivée des invités." },
  { n: "04", t: "Le jour J", d: "Une équipe BM reste disponible pendant l'événement, puis reprend le matériel." },
];

export default function EvenementsPage() {
  return (
    <main className="min-h-screen bg-page text-ink font-sans antialiased">
      {/* HERO */}
      <section className="relative overflow-hidden bg-gradient-to-br from-red-950 via-red-900 to-black text-white pt-32 pb-16 md:pt-40 md:pb-24 px-6">
        <div className="absolute inset-0 opacity-20 pointer-events-none" aria-hidden="true">
          <Mic2 className="absolute -right-6 -top-6 h-64 w-64" />
          <Lightbulb className="absolute left-4 bottom-0 h-40 w-40" />
        </div>
        <div className="relative max-w-4xl mx-auto text-center">
          <span className="inline-block px-4 py-1.5 rounded-full bg-white/10 text-red-200 font-semibold text-xs tracking-[0.2em] uppercase mb-4 border border-red-300/40">
            BM EVENTS
          </span>
          <h1 className="text-4xl min-[400px]:text-5xl md:text-6xl font-extrabold tracking-tight mb-6">
            Vos événements, <span className="text-[#ffb3bd]">de la sono à la décoration</span>
          </h1>
          <p className="text-xl text-white/85 mb-10 leading-relaxed max-w-2xl mx-auto">
            Location de baffles et de micros, décoration, chaises, tables, bâches et logistique : tout le nécessaire pour réussir votre cérémonie.
          </p>
          <div className="flex flex-col sm:flex-row gap-4 justify-center">
            <Link href="/devis?service=Événements" className="glow-accent bg-gradient-to-br from-red-600 to-red-800 hover:from-red-500 hover:to-red-700 text-white font-bold px-8 min-h-[52px] inline-flex items-center justify-center rounded-xl text-lg transition-all">
              Demander un devis gratuit
            </Link>
            <a href="#services" className="bg-white/10 text-white font-bold px-8 min-h-[52px] inline-flex items-center justify-center rounded-xl text-lg hover:bg-white/20 transition border border-white/40">
              Voir nos services
            </a>
          </div>
        </div>
      </section>

      {/* OCCASIONS */}
      <section className="bg-surface-sunken border-b border-line py-8 px-6">
        <ul className="max-w-5xl mx-auto flex flex-wrap justify-center gap-3">
          {occasions.map((o) => (
            <li key={o} className="px-4 py-2 rounded-full bg-surface border border-line text-sm font-semibold text-ink-soft">
              {o}
            </li>
          ))}
        </ul>
      </section>

      {/* SERVICES */}
      <section id="services" className="max-w-7xl mx-auto px-6 py-12 md:py-20">
        <h2 className="text-3xl md:text-4xl font-bold text-ink flex items-center gap-3 mb-12 border-b border-line pb-6">
          <span className="w-2 h-10 bg-red-600 rounded" /> Ce que nous proposons
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-8">
          {categories.map((c) => {
            const Icon = c.icon;
            return (
              <div key={c.title} className="group bg-surface/60 rounded-3xl border border-line overflow-hidden transition-all duration-300 hover:border-red-600 hover:-translate-y-2 hover:shadow-2xl hover:shadow-red-600/10 flex flex-col">
                <div className="relative aspect-video bg-gradient-to-br from-red-950 via-red-900 to-black">
                  {c.image ? (
                    <Image src={c.image} alt={`Illustration : ${c.title}`} fill sizes="(max-width: 768px) 100vw, (max-width: 1024px) 50vw, 33vw" className="object-cover group-hover:scale-105 transition duration-700" />
                  ) : (
                    <div className="absolute inset-0 flex items-center justify-center" aria-hidden="true">
                      <Icon className="h-20 w-20 text-white/70" />
                    </div>
                  )}
                </div>
                <div className="p-8 flex flex-col flex-1">
                <div className="flex items-center gap-5 mb-5">
                  <div className="p-4 bg-surface-alt rounded-2xl border border-line group-hover:border-red-600/50 transition-colors">
                    <Icon className="w-8 h-8 text-red-500" aria-hidden="true" />
                  </div>
                  <h3 className="text-xl font-bold text-ink group-hover:text-red-500 transition-colors">{c.title}</h3>
                </div>
                <ul className="space-y-2 text-ink-soft leading-relaxed">
                  {c.items.map((item) => (
                    <li key={item} className="flex gap-2">
                      <span className="mt-2 h-1.5 w-1.5 shrink-0 rounded-full bg-red-600" aria-hidden="true" />
                      {item}
                    </li>
                  ))}
                </ul>
                <div className="mt-5 rounded-2xl border border-line bg-surface-alt/50 p-4">
                  <p className="text-xs font-bold uppercase tracking-wide text-ink-faint mb-2">
                    Tarifs indicatifs{SHOW_EXAMPLE_NOTICE ? " (exemples)" : ""}
                  </p>
                  <dl className="space-y-1.5 text-sm">
                    {c.prices.map(([label, price]) => (
                      <div key={label} className="flex items-baseline justify-between gap-3">
                        <dt className="text-ink-soft">{label}</dt>
                        <dd className="font-bold text-ink whitespace-nowrap">{price}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
                <Link href={`/devis?service=${encodeURIComponent(c.quote)}`} className="mt-5 inline-flex items-center min-h-[44px] text-base font-bold text-red-700 dark:text-red-300 hover:underline">
                  Demander un devis pour ce service →
                </Link>
                </div>
              </div>
            );
          })}
        </div>
        <p className="mt-8 text-sm text-ink-soft">Les tarifs sont indicatifs et dépendent de la date, du lieu et du matériel : chaque demande reçoit un devis personnalisé et gratuit.{SHOW_EXAMPLE_NOTICE ? " (Prix d'exemple, à remplacer par le vrai tarif avant publication.)" : ""}</p>
      </section>

      {/* HOW WE WORK */}
      <section className="bg-surface-sunken border-t border-line py-12 md:py-20 px-6">
        <div className="max-w-6xl mx-auto">
          <div className="text-center mb-12">
            <h2 className="text-3xl md:text-4xl font-bold text-ink mb-3">Comment nous travaillons</h2>
            <p className="text-ink-soft text-sm max-w-xl mx-auto">Un parcours simple, de votre première demande au jour de l&apos;événement.</p>
          </div>
          <ol className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {steps.map((s) => (
              <li key={s.n} className="rounded-3xl border border-line bg-surface p-6">
                <span className="text-4xl font-black text-red-600/30 leading-none">{s.n}</span>
                <p className="mt-3 text-lg font-bold text-ink">{s.t}</p>
                <p className="mt-1 text-sm text-ink-soft leading-relaxed">{s.d}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* CALL TO ACTION */}
      <section className="bg-page py-14 md:py-24 px-6 border-t border-line text-center">
        <div className="max-w-4xl mx-auto">
          <h2 className="text-2xl min-[400px]:text-3xl md:text-4xl font-extrabold text-ink mb-6">Un événement en préparation ?</h2>
          <p className="text-xl text-ink-soft mb-10 max-w-2xl mx-auto">BM Events s&apos;occupe du matériel pour que vous profitiez de votre journée.</p>
          <Link href="/devis?service=Événements" className="glow-accent inline-flex items-center min-h-[56px] bg-gradient-to-br from-red-600 to-red-900 hover:from-red-500 hover:to-red-800 text-white font-bold px-10 rounded-full text-xl transition hover:scale-105">
            Demander un devis gratuit
          </Link>
          <p className="mt-6">
            <a href="https://wa.me/243988830799?text=Bonjour%20BM%20Events%2C%20je%20souhaite%20un%20devis%20pour%20mon%20%C3%A9v%C3%A9nement." target="_blank" rel="noopener noreferrer" className="inline-flex items-center min-h-[44px] text-sm font-bold text-emerald-700 dark:text-emerald-300 hover:underline">
              Ou écrivez-nous sur WhatsApp
            </a>
          </p>
        </div>
      </section>
    </main>
  );
}
