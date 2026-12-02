"use client";

import { useEffect, useState } from "react";
import { X, CheckCircle2, XCircle, Circle, Award, Unlock, Lock, BadgeCheck, Printer, FolderOpen } from "lucide-react";
import { auth } from "@/lib/firebase";
import { findProgramByCode, programLevels } from "@/content/curriculum";
import { loadLevel } from "@/lib/academy/contentClient";
import type { LevelCurriculum } from "@/content/curriculum/types";
import { summarizeLevel, type ProgressDoc } from "@/lib/academy/levelSummary";
import { printDossier } from "@/lib/academy/dossierPrint";
import type { PartLine, QuizMark } from "@/lib/academy/quizScoring";

/**
 * A student's file: for each level, every quiz with its score, the running
 * percentage and whether the level's certificate is within reach. Used by
 * the teacher and the admin.
 */
export type DossierAction = "unlock" | "lock" | "setScore" | "setFinalScore" | "resetLevel";

const lineOf = (mark: QuizMark, key: PartLine["key"]) => mark.lines.find((l) => l.key === key);

/** The four mark cells of a quiz row: écoute, questions, écrit and the total out of 100. */
function PartCells({ mark, taken, review }: { mark: QuizMark; taken: boolean; review?: boolean }) {
  if (!taken && mark.percent === null) return <><td className="p-3">—</td><td className="p-3">—</td><td className="p-3">—</td><td className="p-3">—</td><td className="p-3">—</td></>;
  const part = (key: PartLine["key"]) => {
    const l = lineOf(mark, key);
    if (!l) return <span className="text-ink-faint">—</span>;
    return (
      <>
        {l.detail === "fixé" && l.got !== null ? (
          <span className="font-mono">{l.got}/{l.max}</span>
        ) : (
          <>
            <span className="font-mono">{l.detail}</span>
            {l.got !== null && <span className="block text-[11px] text-ink-faint">{l.got}/{l.max}</span>}
          </>
        )}
      </>
    );
  };
  return (
    <>
      <td className="p-3">{part("listen")}</td>
      <td className="p-3">{part("quiz")}</td>
      <td className="p-3">{part("read")}</td>
      <td className="p-3">{part("write")}</td>
      <td className="p-3">
        <b className={`text-base ${mark.percent !== null && mark.percent >= 60 ? "text-emerald-500" : "text-ink"}`}>{mark.percent !== null ? `${mark.percent}` : "—"}</b>
        <span className="text-ink-faint">/100</span>
        {mark.provisional && <span className="block text-[11px] text-amber-500">provisoire : écrit à corriger</span>}
        {mark.byAdmin && <span className="block text-[11px] text-ink-faint">fixée par l&apos;admin</span>}
        {mark.legacy && !mark.byAdmin && <span className="block text-[11px] text-ink-faint">ancien format (questions seules)</span>}
        {review && <span className="block text-[11px] text-amber-500">écoute non enregistrée : à vérifier</span>}
      </td>
    </>
  );
}

interface WrittenReview {
  id: string;
  name: string;
  email: string;
  langCode: string;
  level: number;
  quizTitle: string;
  items: { kind: "dictation" | "reply" | "free" | "reading"; prompt: string; expected?: string; text: string; audioUrl?: string }[];
  status: "pending" | "reviewed";
  submittedAt: string;
  feedback?: { corrected: string; comment: string }[];
  overall?: string;
  mark?: number | null;
  reviewedBy?: string;
}

const WRITTEN_KIND = { dictation: "Dictée", reply: "Réponse personnelle", free: "Texte libre", reading: "Lecture à voix haute" } as const;

