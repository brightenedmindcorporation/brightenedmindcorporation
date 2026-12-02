"use client";

import { useLevel, getDialogue, gradeQuiz } from "@/lib/academy/contentClient";
import { useAccessGuard } from "@/lib/academy/useAccessGuard";
import { useActiveTime } from "@/lib/academy/useActiveTime";
import { canAccessLevel } from "@/lib/academy/levelAccess";
import Link from "next/link";
import BackToLesson from "@/components/academy/BackToLesson";
import { useParams, useRouter } from "next/navigation";
import { findProgramBySlug } from "@/content/curriculum";
import QuizEngine from "@/components/academy/QuizEngine";
import { getLevelProgress, isLessonUnlocked, recordQuizResult } from "@/lib/academy/progress";
import { pullProgress, submitWritingForReview, syncProgress } from "@/lib/academy/progressSync";
import { logActivity } from "@/lib/academy/activity";
import { quizReading, quizWriting, saveQuizParts } from "@/lib/academy/quizExtras";
import { useEffect, useState } from "react";

export default function QuizPage() {
  const router = useRouter();
  const params = useParams<{ lang: string; level: string; n: string }>();
  const langSlug = params.lang;
  const level = Number(params.level);
  const lessonId = Number(params.n);

  const { curriculum, loading: courseLoading, error: courseError } = useLevel(langSlug, level);
  const programCode = findProgramBySlug(langSlug)?.code;
  const quiz = curriculum?.quizzes.find((q) => q.lessonId === lessonId) ?? null;
  useAccessGuard(programCode, router);
  const base = `/academia/${langSlug}/level/${level}`;

  const [checked, setChecked] = useState(false);
  const [unlocked, setUnlocked] = useState(false);
  const [alreadyScore, setAlreadyScore] = useState<number | null>(null);

  // Active time on this page, shown to the administration.
  useActiveTime(unlocked && curriculum ? `${programCode}-${level}-quiz-${lessonId}` : null);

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
      // The first attempt is the recorded result; any later attempt is practice.
      setAlreadyScore(progress.quizScores[lessonId] ?? null);
      setUnlocked(true);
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
  if (quiz?.locked) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-surface-sunken text-ink-soft text-center px-6">
        <div>
          <p className="text-2xl font-bold text-ink mb-2">Pas encore ouvert</p>
          <p className="text-ink-soft max-w-md">Ce quiz s&apos;ouvre selon votre rythme d&apos;étude, après la réussite du quiz précédent. Si votre espace l&apos;affiche pourtant comme ouvert, reconnectez-vous ou contactez l&apos;administration.</p>
          <a href="/academia/dashboard" className="inline-block mt-6 text-red-500 hover:text-red-400 font-semibold">
            ← Retour au tableau de bord
          </a>
        </div>
      </main>
    );
  }
  if (!quiz || !curriculum) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-surface-sunken text-ink-soft">
        <p>Quiz introuvable.</p>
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
      <main className="p-4 md:p-10 pt-28 md:pt-28">
        <div className="max-w-4xl mx-auto space-y-6 md:space-y-8">
          <div className="sticky top-24 z-30"><BackToLesson href={`${base}/lesson/${lessonId}`} langSlug={langSlug} /></div>

          <div className="bg-gradient-to-r from-red-950 via-red-900 to-black text-white rounded-3xl p-5 md:p-8 shadow-2xl border border-red-900/40">
            <span className="text-xs font-bold uppercase tracking-widest text-red-200 bg-red-950/80 px-3 py-1 rounded-full border border-red-800/40">
              Assessment · Évaluation
            </span>
            <h1 className="text-2xl md:text-5xl font-black tracking-tight text-red-50 mt-3">{quiz.title}</h1>
            <p className="text-red-200/80 mt-2 text-sm md:text-base">{quiz.subtitle}</p>
          </div>

          <QuizEngine
            quiz={quiz}
            alreadyScore={alreadyScore}
            langSlug={langSlug}
            persistKey={`bm_quizdraft_${langSlug}_L${level}_${lessonId}`}
            dialogue={getDialogue(langSlug, level, lessonId) ?? undefined}
            writing={quizWriting(langSlug, curriculum, lessonId)}
            reading={quizReading(langSlug, curriculum, lessonId)}
            grade={(answers, dialogueAnswers) => gradeQuiz({ lang: langSlug, level, key: lessonId, answers, dialogueAnswers })}
            onSubmit={(score, parts) => {
              // Only the first attempt is the result (and what the certificate shows); later ones are practice.
              const first = getLevelProgress(langSlug, level).quizScores[lessonId] === undefined;
              if (first) {
                const passed = parts?.passed ?? score >= quiz.passingScore;
                if (parts) saveQuizParts(langSlug, level, lessonId, parts);
                // The written texts go to the teachers for correction; the other questions are graded here.
                if (parts?.writingItems?.length && curriculum.langCode) submitWritingForReview({ langCode: curriculum.langCode, level, key: lessonId, items: parts.writingItems });
                logActivity("quiz", `Quiz ${lessonId} : ${score}/${quiz.questions.length} — ${passed ? "réussi" : "échoué"} (${curriculum.langLabel}, niveau ${level})`, { langCode: curriculum.langCode, level, lessonId, score, total: quiz.questions.length, passed });
              }
              const updated = recordQuizResult(langSlug, level, lessonId, score, parts ? 0 : quiz.passingScore, parts?.passed ?? true, parts?.record);
              if (curriculum.langCode) syncProgress(curriculum.langCode, level, updated);
            }}
          />
        </div>
      </main>
    </div>
  );
}
