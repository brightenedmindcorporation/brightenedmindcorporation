"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { onAuthStateChanged, type User } from "firebase/auth";
import { auth } from "@/lib/firebase";
import { availableLanguages, findProgramByCode } from "@/content/curriculum";
import { getOtherProgramLabel } from "@/content/programs";
import {
  DEFAULT_FEES,
  MONTH_CHOICES,
  PLAN_HINT,
  PLAN_LABEL,
  billingText,
  feeFor,
  newPaidUntil,
  planOf,
  prettyIso,
  todayIso,
  type Billing,
  type Fees,
} from "@/lib/academy/billing";

interface Enrollment {
  langCode: string;
  status?: string;
  studyDays?: number;
  level?: string;
  billing?: Billing;
}

const labelOf = (code: string) => findProgramByCode(code)?.label ?? getOtherProgramLabel(code) ?? availableLanguages.find((l) => l.code === code)?.label ?? code;

const STATE_STYLE: Record<string, string> = {
  ok: "border-emerald-600/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
  soon: "border-amber-600/40 bg-amber-500/10 text-amber-600 dark:text-amber-400",
  late: "border-red-600/40 bg-red-500/10 text-red-600 dark:text-red-400",
  blocked: "border-red-600/40 bg-red-500/10 text-red-600 dark:text-red-400",
};

