"use client";

import { useLevel, getDialogue, gradeQuiz } from "@/lib/academy/contentClient";
import { useAccessGuard } from "@/lib/academy/useAccessGuard";
import { useActiveTime } from "@/lib/academy/useActiveTime";
import { canAccessLevel } from "@/lib/academy/levelAccess";
import Link from "next/link";
import BackToLevel from "@/components/academy/BackToLevel";
import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { GraduationCap } from "lucide-react";
import { findProgramBySlug } from "@/content/curriculum";
import QuizEngine from "@/components/academy/QuizEngine";
import { getLevelProgress, lessonsBehind, recordFinalQuizResult } from "@/lib/academy/progress";
import { pullProgress, submitWritingForReview, syncProgress } from "@/lib/academy/progressSync";
import { logActivity } from "@/lib/academy/activity";
import { quizReading, quizWriting, saveQuizParts } from "@/lib/academy/quizExtras";

export default function FinalQuizPage() {
  const router = useRouter();
  const params = useParams<{ lang: string; level: string }>();
  const langSlug = params.lang;
  const level = Number(params.level);

  const { curriculum, loading: courseLoading, error: courseError } = useLevel(langSlug, level);
  const programCode = findProgramBySlug(langSlug)?.code;
  useAccessGuard(programCode, router);
  const base = `/academia/${langSlug}/level/${level}`;

  const [checked, setChecked] = useState(false);
  const [allowed, setAllowed] = useState(false);
  const [alreadyScore, setAlreadyScore] = useState<number | null>(null);

  // Active time on this page, shown to the administration.
  useActiveTime(allowed && curriculum ? `${programCode}-${level}-final` : null);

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
      const totalLessons = curriculum?.lessons.length ?? 0;
      // Same count as the level page (lessons the administration opened ahead count as passed), otherwise the page shows 100 % but sends the student back.
      const allLessonsDone = totalLessons > 0 && lessonsBehind(progress).filter((id) => id <= totalLessons).length >= totalLessons;
      if (!allLessonsDone) {
        router.push(base);
        return;
      }

      setAlreadyScore(progress.finalQuizScore);
      setAllowed(true);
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
  }, [router, langSlug, level, base, programCode]);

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
  if (curriculum?.finalQuiz.locked) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-surface-sunken text-ink-soft text-center px-6">
        <div>
          <p className="text-2xl font-bold text-ink mb-2">Pas encore ouvert</p>
          <p className="text-ink-soft max-w-md">Le quiz final s&apos;ouvre selon votre rythme d&apos;étude, après la réussite du quiz précédent. Si votre espace l&apos;affiche pourtant comme ouvert, reconnectez-vous ou contactez l&apos;administration.</p>
          <a href="/academia/dashboard" className="inline-block mt-6 text-red-500 hover:text-red-400 font-semibold">
            ← Retour au tableau de bord
          </a>
        </div>
      </main>
    );
  }
  if (!curriculum) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-surface-sunken text-ink-soft">
        <p>Quiz final introuvable.</p>
      </main>
    );
  }

  if (!checked || !allowed) {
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
        <div className="max-w-4xl mx-auto space-y-8">
          <div className="sticky top-24 z-30"><BackToLevel href={base} langSlug={langSlug} /></div>

          <div className="bg-gradient-to-r from-red-950 via-red-900 to-black text-white rounded-3xl p-8 shadow-2xl border border-red-900/40">
            <span className="text-xs font-bold uppercase tracking-widest text-red-300 bg-red-950/80 px-3 py-1 rounded-full border border-red-800/40">
              Final Assessment
            </span>
            <h1 className="text-3xl md:text-5xl font-black tracking-tight text-red-50 mt-3 flex items-center gap-3">
              <GraduationCap size={38} /> {curriculum.finalQuiz.title}
            </h1>
            <p className="text-red-200/80 mt-2 text-sm md:text-base">{curriculum.finalQuiz.subtitle}</p>
          </div>

          <QuizEngine
            quiz={curriculum.finalQuiz}
            badge="Final Quiz"
            alreadyScore={alreadyScore}
            langSlug={langSlug}
            persistKey={`bm_quizdraft_${langSlug}_L${level}_final`}
            dialogue={getDialogue(langSlug, level, "final") ?? undefined}
            writing={quizWriting(langSlug, curriculum, "final")}
            reading={quizReading(langSlug, curriculum, "final")}
            grade={(answers, dialogueAnswers) => gradeQuiz({ lang: langSlug, level, key: "final", answers, dialogueAnswers })}
            onSubmit={(score, parts) => {
              // Only the first attempt is the result; later ones are practice.
              const first = getLevelProgress(langSlug, level).finalQuizScore === null;
              if (first) {
                const passed = parts?.passed ?? score >= curriculum.finalQuiz.passingScore;
                if (parts) saveQuizParts(langSlug, level, "final", parts);
                if (parts?.writingItems?.length && curriculum.langCode) submitWritingForReview({ langCode: curriculum.langCode, level, key: "final", items: parts.writingItems });
                logActivity("final_quiz", `Quiz final du niveau ${level} : ${score}/${curriculum.finalQuiz.questions.length} — ${passed ? "réussi" : "échoué"} (${curriculum.langLabel})`, { langCode: curriculum.langCode, level, score, total: curriculum.finalQuiz.questions.length, passed });
              }
              const updated = recordFinalQuizResult(langSlug, level, score, parts ? 0 : curriculum.finalQuiz.passingScore, parts?.passed ?? true, parts?.record);
              if (curriculum.langCode) syncProgress(curriculum.langCode, level, updated);
            }}
          />
        </div>
      </main>
    </div>
  );
}
