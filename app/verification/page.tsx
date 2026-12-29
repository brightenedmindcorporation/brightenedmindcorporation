"use client";

import { useEffect, useState } from "react";
import { BadgeCheck, ShieldAlert, ShieldCheck, ShieldX } from "lucide-react";

interface Result {
  found: boolean;
  state?: "valid" | "expired" | "revoked" | "not-issued";
  name?: string;
  jobTitle?: string;
  department?: string;
  validUntil?: string;
  photoUrl?: string;
  error?: string;
}

/** Public: anybody who is shown a BM service card can check it is real. Number + the code printed on the back. */
export default function VerificationPage() {
  const [number, setNumber] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Result | null>(null);

  const run = async (n: string, c: string) => {
    setBusy(true);
    setResult(null);
    try {
      const r = await fetch(`/api/public/card-verify?number=${encodeURIComponent(n)}&code=${encodeURIComponent(c)}`, { cache: "no-store" });
      setResult(await r.json());
    } catch {
      setResult({ found: false, error: "Impossible de vérifier pour le moment. Réessayez." });
    } finally {
      setBusy(false);
    }
  };
  const check = (e: React.FormEvent) => {
    e.preventDefault();
    run(number, code);
  };

  // A scanned QR code opens this page with the number and the code: the answer comes straight away.
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const n = (q.get("n") || "").toUpperCase();
    const c = (q.get("c") || "").toUpperCase();
    if (n && c) {
      setNumber(n);
      setCode(c);
      run(n, c);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const until = result?.validUntil ? `${result.validUntil.slice(8, 10)}/${result.validUntil.slice(5, 7)}/${result.validUntil.slice(0, 4)}` : "";
  const field = "w-full border border-line bg-surface p-3 rounded-lg text-ink placeholder:text-ink-faint focus:outline-none focus:ring-2 focus:ring-red-600 uppercase tracking-wider";

  return (
    <main className="min-h-screen bg-page px-4 py-28 text-ink">
      <div className="mx-auto max-w-md">
        <div className="text-center mb-8">
          <span className="inline-flex w-14 h-14 rounded-2xl bg-gradient-to-br from-red-600 to-red-900 text-white items-center justify-center"><BadgeCheck size={28} /></span>
          <h1 className="mt-4 text-3xl font-black tracking-tight">Vérifier une carte de service</h1>
          <p className="mt-2 text-sm text-ink-soft">Saisissez le numéro et le code imprimés au dos de la carte BM Corporation qui vous est présentée.</p>
        </div>

        <form onSubmit={check} className="bg-surface-sunken border border-line rounded-2xl p-6 space-y-4 shadow-xl shadow-black/30">
          <div>
            <label className="block text-sm font-medium text-ink-soft mb-1">N° de carte</label>
            <input value={number} onChange={(e) => setNumber(e.target.value)} placeholder="BMC-2026-0001" required className={field} autoComplete="off" />
          </div>
          <div>
            <label className="block text-sm font-medium text-ink-soft mb-1">Code de vérification</label>
            <input value={code} onChange={(e) => setCode(e.target.value)} placeholder="6 caractères" maxLength={6} required className={field} autoComplete="off" />
          </div>
          <button disabled={busy} className="w-full min-h-[52px] glow-accent bg-gradient-to-br from-red-600 to-red-900 text-white rounded-lg font-bold disabled:opacity-60">{busy ? "Vérification…" : "Vérifier"}</button>
        </form>

        {result && (
          <div role="status" className="mt-6 rounded-2xl border border-line bg-surface p-6">
            {result.error ? (
              <p className="flex items-start gap-3 text-ink"><ShieldAlert className="text-amber-500 shrink-0" /> {result.error}</p>
            ) : !result.found ? (
              <p className="flex items-start gap-3 text-ink"><ShieldX className="text-red-500 shrink-0" /> <span><b>Aucune carte ne correspond</b> à ce numéro et à ce code. Ne faites pas confiance à cette carte et prévenez BM Corporation.</span></p>
            ) : (
              <div className="space-y-4">
                <p className={`flex items-center gap-3 font-bold ${result.state === "valid" ? "text-emerald-600 dark:text-emerald-400" : "text-red-500"}`}>
                  {result.state === "valid" ? <ShieldCheck size={28} /> : <ShieldX size={28} />}
                  {result.state === "valid" ? "Carte valide" : result.state === "expired" ? "Carte expirée" : result.state === "revoked" ? "Carte révoquée : ne plus l'accepter" : "Carte pas encore remise"}
                </p>
                <div className="flex items-center gap-4">
                  {result.photoUrl && <img src={result.photoUrl} alt="" className="w-20 h-26 rounded-xl object-cover border border-line" style={{ height: 104 }} />}
                  <div>
                    <p className="text-lg font-black">{result.name}</p>
                    <p className="text-sm text-ink-soft">{result.jobTitle}</p>
                    <p className="text-sm text-ink-soft">{result.department}</p>
                    {until && <p className="text-xs text-ink-faint mt-1">Valable jusqu&apos;au {until}</p>}
                  </div>
                </div>
                {result.state === "valid" && <p className="text-xs text-ink-faint">Comparez la photo et le nom avec la personne qui présente la carte.</p>}
              </div>
            )}
          </div>
        )}
      </div>
    </main>
  );
}