/** The student's written work and its corrections, in their own file: what they wrote, the corrected version, the comments, the mark. */
function StudentCorrections({ student }: { student: { name: string; email?: string; langCode: string } }) {
  const [list, setList] = useState<WrittenReview[] | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const token = await auth.currentUser?.getIdToken();
        const response = await fetch("/api/admin/writing-reviews", { headers: { Authorization: `Bearer ${token}` } });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Erreur serveur");
        const mail = (student.email || "").toLowerCase();
        const mine = ((result.reviews || []) as WrittenReview[]).filter(
          (r) => r.langCode === student.langCode && (mail ? String(r.email || "").toLowerCase() === mail : r.name === student.name)
        );
        if (alive) setList(mine);
      } catch (e: any) {
        if (alive) setError(e.message || "Erreur");
      }
    })();
    return () => {
      alive = false;
    };
  }, [student.email, student.name, student.langCode]);

  const when = (iso: string) => new Date(iso).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" });
  const marks = (list ?? []).filter((r) => r.status === "reviewed" && r.mark != null).map((r) => Number(r.mark));
  const average = marks.length ? Math.round((marks.reduce((a, b) => a + b, 0) / marks.length) * 10) / 10 : null;
  const todo = (list ?? []).filter((r) => r.status === "pending").length;

  return (
    <section className="rounded-2xl border border-line bg-surface-alt/40 p-4 md:p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 font-bold text-ink">
          <FolderOpen size={18} className="text-red-500" /> Corrections écrites
        </h3>
        {list && list.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs font-bold">
            {todo > 0 && <span className="rounded-full bg-amber-500 px-3 py-1 text-black">{todo} à corriger</span>}
            {average !== null && <span className="rounded-full border border-line bg-surface px-3 py-1 text-ink-soft">Moyenne {average}/10</span>}
            <span className="rounded-full border border-line bg-surface px-3 py-1 text-ink-soft">
              {list.length} correction{list.length > 1 ? "s" : ""}
            </span>
          </div>
        )}
      </div>
      {error && <p className="text-sm text-red-500">Corrections indisponibles : {error}</p>}
      {!error && list === null && <p className="text-sm text-ink-soft">Chargement…</p>}
      {list && list.length === 0 && <p className="text-sm text-ink-soft">Aucun travail écrit envoyé pour cette formation.</p>}
      {list?.map((r) => (
        <details key={r.id} className="rounded-xl border border-line bg-surface">
          <summary className="flex cursor-pointer flex-wrap items-center justify-between gap-2 p-3">
            <span className="text-sm text-ink">
              <b>{r.quizTitle}</b> <span className="text-ink-faint">· niveau {r.level} · envoyé le {when(r.submittedAt)}</span>
            </span>
            <span className={`rounded-full px-3 py-1 text-xs font-bold ${r.status === "reviewed" ? "bg-emerald-600 text-white" : "bg-amber-500 text-black"}`}>
              {r.status === "reviewed" ? `Corrigée${r.mark != null ? ` · ${r.mark}/10` : ""}` : "À corriger"}
            </span>
          </summary>
          <div className="space-y-3 border-t border-line p-3">
            {r.items.map((it, i) => {
              const fb = r.feedback?.[i];
              return (
                <div key={i} className="space-y-1.5 rounded-lg bg-surface-alt/50 p-3 text-sm">
                  <p className="text-xs font-bold uppercase tracking-wide text-ink-soft">
                    {WRITTEN_KIND[it.kind]} <span className="font-normal normal-case text-ink-faint">· {it.prompt}</span>
                  </p>
                  {it.kind === "dictation" && it.expected && (
                    <p className="text-xs text-ink-faint">
                      Phrase dictée : <span translate="no" className="notranslate text-ink-soft">{it.expected}</span>
                    </p>
                  )}
                  {it.kind === "reading" && it.audioUrl ? (
                    <audio controls preload="none" className="w-full">
                      <source src={it.audioUrl.replace(/\.[a-z0-9]+$/i, ".mp3")} type="audio/mpeg" />
                      <source src={it.audioUrl} />
                    </audio>
                  ) : (
                    <p translate="no" className="notranslate whitespace-pre-wrap text-ink">{it.text}</p>
                  )}
                  {fb?.corrected && (
                    <p className="text-emerald-600">
                      <span className="text-xs font-bold">Corrigé : </span>
                      <span translate="no" className="notranslate whitespace-pre-wrap">{fb.corrected}</span>
                    </p>
                  )}
                  {fb?.comment && <p className="text-xs text-ink-soft">Commentaire : {fb.comment}</p>}
                </div>
              );
            })}
            {r.overall && (
              <p className="rounded-lg border border-line bg-surface p-3 text-sm text-ink">
                <b>Commentaire général :</b> {r.overall}
              </p>
            )}
            {r.status === "reviewed" && <p className="text-xs text-ink-faint">Corrigée par {r.reviewedBy || "—"}.</p>}
          </div>
        </details>
      ))}
    </section>
  );
}

