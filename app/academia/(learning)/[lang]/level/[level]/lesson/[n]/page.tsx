"use client";

import { useLevel, frenchFor } from "@/lib/academy/contentClient";
import { useAccessGuard } from "@/lib/academy/useAccessGuard";
import { useActiveTime } from "@/lib/academy/useActiveTime";
import { canAccessLevel } from "@/lib/academy/levelAccess";
import Link from "next/link";
import BackToLevel from "@/components/academy/BackToLevel";
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { PenLine } from "lucide-react";
import { findProgramBySlug } from "@/content/curriculum";
import LessonRenderer from "@/components/academy/LessonRenderer";
import { isOfficeProgram } from "@/content/curriculum";
import { useFrenchVisible } from "@/lib/academy/frenchHelp";
import { getLevelProgress, isLessonUnlocked, markLessonStudied } from "@/lib/academy/progress";
import { pullProgress, syncProgress } from "@/lib/academy/progressSync";
import { logActivity } from "@/lib/academy/activity";

export default function LessonPage() {
  const [showFr] = useFrenchVisible();
  const router = useRouter();
  const params = useParams<{ lang: string; level: string; n: string }>();
  const langSlug = params.lang;
  const level = Number(params.level);
  const lessonId = Number(params.n);
  const base = `/academia/${langSlug}/level/${level}`;

  // Every lesson is shown one step at a time; a student can switch to the whole lesson at once.
  const stepEligible = true;
  const [stepMode, setStepMode] = useState(true);
  const [checked, setChecked] = useState(false);
  const [unlocked, setUnlocked] = useState(false);

  const { curriculum, loading: courseLoading, error: courseError } = useLevel(langSlug, level);
  const programCode = findProgramBySlug(langSlug)?.code;
  const lesson = curriculum?.lessons.find((l) => l.id === lessonId) ?? null;
  useAccessGuard(programCode, router);

  // Active time on this page, shown to the administration.
  useActiveTime(unlocked && curriculum ? `${programCode}-${level}-lesson-${lessonId}` : null);

  useEffect(() => {
    let alive = true;
    const run = () => {
    if (!alive) return;
    try {
      const savedStudent = localStorage.getItem("loggedStudent");
      if (!savedStudent) {
        router.push("/login");
        return;
      }
      const parsed = JSON.parse(savedStudent);
      const enrollment = (parsed.enrollments || []).find(
        (e: any) => e.langCode === programCode && e.status === "Approved"
      );
      if (!enrollment) {
        router.push(`/login?program=${programCode ?? ""}`);
        return;
      }
      // A level is reachable from the one the student registered at, up to the highest the administration unlocked.
      if (!canAccessLevel(enrollment, level)) {
        router.push("/academia/dashboard");
        return;
      }
      const progress = getLevelProgress(langSlug, level);
      if (!isLessonUnlocked(progress, lessonId, enrollment.studyDays)) {
        router.push(base);
        return;
      }
      setUnlocked(true);
      // Count the lesson as studied (visible to the teacher and the admin).
      const updated = markLessonStudied(langSlug, level, lessonId);
      if (updated && programCode) syncProgress(programCode, level, updated);
      // (The lesson itself may still be on its way from the server here: the title is only added when it is known.)
      logActivity("lesson_open", `Leçon ${lessonId}${lesson?.title ? ` : ${lesson.title}` : ""} (${findProgramBySlug(langSlug)?.label ?? langSlug}, niveau ${level})`, { langCode: programCode, level, lessonId });
    } catch (error) {
      console.error("Erreur lors de la vérification de la session :", error);
      router.push("/login");
    } finally {
      setChecked(true);
    }
    };
    // Bring in what the server knows first (other devices, a lesson opened by the administration).
    pullProgress(langSlug, programCode, level).then(run);
    return () => {
      alive = false;
    };
  }, [router, langSlug, level, lessonId, base, programCode]);

  if (courseLoading) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-surface-sunken text-ink-soft">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-4 border-red-600 border-t-transparent rounded-full animate-spin" />
          <p className="text-lg font-semibold text-ink-soft">Chargement du cours…</p>
        </div>
      </main>
    );
  }
  if (courseError) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-surface-sunken text-ink-soft text-center px-6">
        <div>
          <p className="text-2xl font-bold text-ink mb-2">Accès impossible</p>
          <p className="text-ink-soft">{courseError}</p>
          <a href="/academia/dashboard" className="inline-block mt-6 text-red-500 hover:text-red-400 font-semibold">
            ← Retour au tableau de bord
          </a>
        </div>
      </main>
    );
  }
  if (lesson?.locked) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-surface-sunken text-ink-soft text-center px-6">
        <div>
          <p className="text-2xl font-bold text-ink mb-2">Pas encore ouvert</p>
          <p className="text-ink-soft max-w-md">Cette leçon s&apos;ouvre selon votre rythme d&apos;étude, après la réussite du quiz précédent. Si votre espace l&apos;affiche pourtant comme ouvert, reconnectez-vous ou contactez l&apos;administration.</p>
          <a href="/academia/dashboard" className="inline-block mt-6 text-red-500 hover:text-red-400 font-semibold">
            ← Retour au tableau de bord
          </a>
        </div>
      </main>
    );
  }
  if (!lesson) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-surface-sunken text-ink-soft">
        <p>Leçon introuvable.</p>
      </main>
    );
  }

  if (!checked || !unlocked) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-surface-sunken text-ink-soft">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 border-4 border-red-600 border-t-transparent rounded-full animate-spin" />
          <p className="text-lg font-semibold text-ink-soft">Checking access...</p>
        </div>
      </main>
    );
  }

  return (
    <div className="min-h-screen bg-surface-sunken text-ink selection:bg-red-600 selection:text-white">
      <main className="p-6 md:p-10 pt-28 md:pt-28">
        <div className="max-w-5xl mx-auto space-y-8">
          <div className="sticky top-24 z-30"><BackToLevel href={base} langSlug={langSlug} /></div>

          <div className="bg-gradient-to-r from-red-950 via-red-900 to-black text-white rounded-3xl p-5 md:p-8 shadow-2xl border border-red-900/40">
            <h1 className="text-2xl md:text-5xl font-black tracking-tight text-red-50">
              {isOfficeProgram(langSlug) ? "Leçon" : "Lesson"} {lesson.id}{isOfficeProgram(langSlug) ? " :" : ":"} {lesson.title}
            </h1>
            <p className="text-red-200/80 mt-2 text-sm md:text-base">{lesson.subtitle}</p>
            {showFr && frenchFor(langSlug, lesson.title) && (
              <p lang="fr" className="text-red-200/70 mt-3 text-sm italic">
                {frenchFor(langSlug, lesson.title)}
                {frenchFor(langSlug, lesson.subtitle) ? ` — ${frenchFor(langSlug, lesson.subtitle)}` : ""}
              </p>
            )}
          </div>

          {stepEligible && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setStepMode((v) => !v)}
                className="min-h-[44px] px-4 rounded-xl border border-line bg-surface text-sm font-bold text-ink-soft hover:text-ink hover:border-red-600/60 transition"
              >
                {stepMode ? "Voir toute la leçon d'un coup" : "Revenir au pas à pas"}
              </button>
            </div>
          )}

          <LessonRenderer
            lesson={lesson}
            langSlug={langSlug}
            statsKey={curriculum ? `${curriculum.langCode}-${level}-${lessonId}` : undefined}
            stepMode={stepEligible && stepMode}
            quizHref={`${base}/quiz/${lesson.id}`}
          />

          <div className={`text-center pt-4 pb-10 ${stepEligible && stepMode ? "hidden" : ""}`}>
            <Link href={`${base}/quiz/${lesson.id}`}>
              <button className="glow-accent bg-gradient-to-br from-red-600 to-red-900 hover:from-red-500 hover:to-red-800 text-white font-bold text-lg px-10 py-4 rounded-2xl transition shadow-xl shadow-red-950/60 inline-flex items-center gap-2">
                <PenLine size={18} /> Take Quiz
              </button>
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
