"use client";

import { Suspense, useEffect, useState } from "react";
import { signInWithEmailAndPassword, sendPasswordResetEmail, onAuthStateChanged, setPersistence, browserLocalPersistence, browserSessionPersistence } from "firebase/auth";
import { logActivity } from "@/lib/academy/activity";
import { auth } from "@/lib/firebase";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import PasswordInput from "@/components/academy/PasswordInput";
import { availableLanguages } from "@/content/curriculum";
import { getOtherProgramLabel } from "@/content/programs";

function programLabel(code: string): string {
  return availableLanguages.find((l) => l.code === code)?.label ?? getOtherProgramLabel(code) ?? code;
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}

function LoginForm() {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  // Stay signed in on this browser (the default); unchecked on a shared computer, the session ends with the browser.
  const [remember, setRemember] = useState(true);
  const [loginError, setLoginError] = useState<string | null>(null);
  // Program whose monthly fee is unpaid (shows a "Payer ma mensualité" link under the error).
  const [payLang, setPayLang] = useState<string | null>(null);

  const [showResetModal, setShowResetModal] = useState(false);
  const [resetEmail, setResetEmail] = useState("");
  const [resetLoading, setResetLoading] = useState(false);
  const [resetMessage, setResetMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const router = useRouter();
  const searchParams = useSearchParams();
  // Only a page of this site: a link like /login?next=https://evil.example must never send the student elsewhere after sign-in.
  const requestedNext = searchParams.get("next") || "";
  const nextPath = /^\/(?![\/\\])[^\s]*$/.test(requestedNext) ? requestedNext : "/academia/dashboard";
  const requiredProgram = searchParams.get("program");

  // A student already signed in on this browser goes straight in: no password asked again.
  const [resuming, setResuming] = useState(true);
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (user) => {
      unsubscribe();
      if (!user) {
        setResuming(false);
        return;
      }
      try {
        const idToken = await user.getIdToken();
        const response = await fetch("/api/academy/my-enrollments", { headers: { Authorization: `Bearer ${idToken}` }, cache: "no-store" });
        if (!response.ok) throw new Error("not a student");
        const { student: data, enrollments } = await response.json();
        const approved = (enrollments || []).filter((en: any) => en.status === "Approved");
        let stored: any = null;
        try {
          stored = JSON.parse(localStorage.getItem("loggedStudent") || "null");
        } catch {
          stored = null;
        }
        const wanted = requiredProgram || (stored?.uid === user.uid ? stored.activeLangCode : null);
        const active = approved.find((en: any) => en.langCode === wanted) ?? (requiredProgram ? null : approved[0]);
        if (!active) {
          setResuming(false);
          return;
        }
        localStorage.setItem("loggedStudent", JSON.stringify({ uid: user.uid, name: data.name, email: data.email, enrollments, activeLangCode: active.langCode }));
        await fetch("/api/auth/session", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ idToken }) }).catch(() => {});
        router.replace(nextPath);
      } catch {
        setResuming(false);
      }
    });
    return () => unsubscribe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoginError(null);
    setPayLang(null);

    try {
      setLoading(true);

      try {
        if (remember) sessionStorage.removeItem("bm-session-only");
        else sessionStorage.setItem("bm-session-only", "1");
      } catch {
        // storage blocked: the choice still applies to this sign-in
      }
      await setPersistence(auth, remember ? browserLocalPersistence : browserSessionPersistence);
      const userCred = await signInWithEmailAndPassword(auth, email.trim(), password);
      const user = userCred.user;

      const idToken = await user.getIdToken();

      const enrollResponse = await fetch("/api/academy/my-enrollments", {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const enrollResult = await enrollResponse.json();

      if (!enrollResponse.ok) {
        setLoginError(
          enrollResponse.status === 404
            ? "Compte étudiant introuvable dans la base de données."
            : enrollResult.error || "Une erreur est survenue lors de la connexion."
        );
        return;
      }

      const { student: data, enrollments } = enrollResult;
      const approved = enrollments.filter((en: any) => en.status === "Approved");

      if (approved.length === 0) {
        const unpaid = enrollments.find((en: any) => en.status === "Suspended" && en.suspendedFor === "payment");
        if (unpaid) {
          // Suspended for an unpaid month: the way back is the payment page (the student is signed in).
          setPayLang(unpaid.langCode);
          setLoginError("Votre accès est suspendu car votre mensualité n'est pas payée. Payez-la : votre accès est rétabli dès que le paiement est reçu.");
          return;
        }
        setLoginError(
          enrollments.some((en: any) => en.status === "Suspended" || en.status === "Expired")
            ? "Votre accès a été suspendu ou est terminé. Contactez l'administration pour le rétablir."
            : enrollments.length > 0
            ? "Aucune de vos inscriptions n'a encore été approuvée par l'administration."
            : "Aucune inscription trouvée pour ce compte. Inscrivez-vous d'abord."
        );
        return;
      }

      // Une connexion lancée depuis l'onglet d'une formation précise
      // (?program=XX, ex. l'espagnol) ne doit réussir que si l'étudiant a
      // bien une inscription approuvée pour CETTE formation — même s'il en
      // a une autre, approuvée, dans une autre langue.
      let activeEnrollment = approved[0];
      if (requiredProgram) {
        const matching = approved.find((en: any) => en.langCode === requiredProgram);
        if (!matching) {
          await auth.signOut();
          setLoginError(
            `Ce compte n'a pas d'inscription approuvée en ${programLabel(requiredProgram)}. Connectez-vous depuis la page de la formation à laquelle vous êtes inscrit(e).`
          );
          return;
        }
        activeEnrollment = matching;
      }

      localStorage.setItem(
        "loggedStudent",
        JSON.stringify({
          uid: user.uid,
          name: data.name,
          email: data.email,
          enrollments,
          activeLangCode: (activeEnrollment as any).langCode,
        })
      );

      logActivity("login", "Connexion", { langCode: (activeEnrollment as any).langCode });

      // Pose le cookie de session côté serveur (best-effort : si Firebase
      // Admin n'est pas encore configuré côté serveur, on continue quand
      // même avec la session localStorage existante).
      try {
        await fetch("/api/auth/session", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idToken }),
        });
      } catch (sessionError) {
        console.warn("Session cookie non posé :", sessionError);
      }

      router.replace(nextPath);
    } catch (error: any) {
      console.error("Erreur login:", error);

      if (error.code === "auth/invalid-credential" || error.code === "auth/user-not-found" || error.code === "auth/wrong-password") {
        setLoginError("Adresse email ou mot de passe incorrect.");
      } else if (error.code === "auth/too-many-requests") {
        setLoginError("Trop de tentatives échouées. Veuillez patienter quelques minutes.");
      } else if (error.code === "auth/api-key-not-valid") {
        setLoginError("Erreur de configuration serveur (Clé API invalide dans .env.local).");
      } else {
        setLoginError("Une erreur est survenue lors de la connexion. Veuillez réessayer.");
      }
    } finally {
      setLoading(false);
    }
  };

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetMessage(null);

    const cleanEmail = resetEmail.trim();
    if (!cleanEmail) {
      setResetMessage({ type: "error", text: "Veuillez saisir votre adresse email." });
      return;
    }

    try {
      setResetLoading(true);
      await sendPasswordResetEmail(auth, cleanEmail);
      setResetMessage({
        type: "success",
        text: "Un lien de réinitialisation a été envoyé ! Vérifiez votre boîte de réception (et vos spams).",
      });
    } catch (error) {
      console.error("Erreur reset password:", error);
      setResetMessage({
        type: "error",
        text: "Impossible d'envoyer l'email. Vérifiez que l'adresse est correcte.",
      });
    } finally {
      setResetLoading(false);
    }
  };

  if (resuming) {
    return (
      <main className="min-h-screen flex items-center justify-center bg-page px-4 py-24">
        <p className="text-ink-soft">Ouverture de votre espace…</p>
      </main>
    );
  }

  return (
    <main className="min-h-screen flex items-center justify-center bg-page px-4 py-24">
      <div className="bg-surface-sunken border border-line p-8 shadow-xl shadow-black/40 rounded-2xl w-full max-w-md text-ink relative">
        <h1 className="text-2xl font-bold text-center mb-1">Connexion</h1>
        <p className="text-sm text-ink-faint text-center mb-6">
          {requiredProgram
            ? `Connectez-vous à votre compte inscrit en ${programLabel(requiredProgram)}`
            : "Espace Apprentissage — BM Corporation"}
        </p>

        {loginError && (
          <div className="mb-4 p-3 bg-red-950 border border-red-800 text-red-200 text-sm rounded-lg">
            {loginError}
            {payLang && (
              <Link href={`/paiement?lang=${encodeURIComponent(payLang)}`} className="mt-3 inline-flex items-center justify-center min-h-[44px] px-4 rounded-lg bg-red-600 hover:bg-red-500 text-white font-bold">
                Payer ma mensualité
              </Link>
            )}
          </div>
        )}

        <form onSubmit={handleLogin} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-ink-soft mb-1">Email</label>
            <input
              type="email"
              required
              placeholder="votre.email@exemple.com"
              className="w-full border border-line bg-surface p-3 rounded-lg text-ink placeholder:text-ink-faint focus:outline-none focus:ring-2 focus:ring-red-600"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div>
            <label className="block text-sm font-medium text-ink-soft mb-1">Mot de passe</label>
            <PasswordInput
              required
              autoComplete="current-password"
              className="w-full border border-line bg-surface p-3 rounded-lg text-ink placeholder:text-ink-faint focus:outline-none focus:ring-2 focus:ring-red-600"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          <div className="flex items-center justify-between gap-3">
            <label className="flex cursor-pointer items-center gap-2 text-sm text-ink-soft">
              <input type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} className="h-4 w-4 accent-red-600" />
              Se souvenir de moi
            </label>
            <button
              type="button"
              onClick={() => {
                setResetEmail(email);
                setShowResetModal(true);
              }}
              className="inline-flex items-center min-h-[44px] text-sm text-red-600 dark:text-red-300 hover:underline font-semibold"
            >
              Mot de passe oublié ?
            </button>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full glow-accent bg-gradient-to-br from-red-600 to-red-900 hover:from-red-500 hover:to-red-800 text-white px-3 min-h-[52px] rounded-lg font-bold transition disabled:opacity-60"
          >
            {loading ? "Connexion en cours…" : "Se connecter"}
          </button>
        </form>

        <div className="mt-8 pt-6 border-t border-line text-center">
          <p className="text-sm text-ink-faint">Pas encore inscrit ?</p>
          <Link
            href="/register"
            className="inline-flex items-center min-h-[44px] mt-1 text-base font-bold text-red-600 dark:text-red-300 hover:underline transition"
          >
            → S'inscrire ici
          </Link>
        </div>

        <div className="mt-4 pt-4 border-t border-line text-center">
          <p className="text-sm text-ink-faint">Direction, équipe ou cabinet d&apos;audit ?</p>
          <Link
            href="/admin"
            className="inline-flex items-center min-h-[44px] mt-1 text-base font-bold text-ink-soft hover:text-ink hover:underline transition"
          >
            → Accès équipe et administration
          </Link>
        </div>
      </div>

      {showResetModal && (
        <div className="fixed inset-0 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4 z-50">
          <div className="bg-surface-sunken border border-line p-6 rounded-2xl max-w-md w-full shadow-2xl relative text-ink">
            <h2 className="text-xl font-bold mb-2">Réinitialiser le mot de passe</h2>
            <p className="text-sm text-ink-soft mb-4">
              Entrez votre adresse email ci-dessous. Nous vous enverrons un lien sécurisé pour créer un nouveau mot de passe.
            </p>

            <form onSubmit={handleForgotPassword} className="space-y-4">
              <input
                type="email"
                required
                placeholder="votre.email@exemple.com"
                className="w-full border border-line bg-surface p-3 rounded-lg text-ink placeholder:text-ink-faint focus:outline-none focus:ring-2 focus:ring-red-600"
                value={resetEmail}
                onChange={(e) => setResetEmail(e.target.value)}
              />

              {resetMessage && (
                <div
                  className={`p-3 rounded-lg text-sm ${
                    resetMessage.type === "success"
                      ? "bg-green-950 text-green-300 border border-green-800"
                      : "bg-red-950 text-red-200 border border-red-800"
                  }`}
                >
                  {resetMessage.text}
                </div>
              )}

              <div className="flex justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setShowResetModal(false);
                    setResetMessage(null);
                  }}
                  className="px-4 py-2 text-sm font-medium text-ink-soft hover:bg-surface rounded-lg"
                >
                  Fermer
                </button>
                <button
                  type="submit"
                  disabled={resetLoading}
                  className="px-4 py-2 text-sm font-semibold text-white glow-accent bg-gradient-to-br from-red-600 to-red-900 hover:from-red-500 hover:to-red-800 rounded-lg disabled:opacity-50 min-h-[44px]"
                >
                  {resetLoading ? "Envoi..." : "Envoyer le lien"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </main>
  );
}