export default function PaymentPage() {
  const [user, setUser] = useState<User | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(true);

  const [enrollments, setEnrollments] = useState<Enrollment[]>([]);
  const [fees, setFees] = useState<Fees>(DEFAULT_FEES);
  const [langCode, setLangCode] = useState(availableLanguages[0].code);
  const [months, setMonths] = useState(1);
  const [studyDaysChoice, setStudyDaysChoice] = useState<3 | 5>(3);
  const [selectedMethod, setSelectedMethod] = useState<"mobile" | "card">("mobile");
  const [operator, setOperator] = useState<"mpesa" | "orange" | "airtel" | "afrimoney">("mpesa");
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<"idle" | "pending" | "success" | "error">("idle");
  const [matricule, setMatricule] = useState<string | null>(null);
  const [paidUntilResult, setPaidUntilResult] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setCheckingAuth(false);
    });
    return unsubscribe;
  }, []);

  // The student's own enrolments (rhythm, due date) and the current fees; ?lang=XX opens the right program.
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    (async () => {
      try {
        const idToken = await user.getIdToken();
        const response = await fetch("/api/academy/my-enrollments", { headers: { Authorization: `Bearer ${idToken}` }, cache: "no-store" });
        if (!response.ok) return;
        const result = await response.json();
        if (cancelled) return;
        const list: Enrollment[] = (result.enrollments || []).filter((e: Enrollment) => e.status !== "Rejected");
        setEnrollments(list);
        if (result.fees) setFees({ ...DEFAULT_FEES, ...result.fees });
        const wanted = new URLSearchParams(window.location.search).get("lang");
        const pick = list.find((e) => e.langCode === wanted) ?? list.find((e) => e.billing?.state && ["late", "blocked", "soon"].includes(e.billing.state)) ?? list[0];
        if (pick) setLangCode(pick.langCode);
      } catch (error) {
        console.error("Impossible de charger les inscriptions:", error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user]);

  const choices = useMemo(
    () => (enrollments.length > 0 ? enrollments.map((e) => ({ code: e.langCode, label: labelOf(e.langCode) })) : availableLanguages.map((l) => ({ code: l.code, label: l.label }))),
    [enrollments]
  );
  const current = enrollments.find((e) => e.langCode === langCode);
  const studyDays = current ? (current.studyDays === 5 ? 5 : 3) : studyDaysChoice;
  const plan = planOf(studyDays);
  const fee = feeFor(studyDays, fees);
  const total = fee * months;
  const dueBefore = current?.billing?.paidUntil;
  const isRenewal = Boolean(dueBefore);
  const dueAfter = newPaidUntil(dueBefore, months, todayIso(), fees.graceDays);
  const accessSuspended = current?.status === "Suspended";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    setLoading(true);
    setErrorMessage(null);

    try {
      const levelNumber = Number(String(current?.level ?? "").replace(/\D/g, "")) || 1;

      const idToken = await user.getIdToken();
      const response = await fetch("/api/payment/initiate", {
        method: "POST",
        // The server identifies the student from this token, never from what is written in the request.
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}` },
        // The amount is not sent: the server computes it from the student's plan and the number of months.
        body: JSON.stringify({
          currency: "USD",
          phone,
          studentName: user.displayName || user.email,
          studentEmail: user.email,
          courseName: `${labelOf(langCode)} — ${isRenewal ? "mensualité" : "inscription"} (${months} mois)`,
          uid: user.uid,
          langCode,
          level: levelNumber,
          months,
          studyDays,
          method: selectedMethod,
          operator,
        }),
      });

      const result = await response.json();

      if (!response.ok) {
        throw new Error(result.error || "Le paiement a échoué.");
      }

      if (result.status === "pending") {
        // Real FlexPay Mobile Money flow: the customer approves a USSD
        // prompt on their phone, confirmation arrives asynchronously on
        // /api/payment/webhook — poll until that lands.
        setStatus("pending");
        pollPaymentStatus(result.reference);
        return;
      }

      setMatricule(result.matricule ?? null);
      setPaidUntilResult(dueAfter);
      setStatus("success");
    } catch (error: any) {
      console.error("Erreur paiement:", error);
      setErrorMessage(error.message || "Une erreur est survenue lors du paiement. Veuillez réessayer.");
      setStatus("error");
    } finally {
      setLoading(false);
    }
  };

  const pollPaymentStatus = (reference: string) => {
    const startedAt = Date.now();
    const timeoutMs = 3 * 60 * 1000; // Mobile Money USSD prompts expire after a few minutes anyway.

    const check = async () => {
      try {
        const response = await fetch(`/api/payment/status?reference=${encodeURIComponent(reference)}`);
        const result = await response.json();

        if (result.status === "paid") {
          setMatricule(result.matricule ?? null);
          setPaidUntilResult(result.paidUntil ?? dueAfter);
          setStatus("success");
          return;
        }
        if (result.status === "failed") {
          setErrorMessage("Le paiement a été refusé ou annulé sur votre téléphone. Réessayez.");
          setStatus("error");
          return;
        }
      } catch (error) {
        console.error("Erreur de vérification du paiement:", error);
      }

      if (Date.now() - startedAt > timeoutMs) {
        setErrorMessage("Nous n'avons pas reçu de confirmation à temps. Si l'argent a été débité, contactez l'administration ; sinon réessayez.");
        setStatus("error");
        return;
      }
      setTimeout(check, 5000);
    };

    setTimeout(check, 5000);
  };

  if (checkingAuth) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-page text-ink-soft">
        Chargement...
      </main>
    );
  }

  if (!user) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-page text-ink px-6">
        <div className="max-w-md text-center bg-surface-sunken border border-line rounded-2xl p-8">
          <h1 className="text-2xl font-bold mb-3">Connexion requise</h1>
          <p className="text-ink-soft text-sm mb-6">
            Créez votre compte ou connectez-vous avant de procéder au paiement de votre formation.
          </p>
          <div className="flex flex-col gap-3">
            <Link href="/register" className="glow-accent bg-gradient-to-br from-red-600 to-red-900 hover:from-red-500 hover:to-red-800 text-white font-bold px-6 min-h-[52px] inline-flex items-center justify-center rounded-xl transition">
              Créer un compte
            </Link>
            <Link href="/login?next=/paiement" className="inline-flex items-center justify-center min-h-[44px] text-red-600 dark:text-red-300 hover:underline font-semibold text-base">
              → J'ai déjà un compte
            </Link>
          </div>
        </div>
      </main>
    );
  }

  const stateStyle = current?.billing ? STATE_STYLE[current.billing.state] : undefined;

  return (
    <div className="min-h-screen bg-page text-ink pt-28 pb-16 px-6">
      <div className="max-w-3xl mx-auto bg-surface border border-line rounded-2xl p-8 shadow-2xl">

        <h1 className="text-3xl font-extrabold mb-2">{isRenewal ? "Payer ma mensualité" : "Finaliser votre inscription"}</h1>
        <p className="text-ink-soft text-sm mb-8">
          {isRenewal
            ? "Choisissez le nombre de mois à payer et votre mode de paiement sécurisé. Votre accès se prolonge dès que le paiement est reçu."
            : "La formation se paie chaque mois. Choisissez votre langue, le nombre de mois à payer et votre mode de paiement sécurisé."}
        </p>

        {status === "pending" ? (
          <div className="bg-surface-alt border border-line rounded-xl p-6 text-center space-y-4">
            <div className="w-10 h-10 border-4 border-red-600 border-t-transparent rounded-full animate-spin mx-auto" />
            <h2 className="text-xl font-bold text-ink">En attente de confirmation…</h2>
            <p className="text-ink-soft text-sm max-w-sm mx-auto">
              Vérifiez votre téléphone : une demande de confirmation Mobile Money a été envoyée au numéro {phone}. Approuvez-la pour valider votre paiement.
            </p>
          </div>
        ) : status === "success" ? (
          <div className="bg-emerald-950/80 border border-emerald-600/50 rounded-xl p-6 text-center space-y-4">
            <div className="w-16 h-16 bg-emerald-600 rounded-full flex items-center justify-center mx-auto text-2xl font-bold">
              ✓
            </div>
            <h2 className="text-2xl font-bold text-emerald-400">{isRenewal ? "Mensualité reçue !" : "Paiement Reçu avec Succès !"}</h2>
            <p className="text-ink-soft text-sm">
              {isRenewal || current?.status === "Approved" ? (
                <>Votre accès est actif. Prochaine mensualité à payer au plus tard le <b>{prettyIso(paidUntilResult ?? dueAfter)}</b>.</>
              ) : (
                <>
                  Votre transaction a été validée. Votre inscription doit maintenant être <b>approuvée par l&apos;administration</b> : vous recevrez votre Student ID et un e-mail dès que ce sera fait, et vous pourrez alors vous connecter. Prochaine mensualité à payer au plus tard le <b>{prettyIso(paidUntilResult ?? dueAfter)}</b>.
                </>
              )}
            </p>
            <div>
              <Link
                href={isRenewal || current?.status === "Approved" ? "/academia/dashboard" : "/login"}
                className="inline-block bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-6 py-3 rounded-xl transition mt-4 min-h-[44px]"
              >
                {isRenewal || current?.status === "Approved" ? "Retourner à mon espace" : "Aller à la page de connexion"}
              </Link>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-6">

            {errorMessage && (
              <div className="p-3 bg-red-950 border border-red-800 text-red-200 text-sm rounded-lg">{errorMessage}</div>
            )}

            {/* Choix de la langue */}
            <div>
              <label className="block text-sm font-semibold mb-3">Formation</label>
              <select
                value={langCode}
                onChange={(e) => setLangCode(e.target.value)}
                className="w-full bg-surface-alt border border-line rounded-xl p-3 text-sm focus:border-red-600 focus:outline-none"
              >
                {choices.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Situation actuelle de l'étudiant */}
            {current?.billing && current.billing.state !== "untracked" && stateStyle && (
              <div className={`rounded-xl border px-4 py-3 text-sm font-semibold ${stateStyle}`}>
                {billingText(current.billing)}
                {accessSuspended && <span className="block font-normal mt-0.5">Votre accès est suspendu : il est rétabli dès que le paiement est reçu.</span>}
              </div>
            )}

            {/* Formule : imposée par l'inscription, à choisir sinon */}
            <div>
              <label className="block text-sm font-semibold mb-3">Formule</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {(["standard", "intensive"] as const).map((p) => {
                  const active = plan === p;
                  const days = p === "intensive" ? 5 : 3;
                  return (
                    <button
                      key={p}
                      type="button"
                      disabled={Boolean(current)}
                      onClick={() => setStudyDaysChoice(days)}
                      className={`p-4 rounded-xl border text-left transition min-h-[64px] ${
                        active ? "border-red-600 bg-red-950/20 text-ink" : "border-line bg-surface-sunken text-ink-soft"
                      } ${current && !active ? "opacity-50" : ""}`}
                    >
                      <span className="flex items-center justify-between gap-3 font-bold">
                        <span>{PLAN_LABEL[p]}</span>
                        <span className="text-red-500">{feeFor(days, fees)} $ / mois</span>
                      </span>
                      <span className="block text-xs text-ink-soft mt-0.5">{PLAN_HINT[p]}</span>
                    </button>
                  );
                })}
              </div>
              {current && <p className="text-xs text-ink-faint mt-2">Votre formule est celle de votre inscription. Pour en changer, contactez l&apos;administration.</p>}
            </div>

            {/* Nombre de mois */}
            <div>
              <label className="block text-sm font-semibold mb-3">Nombre de mois à payer</label>
              <div className="flex flex-wrap gap-2">
                {MONTH_CHOICES.map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMonths(m)}
                    className={`px-4 rounded-xl border text-sm font-bold min-h-[44px] transition ${
                      months === m ? "border-red-600 bg-red-600 text-white" : "border-line bg-surface-sunken text-ink-soft hover:text-ink"
                    }`}
                  >
                    {m} mois
                  </button>
                ))}
              </div>
              <p className="text-xs text-ink-soft mt-2">
                {isRenewal ? "Prochaine échéance après ce paiement" : "Première échéance après ce paiement"} : <b className="text-ink">{prettyIso(dueAfter)}</b>
              </p>
            </div>

            {/* Choix du type de paiement */}
            <div>
              <label className="block text-sm font-semibold mb-3">Mode de paiement</label>
              <div className="grid grid-cols-2 gap-4">
                <button
                  type="button"
                  onClick={() => setSelectedMethod("mobile")}
                  className={`p-4 rounded-xl border text-left font-semibold transition flex items-center justify-between ${
                    selectedMethod === "mobile"
                      ? "border-red-600 bg-red-950/20 text-ink"
                      : "border-line bg-surface-sunken text-ink-soft"
                  }`}
                >
                  <span>📱 Mobile Money</span>
                  {selectedMethod === "mobile" && <span className="w-3 h-3 bg-red-600 rounded-full"></span>}
                </button>

                <button
                  type="button"
                  onClick={() => setSelectedMethod("card")}
                  className={`p-4 rounded-xl border text-left font-semibold transition flex items-center justify-between ${
                    selectedMethod === "card"
                      ? "border-red-600 bg-red-950/20 text-ink"
                      : "border-line bg-surface-sunken text-ink-soft"
                  }`}
                >
                  <span>💳 Carte / Banques</span>
                  {selectedMethod === "card" && <span className="w-3 h-3 bg-red-600 rounded-full"></span>}
                </button>
              </div>
            </div>

            {/* Options Mobile Money */}
            {selectedMethod === "mobile" && (
              <div className="space-y-4">
                <label className="block text-sm font-semibold">Sélectionnez l'opérateur</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {[
                    { id: "mpesa", name: "M-Pesa", color: "bg-red-600" },
                    { id: "orange", name: "Orange Money", color: "bg-orange-500" },
                    { id: "airtel", name: "Airtel Money", color: "bg-red-700" },
                    { id: "afrimoney", name: "Afrimoney", color: "bg-purple-600" },
                  ].map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setOperator(item.id as any)}
                      className={`p-3 rounded-lg border text-xs font-bold transition flex items-center gap-2 ${
                        operator === item.id
                          ? "border-white bg-surface-alt text-ink"
                          : "border-line bg-surface-sunken text-ink-soft"
                      }`}
                    >
                      <span className={`w-2.5 h-2.5 rounded-full ${item.color}`}></span>
                      {item.name}
                    </button>
                  ))}
                </div>

                <div>
                  <label className="block text-xs text-ink-soft mb-1">Numéro de téléphone payeur</label>
                  <input
                    type="tel"
                    placeholder="+243 8X XXX XX XX"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full bg-surface-alt border border-line rounded-xl p-3 text-sm focus:border-red-600 focus:outline-none"
                  />
                </div>
              </div>
            )}

            {/* Options Carte Bancaire */}
            {selectedMethod === "card" && (
              <div className="space-y-4 bg-surface-sunken p-4 rounded-xl border border-line">
                <p className="text-xs text-ink-soft">
                  Paiement sécurisé via Carte Visa, Mastercard ou virement bancaire direct.
                </p>
                <div>
                  <label className="block text-xs text-ink-soft mb-1">Nom sur la carte</label>
                  <input
                    type="text"
                    placeholder="Grâce Mwamba"
                    required
                    className="w-full bg-surface-alt border border-line rounded-xl p-3 text-sm focus:border-red-600 focus:outline-none"
                  />
                </div>
              </div>
            )}

            {/* Récapitulatif et validation */}
            <div className="pt-4 border-t border-line flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-xs text-ink-soft">Total à payer ({months} mois × {fee} $)</p>
                <p className="text-2xl font-black text-red-500">${total.toFixed(2)} USD</p>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="glow-accent bg-gradient-to-br from-red-600 to-red-900 hover:from-red-500 hover:to-red-800 disabled:opacity-50 text-white font-bold px-8 py-3.5 rounded-xl transition shadow-lg shadow-red-600/30 min-h-[44px]"
              >
                {loading ? "Traitement en cours..." : "Payer maintenant ↗"}
              </button>
            </div>

            <p className="text-xs text-ink-faint">Vous avez payé au bureau ? Rien à faire ici : l&apos;administration enregistre votre paiement et votre échéance est mise à jour.</p>

          </form>
        )}

      </div>
    </div>
  );
}