export default function StudentDossier({
  student,
  levels,
  onClose,
  onAct,
  onRemovePhoto,
  canEditScores = false,
}: {
  student: { name: string; email?: string; studentId?: string; langCode: string; photoUrl?: string; phone?: string; whatsapp?: string; city?: string };
  /** Administration: delete the student's profile photo (when it is not appropriate). */
  onRemovePhoto?: () => Promise<void>;
  /** level number → saved progress */
  levels: Record<string, ProgressDoc | undefined>;
  onClose: () => void;
  /** Administration / teacher: step in on a lesson (open it, take it back, change a score, restart the level). */
  onAct?: (action: DossierAction, level: number, lessonId: number, score?: number, parts?: Record<string, number>) => Promise<void>;
  /** Only the administration may change scores or restart a level. */
  canEditScores?: boolean;
}) {
  const lang = findProgramByCode(student.langCode);
  // The lessons of each level, fetched from the server (administration and teachers may read them all).
  const [curricula, setCurricula] = useState<Record<number, LevelCurriculum>>({});
  useEffect(() => {
    if (!lang) return;
    let alive = true;
    for (const level of programLevels(lang.slug)) {
      loadLevel(lang.slug, level)
        .then((payload) => alive && setCurricula((prev) => ({ ...prev, [level]: payload.curriculum })))
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
  }, [lang?.slug]);
  const [busy, setBusy] = useState<string | null>(null);
  /** The detailed mark editor (one field per part of the quiz). */
  const [editing, setEditing] = useState<{ level: number; lessonId: number; label: string; mark: QuizMark } | null>(null);
  const [fields, setFields] = useState<Record<string, string>>({});
  const [total, setTotal] = useState("");

  const openEdit = (level: number, lessonId: number, label: string, mark: QuizMark) => {
    const next: Record<string, string> = {};
    // A part still waiting for the administration (reading, writing) starts empty: leaving it empty keeps it pending instead of giving 0.
    for (const l of mark.lines) next[l.key] = l.got === null ? "" : String(l.got);
    setFields(next);
    setTotal(mark.percent !== null ? String(mark.percent) : "0");
    setEditing({ level, lessonId, label, mark });
  };
  const saveEdit = async () => {
    if (!editing || !onAct) return;
    const { level, lessonId, mark } = editing;
    const action: DossierAction = lessonId === 0 ? "setFinalScore" : "setScore";
    let parts: Record<string, number> | undefined;
    let score: number | undefined;
    if (mark.lines.length > 0) {
      parts = {};
      for (const l of mark.lines) {
        if (l.got === null && !String(fields[l.key] ?? "").trim()) continue;
        const v = Number(String(fields[l.key] ?? "0").replace(",", "."));
        if (!Number.isFinite(v) || v < 0 || v > l.max) {
          alert(`« ${l.label} » : entrez une valeur entre 0 et ${l.max}.`);
          return;
        }
        parts[l.key] = v;
      }
    } else {
      score = Number(total.replace(",", "."));
      if (!Number.isFinite(score) || score < 0 || score > 100) {
        alert("Entrez une note entre 0 et 100.");
        return;
      }
    }
    setBusy(`${level}-${lessonId}`);
    try {
      await onAct(action, level, lessonId, score, parts);
      setEditing(null);
    } catch (error: any) {
      alert(`Erreur : ${error.message || error}`);
    } finally {
      setBusy(null);
    }
  };
  const editedTotal = editing && editing.mark.lines.length > 0 ? Math.round(editing.mark.lines.reduce((sum, l) => sum + (Number(String(fields[l.key] ?? "0").replace(",", ".")) || 0), 0)) : null;

  const act = async (action: DossierAction, level: number, lessonId: number, _total: number, current?: number | null) => {
    if (!onAct) return;
    let score: number | undefined;
    if (action === "setScore" || action === "setFinalScore") {
      const what = action === "setScore" ? `du quiz de la leçon ${lessonId}` : "du quiz final";
      const answer = window.prompt(
        `Nouvelle note ${what} (sur 100 : écoute 25 + questions 30 + lecture 20 + écrit 25).
L'étudiant garde sa note de premier essai tant que vous ne la changez pas.`,
        current != null ? String(current) : ""
      );
      if (answer === null || answer.trim() === "") return;
      score = Number(answer);
      if (!Number.isFinite(score)) return;
    } else if (action === "unlock" && !window.confirm(`Ouvrir la leçon ${lessonId} (et son quiz) pour cet étudiant tout de suite ?`)) {
      return;
    } else if (
      action === "resetLevel" &&
      !window.confirm(`Faire recommencer le niveau ${level} à zéro à cet étudiant ?
Ses résultats actuels sont archivés, mais ses notes et ses leçons validées repartent de zéro.`)
    ) {
      return;
    }
    setBusy(`${level}-${lessonId}`);
    try {
      await onAct(action, level, lessonId, score);
    } catch (error: any) {
      alert(`Erreur : ${error.message || error}`);
    } finally {
      setBusy(null);
    }
  };

  /** Prints the file (A4) for the given levels. */
  const print = (wanted: number[]) => {
    if (!lang) return;
    const sections = wanted.flatMap((level) => {
      const curriculum = curricula[level];
      const progress = levels[String(level)] ?? levels[level as unknown as string];
      return curriculum && progress ? [{ level, curriculum, progress, summary: summarizeLevel(curriculum, progress) }] : [];
    });
    printDossier({ student, langLabel: lang.label, sections });
  };

  return (
    <div className="fixed inset-0 z-[80] bg-black/60 flex items-start justify-center overflow-y-auto p-4" onClick={onClose}>
      <div className="w-full max-w-[min(96vw,1400px)] my-6 bg-surface border border-line rounded-3xl shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-4 p-6 border-b border-line">
          <div className="flex items-start gap-4">
            {student.photoUrl ? (
              <div className="shrink-0 text-center">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={student.photoUrl} alt={`Photo de ${student.name}`} className="h-20 w-20 rounded-full object-cover border border-line" />
                {onRemovePhoto && (
                  <button
                    type="button"
                    onClick={async () => {
                      if (!confirm("Supprimer la photo de profil de cet étudiant ? Il pourra en mettre une autre.")) return;
                      try {
                        await onRemovePhoto();
                      } catch (error: any) {
                        alert(`Erreur : ${error.message || error}`);
                      }
                    }}
                    className="mt-1 text-xs font-bold text-red-600 dark:text-red-300 underline min-h-[44px]"
                  >
                    Supprimer la photo
                  </button>
                )}
              </div>
            ) : null}
            <div>
              <p className="text-xs font-bold uppercase tracking-wide text-red-500">Dossier de l'étudiant</p>
              <h2 className="text-2xl font-black text-ink mt-1">{student.name}</h2>
              <p className="text-sm text-ink-soft mt-0.5">
                {student.email} · {lang?.label ?? student.langCode}
                {student.studentId ? ` · ${student.studentId}` : ""}
              </p>
              {(student.phone || student.whatsapp || student.city) && (
                <p className="text-sm text-ink-soft mt-0.5">
                  {[student.phone && `Tél. ${student.phone}`, student.whatsapp && `WhatsApp ${student.whatsapp}`, student.city].filter(Boolean).join(" · ")}
                </p>
              )}
            </div>
          </div>
          <div className="flex items-center gap-2">
            {lang && (
              <button onClick={() => print([1, 2, 3])} className="inline-flex items-center gap-1.5 text-xs font-bold px-3 py-2 rounded-lg border border-line text-ink hover:border-red-600/60 hover:text-red-500 min-h-[44px]">
                <Printer size={14} /> Imprimer la fiche
              </button>
            )}
            <button onClick={onClose} aria-label="Fermer" className="p-2 rounded-lg text-ink-soft hover:text-ink hover:bg-surface-alt">
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="p-6 space-y-8">
          {!lang ? (
            <p className="text-ink-soft text-sm">Ce programme n'a pas de quiz à suivre.</p>
          ) : (
            [1, 2, 3].map((level) => {
              const curriculum = curricula[level];
              if (!curriculum) return null;
              const progress = levels[String(level)] ?? levels[level as unknown as string];
              if (!progress) {
                return (
                  <section key={level}>
                    <h3 className="font-bold text-ink">Niveau {level}</h3>
                    <p className="text-sm text-ink-faint mt-1">Pas encore commencé.</p>
                  </section>
                );
              }
              const s = summarizeLevel(curriculum, progress);
              return (
                <section key={level} className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <h3 className="font-bold text-ink text-lg">
                      Niveau {level} <span className="text-ink-faint font-normal text-sm">· {curriculum.levelTitle}</span>
                    </h3>
                    <div className="flex flex-wrap items-center gap-3">
                      <button onClick={() => print([level])} className="inline-flex items-center gap-1 text-xs font-bold px-3 py-1.5 rounded-lg border border-line text-ink-soft hover:text-ink min-h-[44px]">
                        <Printer size={12} /> Imprimer ce niveau
                      </button>
                      {onAct && canEditScores && (
                        <button disabled={busy !== null} onClick={() => act("resetLevel", level, 0, 0)} className="text-xs font-bold px-3 py-1.5 rounded-lg border border-line text-ink-soft hover:border-red-600/60 hover:text-red-500 disabled:opacity-50 min-h-[44px]">
                          Faire recommencer ce niveau
                        </button>
                      )}
                      <span className="text-sm text-ink-soft">
                        Moyenne actuelle :{" "}
                        <b className={`text-lg ${s.average !== null && s.average >= 70 ? "text-emerald-500" : "text-ink"}`}>
                          {s.average !== null ? `${s.average} %` : "—"}
                        </b>
                      </span>
                      <span
                        className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1 rounded-full border ${
                          s.eligible ? "bg-emerald-500/10 text-emerald-500 border-emerald-500/40" : "bg-surface-alt text-ink-soft border-line"
                        }`}
                      >
                        <Award size={13} /> {s.eligible ? "Certificat obtenu / disponible" : "Certificat : pas encore"}
                      </span>
                    </div>
                  </div>

                  <div className="border border-line rounded-2xl overflow-x-auto">
                    <table className="w-full min-w-[900px] text-sm">
                      <thead>
                        <tr className="text-left text-xs text-ink-soft uppercase tracking-wide bg-surface-alt">
                          <th className="p-3">Leçon / quiz</th>
                          <th className="p-3">Étudiée</th>
                          <th className="p-3">Écoute <span className="font-normal normal-case">/25</span></th>
                          <th className="p-3">Questions <span className="font-normal normal-case">/30</span></th>
                          <th className="p-3">Lecture <span className="font-normal normal-case">/20</span></th>
                          <th className="p-3">Écrit <span className="font-normal normal-case">/25</span></th>
                          <th className="p-3">Note /100</th>
                          <th className="p-3">Résultat</th>
                          {onAct && <th className="p-3">Actions</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {s.rows.map((r) => (
                          <tr key={r.lessonId} className="border-t border-line/60">
                            <td className="p-3">
                              <span className="font-semibold text-ink">{r.lessonId}.</span> {r.title}
                            </td>
                            <td className="p-3">{r.studied ? <CheckCircle2 size={15} className="text-emerald-500" /> : <Circle size={15} className="text-ink-faint" />}</td>
                            <PartCells mark={r.mark} taken={r.score !== null} review={r.mark.legacy && !r.passed && r.score !== null && !(progress.adminScored ?? []).includes(r.lessonId)} />
                            <td className="p-3">
                              {r.score === null ? (
                                <span className="text-xs text-ink-faint">Pas passé</span>
                              ) : r.passed ? (
                                <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-500"><CheckCircle2 size={13} /> Réussi{r.mark.byAdmin ? " (note fixée par l'admin)" : ""}</span>
                              ) : (
                                <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-500"><XCircle size={13} /> Pas encore réussi</span>
                              )}
                              {(progress.quizAttempts?.[r.lessonId] ?? 0) > 0 && (
                                <span className="block text-[11px] text-ink-faint">{progress.quizAttempts![r.lessonId]} essai{progress.quizAttempts![r.lessonId] > 1 ? "s" : ""}</span>
                              )}
                              {(progress.practiceBest?.[r.lessonId] ?? null) !== null && (
                                <span className="block text-[11px] text-ink-faint">Entraînement : meilleur {progress.practiceBest![r.lessonId]}/{r.total}</span>
                              )}
                              {(progress.unlockedLessons ?? []).includes(r.lessonId) && <span className="block text-[11px] text-amber-500">Ouverte manuellement</span>}
                            </td>
                            {onAct && (
                              <td className="p-3">
                                <div className="flex flex-wrap gap-1.5">
                                  {r.lessonId > 1 && !r.passed && (
                                    (progress.unlockedLessons ?? []).includes(r.lessonId) ? (
                                      <button disabled={busy !== null} onClick={() => act("lock", level, r.lessonId, r.total)} className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-lg border border-line text-ink-soft hover:text-ink disabled:opacity-50">
                                        <Lock size={11} /> Retirer
                                      </button>
                                    ) : (
                                      <button disabled={busy !== null} onClick={() => act("unlock", level, r.lessonId, r.total)} className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-lg border border-line text-ink hover:border-red-600/60 hover:text-red-500 disabled:opacity-50">
                                        <Unlock size={11} /> Ouvrir
                                      </button>
                                    )
                                  )}
                                  {canEditScores && (
                                    <button disabled={busy !== null} onClick={() => openEdit(level, r.lessonId, `leçon ${r.lessonId} : ${r.title}`, r.mark)} className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-lg border border-line text-ink hover:border-emerald-600/60 hover:text-emerald-500 disabled:opacity-50">
                                      <BadgeCheck size={11} /> Modifier la note
                                    </button>
                                  )}
                                  {busy === `${level}-${r.lessonId}` && <span className="text-[11px] text-ink-faint">…</span>}
                                </div>
                              </td>
                            )}
                          </tr>
                        ))}
                        <tr className="border-t-2 border-line bg-surface-alt/60">
                          <td className="p-3 font-bold text-ink">Quiz final du niveau</td>
                          <td className="p-3" />
                          <PartCells mark={s.final.mark} taken={s.final.score !== null} />
                          <td className="p-3">
                            {s.final.score === null ? (
                              <span className="text-xs text-ink-faint">Pas passé</span>
                            ) : s.final.passed ? (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-500"><CheckCircle2 size={13} /> Réussi</span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-xs font-semibold text-red-500"><XCircle size={13} /> Pas encore réussi</span>
                            )}
                          </td>
                          {onAct && (
                            <td className="p-3">
                              {canEditScores && (
                                <button disabled={busy !== null} onClick={() => openEdit(level, 0, "quiz final du niveau", s.final.mark)} className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-1 rounded-lg border border-line text-ink hover:border-emerald-600/60 hover:text-emerald-500 disabled:opacity-50">
                                  <BadgeCheck size={11} /> Modifier la note
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      </tbody>
                    </table>
                  </div>

                  <p className="text-xs text-ink-soft">
                    {s.quizzesTaken}/{s.rows.length} quiz de leçon passés.{" "}
                    {s.eligible
                      ? `Le quiz final est réussi : le certificat est disponible${progress.certificateId ? ` (n° ${progress.certificateId})` : ""}.`
                      : "Pour obtenir le certificat, l'étudiant doit réussir tous les quiz de leçon puis le quiz final. La moyenne indiquée est celle qui figurera sur le certificat."}
                  </p>
                </section>
              );
            })
          )}
          <StudentCorrections student={student} />
        </div>
      </div>
      {editing && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-black/60 p-4" onClick={() => setEditing(null)}>
          <div className="w-full max-w-md rounded-2xl border border-line bg-surface p-6 shadow-2xl" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Modifier la note en détail">
            <h3 className="text-lg font-black text-ink">Modifier la note en détail</h3>
            <p className="mt-1 text-xs text-ink-soft">{editing.label}. Chaque partie se note sur son maximum ; la somme donne la note sur 100. L&apos;étudiant en est informé.</p>
            <div className="mt-4 space-y-3">
              {editing.mark.lines.length > 0 ? (
                editing.mark.lines.map((l) => (
                  <label key={l.key} className="flex items-center justify-between gap-3 text-sm">
                    <span className="font-semibold text-ink">{l.label}</span>
                    <span className="flex items-center gap-2">
                      <input
                        type="number"
                        inputMode="decimal"
                        min={0}
                        max={l.max}
                        step={0.5}
                        value={fields[l.key] ?? ""}
                        onChange={(e) => setFields((f) => ({ ...f, [l.key]: e.target.value }))}
                        className="w-24 rounded-lg border border-line bg-surface-alt px-3 py-2 text-right text-ink"
                      />
                      <span className="w-12 text-ink-faint">/ {l.max}</span>
                    </span>
                  </label>
                ))
              ) : (
                <label className="flex items-center justify-between gap-3 text-sm">
                  <span className="font-semibold text-ink">Note totale</span>
                  <span className="flex items-center gap-2">
                    <input type="number" inputMode="decimal" min={0} max={100} step={1} value={total} onChange={(e) => setTotal(e.target.value)} className="w-24 rounded-lg border border-line bg-surface-alt px-3 py-2 text-right text-ink" />
                    <span className="w-12 text-ink-faint">/ 100</span>
                  </span>
                </label>
              )}
            </div>
            <p className="mt-4 text-right text-sm text-ink-soft">
              Note finale : <b className="text-lg text-ink">{editedTotal ?? (Number(total) || 0)}</b> / 100
            </p>
            <div className="mt-5 flex justify-end gap-2">
              <button onClick={() => setEditing(null)} className="rounded-xl border border-line px-4 py-2 text-sm font-bold text-ink-soft">Annuler</button>
              <button onClick={saveEdit} disabled={busy !== null} className="rounded-xl bg-red-600 px-5 py-2 text-sm font-bold text-white disabled:opacity-50">Enregistrer</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
