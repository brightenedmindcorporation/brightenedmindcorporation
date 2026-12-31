import type { Metadata } from "next";
import { notFound } from "next/navigation";
import EventQuoteForm from "@/components/events/EventQuoteForm";
import { EVENT_SERVICES, findEventService } from "@/content/events";

export function generateStaticParams() {
  return EVENT_SERVICES.map((s) => ({ slug: s.slug }));
}

export async function generateMetadata({ params }: { params: Promise<{ slug: string }> }): Promise<Metadata> {
  const s = findEventService((await params).slug);
  if (!s) return {};
  return { title: `Devis ${s.title} — BM Events`, description: `Demandez un devis gratuit pour votre ${s.title.toLowerCase()} : quelques questions précises et BM Events vous répond.` };
}

export default async function EventQuotePage({ params }: { params: Promise<{ slug: string }> }) {
  const s = findEventService((await params).slug);
  if (!s) notFound();
  return <EventQuoteForm service={s} />;
}
