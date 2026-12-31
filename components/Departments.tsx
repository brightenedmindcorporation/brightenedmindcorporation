"use client";

import Link from "next/link";
import Image from "next/image";
import { motion } from "framer-motion";
import { Speaker } from "lucide-react";
import FadeIn from "./FadeIn";

const departments = [
  {
    title: "BM Communication",
    description:
      "Valoriser l’image des particuliers, des entreprises et des institutions grâce à des services professionnels de communication visuelle, audiovisuelle et digitale.",
    image: "/communication.webp",
    url: "/communication"
  },

  {
    title: "BM Academia",
    description:
      "Former et renforcer les compétences linguistiques, professionnelles et entrepreneuriales des apprenants pour favoriser leur insertion et leur réussite.",
    image: "/academy.webp",
    url: "/academia"
  },

  {
    title: "BM Domestica",
    description:
      "Assurer le recrutement, la sélection, la formation et le placement du personnel domestique qualifié afin de répondre aux besoins des ménages avec professionnalisme, confiance et efficacité.",
    image: "/domestica.webp",
    url: "/domestica"
  },

  {
    title: "BM Events",
    description:
      "Sonorisation, décoration, location de chaises, tables et bâches, logistique : tout le matériel et l’organisation pour réussir vos événements.",
    image: "",
    url: "/evenements"
  }
];

export default function Departments() {
  return (
    <FadeIn>
      <section
        id="departments"
        className="py-16 md:py-32 bg-page"
      >
        <div className="max-w-7xl mx-auto px-8">

          {/* TITLE */}
          <div className="text-center mb-20">
            <p className="uppercase tracking-[4px] text-red-500 font-semibold text-sm">
              Nos Départements
            </p>

            <h2 className="text-3xl min-[400px]:text-4xl md:text-5xl font-black mt-6 text-ink leading-tight">
              Quatre expertises.
              <br />
              <span className="text-gradient-red">
                Une mission commune.
              </span>
            </h2>

            <div className="divider-red w-24 mx-auto mt-8" />
          </div>

          {/* CARDS */}
          <div className="grid md:grid-cols-2 lg:grid-cols-4 gap-8">
            {departments.map((dep, index) => (
              <motion.div
                key={dep.title}
                initial={{ opacity: 0, y: 80 }}
                whileInView={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.7, delay: index * 0.2 }}
                viewport={{ once: true }}
                whileHover={{
                  y: -12,
                  scale: 1.02
                }}
                className="bg-surface/80 border border-line hover:border-red-700/40 rounded-[30px] overflow-hidden shadow-xl shadow-black/30 group transition-all duration-500"
              >

                {/* IMAGE */}
                <div className="relative h-[240px] overflow-hidden">
                  {dep.image ? (
                    <Image
                      src={dep.image}
                      alt={dep.title}
                      fill
                      sizes="(max-width: 1024px) 100vw, 25vw"
                      className="object-cover group-hover:scale-110 transition duration-700"
                    />
                  ) : (
                    <div className="absolute inset-0 bg-gradient-to-br from-red-900 via-red-800 to-black flex items-center justify-center" aria-hidden="true">
                      <Speaker className="h-24 w-24 text-white/80 group-hover:scale-110 transition duration-700" />
                    </div>
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-black/10 to-transparent"></div>
                </div>

                {/* CONTENT */}
                <div className="p-8">
                  <h3 className="text-2xl font-bold text-ink">
                    {dep.title}
                  </h3>

                  <p className="mt-5 text-ink-soft leading-8 font-sans">
                    {dep.description}
                  </p>

                  <Link
                    href={dep.url}
                    className="inline-flex items-center gap-2 mt-8 text-red-400 font-semibold hover:text-red-300 hover:gap-3 transition-all"
                  >
                    Accéder à la page →
                  </Link>
                </div>

              </motion.div>
            ))}
          </div>

        </div>
      </section>
    </FadeIn>
  );
}