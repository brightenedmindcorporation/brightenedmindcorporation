"use client";

import { useEffect, useState } from "react";
import { auth } from "@/lib/firebase";
import { ASSIGNABLE_ROLES, DEPARTMENTS, ROLE_LABELS, departmentLabel, type Department, type StaffRole } from "@/lib/roles";
import { SUGGESTED_JOB_TITLES } from "@/lib/jobTitles";
import { ID_STATUS_LABELS, ID_TYPES, type IdStatus } from "@/lib/staffProfile";
import { compressImage } from "@/lib/imageClient";
import PhotoCropper from "@/components/staff/PhotoCropper";

interface Member {
  id: string;
  name: string;
  email: string;
  role: StaffRole;
  department: Department | null;
  active?: boolean;
  jobTitle?: string;
  photoUrl?: string;
  phone?: string;
  profileComplete?: boolean;
  matricule?: string;
  idStatus?: IdStatus | "";
}

async function authedFetch(url: string, init: RequestInit = {}) {
  const idToken = await auth.currentUser?.getIdToken();
  const response = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${idToken}`, ...(init.headers || {}) },
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(result.error || "Erreur serveur"), { code: result.code, kind: result.kind });
  return result;
}

const field =
  "bg-surface-alt border border-line rounded-xl px-3 py-2.5 text-base text-ink placeholder:text-ink-faint focus:outline-none focus:border-red-600/60 min-h-[44px]";
const ghost = "px-3 py-1.5 rounded-lg border border-line text-ink-soft hover:text-ink hover:border-red-600/50";

const needsDepartment = (role: StaffRole) => role === "director" || role === "agent";

/** The DG creates and manages the accounts of directors, agents and the audit firm. */
export default function TeamTab({ createOnly = false }: { createOnly?: boolean }) {
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<StaffRole>("agent");
  const [department, setDepartment] = useState<Department>("academia");
  const [creating, setCreating] = useState(false);
  const [jobTitle, setJobTitle] = useState("");
  const [dossier, setDossier] = useState<Member | null>(null);
  // The personal file can be filled in right at the creation (everything optional here; the person completes the rest at the first sign-in).
  const emptyFile = { phone: "", dateOfBirth: "", address: "", idType: "", idNumber: "", idExpiry: "", emergencyName: "", emergencyPhone: "" };
  const [file, setFile] = useState(emptyFile);
  const [photo, setPhoto] = useState<File | null>(null);
  const [idFront, setIdFront] = useState<File | null>(null);
  const [toCrop, setToCrop] = useState<File | null>(null);
  const setF = (k: keyof typeof emptyFile) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setFile((v) => ({ ...v, [k]: e.target.value }));

  const load = async () => {
    if (createOnly) { setLoading(false); return; }
    try {
      const result = await authedFetch("/api/admin/staff");
      setMembers(result.staff || []);
    } catch (error: any) {
      setNotice(`Erreur : ${error.message}`);
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => {
    load();
  }, []);

  const create = async (linkExisting = false) => {
    setCreating(true);
    setNotice(null);
    try {
      const result = await authedFetch("/api/admin/staff", {
        method: "POST",
        body: JSON.stringify({ name, email, role, jobTitle, department: needsDepartment(role) ? department : null, linkExisting }),
      });
      // The personal file given at the creation is saved for the new account.
      const extra: string[] = [];
      try {
        if (Object.values(file).some((v) => v.trim())) await authedFetch(`/api/admin/staff/${result.uid}/profile`, { method: "PUT", body: JSON.stringify(file) });
        const idToken = await auth.currentUser?.getIdToken();
        const send = async (url: string, field: string, f: File | null, more: Record<string, string>) => {
          if (!f) return;
          const form = new FormData();
          form.set(field, await compressImage(f, 1600, 0.85));
          form.set("uid", result.uid);
          Object.entries(more).forEach(([k, v]) => form.set(k, v));
          const response = await fetch(url, { method: "POST", headers: { Authorization: `Bearer ${idToken}` }, body: form });
          if (!response.ok) throw new Error((await response.json().catch(() => ({}))).error || "envoi impossible");
        };
        await send("/api/staff/profile/photo", "photo", photo, {});
        await send("/api/staff/profile/id-scan", "file", idFront, { side: "front" });
      } catch (e: any) {
        extra.push(`Le compte est créé, mais une partie du dossier n'a pas pu être enregistrée (${e.message}). La personne pourra la compléter.`);
      }
      setNotice(
        (extra.length ? extra.join(" ") + " " : "") +
        (result.linked
          ? `Rôle ajouté au compte existant de ${email}${result.emailSent ? " : un e-mail l'en informe" : ""}. Cette personne garde son mot de passe habituel et se connecte sur /admin.`
          : result.emailSent
            ? `Compte créé. Un e-mail d'invitation a été envoyé à ${email}.`
            : `Compte créé, mais l'e-mail n'a pas pu partir. Transmettez ce lien (à usage unique) : ${result.inviteLink}`)
      );
      setName("");
      setEmail("");
      setJobTitle("");
      setFile(emptyFile);
      setPhoto(null);
      setIdFront(null);
      load();
    } catch (error: any) {
      if (error.code === "exists" && !linkExisting) {
        const where = needsDepartment(role) ? ` (${departmentLabel(department)})` : "";
        if (confirm(`Cette adresse a déjà un compte ${error.kind} sur le site.\n\nAjouter le rôle « ${ROLE_LABELS[role]} »${where} à ce compte ? La personne garde son mot de passe et ce qu'elle fait déjà (cours, étudiants), et gagne l'accès équipe.`)) {
          setCreating(false);
          return create(true);
        }
        setNotice("Rien n'a été modifié.");
      } else {
        setNotice(`Erreur : ${error.message}`);
      }
    } finally {
      setCreating(false);
    }
  };

  const patch = async (id: string, body: object, success?: string) => {
    try {
      const result = await authedFetch(`/api/admin/staff/${id}`, { method: "PATCH", body: JSON.stringify(body) });
      if (success) setNotice(result.inviteLink ? `${success} E-mail non envoyé, lien à transmettre : ${result.inviteLink}` : success);
      load();
    } catch (error: any) {
      setNotice(`Erreur : ${error.message}`);
    }
  };

  const remove = async (m: Member) => {
    if (!confirm(`Supprimer définitivement le compte de ${m.name} ? Ses actions passées restent dans la traçabilité.`)) return;
    try {
      await authedFetch(`/api/admin/staff/${m.id}`, { method: "DELETE" });
      load();
    } catch (error: any) {
      setNotice(`Erreur : ${error.message}`);
    }
  };

  const sorted = [...members].sort((a, b) => String(a.department).localeCompare(String(b.department)) || a.name.localeCompare(b.name));

  return (
    <div className="space-y-8">
      <p className="text-sm text-ink-soft max-w-2xl">
        Chaque directeur, agent ou membre du cabinet d&apos;audit a son propre compte. Un directeur ne voit que son
        département ; un agent ne voit que son travail ; le cabinet d&apos;audit lit les chiffres et la traçabilité sans
        rien pouvoir modifier. Vous, Directeur Général, voyez tout. Chaque action est enregistrée et ne peut pas être effacée.
      </p>

      {notice && (
        <div className="p-4 rounded-2xl border border-line bg-surface text-sm text-ink break-words flex justify-between gap-4">
          <span>{notice}</span>
          <button onClick={() => setNotice(null)} className="text-ink-faint hover:text-ink shrink-0">✕</button>
        </div>
      )}

      <div className="bg-surface border border-line rounded-2xl p-6 space-y-4">
        <p className="font-bold text-ink">Créer un compte</p>
        <div className="grid sm:grid-cols-2 gap-3">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nom complet" className={field} />
          <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="E-mail" className={field} />
          <input
            value={jobTitle}
            onChange={(e) => setJobTitle(e.target.value)}
            list="job-titles"
            maxLength={80}
            placeholder="Poste occupé (texte libre, ex. Responsable des inscriptions)"
            className={`${field} sm:col-span-2`}
          />
          <datalist id="job-titles">{SUGGESTED_JOB_TITLES.map((t) => <option key={t} value={t} />)}</datalist>
          <select value={role} onChange={(e) => setRole(e.target.value as StaffRole)} className={field} aria-label="Niveau d'accès">
            {ASSIGNABLE_ROLES.filter((r) => !createOnly || r !== "general").map((r) => (
              <option key={r} value={r}>Accès : {ROLE_LABELS[r]}</option>
            ))}
          </select>
          {needsDepartment(role) ? (
            <select value={department} onChange={(e) => setDepartment(e.target.value as Department)} className={field}>
              {DEPARTMENTS.map((d) => (
                <option key={d.id} value={d.id}>{d.label}</option>
              ))}
            </select>
          ) : (
            <p className="text-sm text-ink-faint self-center">
              {role === "auditor" ? "Le cabinet d'audit voit tous les départements, en lecture seule." : ""}
            </p>
          )}
        </div>
        {!createOnly && <details className="rounded-xl border border-line bg-surface-alt/50 px-4 py-3">
          <summary className="cursor-pointer text-sm font-bold text-ink">Dossier personnel (facultatif ici)</summary>
          <p className="text-sm text-ink-faint mt-2">Renseignez ce que vous avez déjà. La personne complétera le reste à sa première connexion : elle ne pourra pas travailler tant que son dossier n&apos;est pas complet.</p>
          <div className="grid sm:grid-cols-2 gap-3 mt-3">
            <input value={file.phone} onChange={setF("phone")} inputMode="tel" placeholder="Numéro de téléphone" className={field} />
            <input type="date" value={file.dateOfBirth} onChange={setF("dateOfBirth")} className={field} aria-label="Date de naissance" />
            <input value={file.address} onChange={setF("address")} placeholder="Adresse de résidence" className={`${field} sm:col-span-2`} />
            <select value={file.idType} onChange={setF("idType")} className={field} aria-label="Type de pièce d'identité">
              <option value="">Type de pièce d&apos;identité…</option>
              {ID_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
            </select>
            <input value={file.idNumber} onChange={setF("idNumber")} placeholder="Numéro de la pièce" autoComplete="off" className={field} />
            <input type="date" value={file.idExpiry} onChange={setF("idExpiry")} className={field} aria-label="Date d'expiration de la pièce" />
            <span />
            <input value={file.emergencyName} onChange={setF("emergencyName")} placeholder="Personne à prévenir (nom)" className={field} />
            <input value={file.emergencyPhone} onChange={setF("emergencyPhone")} inputMode="tel" placeholder="Personne à prévenir (téléphone)" className={field} />
            <label className="text-sm text-ink-soft">Photo d&apos;identité
              <input type="file" accept="image/*" onChange={(e) => { setToCrop(e.target.files?.[0] ?? null); e.target.value = ""; }} className="block mt-1 text-sm text-ink" />
              {photo && <span className="block mt-1 text-xs text-emerald-600">Photo cadrée ✓</span>}
            </label>
            <label className="text-sm text-ink-soft">Pièce d&apos;identité (recto)
              <input type="file" accept="image/*" onChange={(e) => setIdFront(e.target.files?.[0] ?? null)} className="block mt-1 text-sm text-ink" />
            </label>
          </div>
        </details>}
        <button
          onClick={() => create()}
          disabled={creating || !name.trim() || !email.trim()}
          className="glow-accent bg-gradient-to-br from-red-600 to-red-900 hover:from-red-500 hover:to-red-800 disabled:opacity-50 text-white text-sm font-bold px-5 py-2.5 rounded-xl transition min-h-[44px]"
        >
          {creating ? "Création…" : "Créer le compte / ajouter le rôle"}
        </button>
        <p className="text-sm text-ink-faint">
          Le <b>poste</b> est libre : c&apos;est ce qui s&apos;affiche partout (barre latérale, traçabilité, rapports). Le <b>niveau d&apos;accès</b> décide de ce que la personne peut faire. La personne reçoit un e-mail avec un lien pour choisir son mot de passe, puis complète son dossier (photo, pièce d&apos;identité…) à sa première connexion. Un seul directeur actif par département, et un seul Directeur Général actif : pour passer le relais, désactivez l&apos;ancien puis créez ou activez le nouveau.
        </p>
      </div>

      {toCrop && <PhotoCropper file={toCrop} aspect={1} outputWidth={720} title="Cadrer la photo de profil" onCancel={() => setToCrop(null)} onDone={(f) => { setToCrop(null); setPhoto(f); }} />}
      {dossier && <DossierModal member={dossier} onClose={() => setDossier(null)} onChanged={load} />}

      {createOnly ? (
        <p className="text-sm text-ink-faint">Vous créez les comptes ; la personne reçoit un e-mail pour choisir son mot de passe et complète elle-même son dossier. La gestion (désactiver, supprimer, voir un dossier) reste à l&apos;administration.</p>
      ) : (
      <div className="space-y-3">
        {loading ? (
          <div className="p-4 rounded-2xl border border-line bg-surface text-ink-soft">Chargement…</div>
        ) : sorted.length === 0 ? (
          <div className="p-4 rounded-2xl border border-line bg-surface text-ink-soft">Aucun compte d&apos;équipe pour le moment.</div>
        ) : (
          sorted.map((m) => (
            <div key={m.id} className={`p-5 rounded-2xl border border-line bg-surface ${m.active === false ? "opacity-60" : ""}`}>
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                <div className="flex items-start gap-4 min-w-0">
                  {m.photoUrl ? (
                    <img src={m.photoUrl} alt="" className="w-14 h-14 rounded-2xl object-cover border border-line shrink-0" />
                  ) : (
                    <span className="w-14 h-14 rounded-2xl bg-surface-alt border border-line flex items-center justify-center text-ink-soft font-bold shrink-0">
                      {m.name.split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase()).join("")}
                    </span>
                  )}
                  <div className="min-w-0">
                  <p className="font-bold text-ink">
                    {m.name} {m.active === false && <span className="text-sm text-red-500 font-semibold">· désactivé</span>}
                  </p>
                  {m.jobTitle && <p className="text-sm font-semibold text-ink">{m.jobTitle}</p>}
                  <p className="text-sm text-ink-soft mt-0.5">{m.email}{m.phone ? ` · ${m.phone}` : ""}</p>
                  <div className="flex flex-wrap gap-2 mt-3">
                    <span className="text-sm font-semibold px-3 py-1 rounded-full bg-red-500/10 text-red-500 border border-red-700/30">
                      Accès : {ROLE_LABELS[m.role] ?? m.role}
                    </span>
                    {m.idStatus && <span className={`text-sm font-semibold px-3 py-1 rounded-full border ${m.idStatus === "verified" ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-600/30" : m.idStatus === "rejected" ? "bg-red-500/10 text-red-500 border-red-600/30" : "bg-amber-500/10 text-amber-600 border-amber-600/30"}`}>{ID_STATUS_LABELS[m.idStatus]}</span>}
                    {m.matricule && <span className="text-sm font-bold px-3 py-1 rounded-full border border-line text-ink tabular-nums">{m.matricule}</span>}
                    <span className={`text-sm font-semibold px-3 py-1 rounded-full border ${m.profileComplete ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-600/30" : "bg-amber-500/10 text-amber-600 border-amber-600/30"}`}>
                      {m.profileComplete ? "Dossier complet" : "Dossier incomplet"}
                    </span>
                    {m.department && (
                      <span className="text-sm font-semibold px-3 py-1 rounded-full border border-line text-ink-soft">{departmentLabel(m.department)}</span>
                    )}
                  </div>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 text-sm font-semibold">
                  <button onClick={() => setDossier(m)} className={ghost}>Voir le dossier</button>
                  <button
                    onClick={() => {
                      const t = window.prompt("Poste occupé (texte libre) :", m.jobTitle || "");
                      if (t !== null) patch(m.id, { jobTitle: t }, "Poste mis à jour.");
                    }}
                    className={ghost}
                  >
                    Modifier le poste
                  </button>
                  <button onClick={() => patch(m.id, { resendInvite: true }, "Invitation renvoyée.")} className={ghost}>
                    Renvoyer l&apos;invitation
                  </button>
                  <button onClick={() => patch(m.id, { active: m.active === false })} className={ghost}>
                    {m.active === false ? "Réactiver" : "Désactiver"}
                  </button>
                  <button onClick={() => remove(m)} className="px-3 py-1.5 rounded-lg text-red-500 hover:text-red-400">
                    Supprimer
                  </button>
                </div>
              </div>
            </div>
          ))
        )}
      </div>
      )}
    </div>
  );
}

/** The personal file of one member, read by the DG. Opening it is written in the trail; the ID card pictures come through the sign-in. */
function DossierModal({ member, onClose, onChanged }: { member: Member; onClose: () => void; onChanged: () => void }) {
  const [data, setData] = useState<any>(null);
  const [missing, setMissing] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [front, setFront] = useState<string | null>(null);
  const [back, setBack] = useState<string | null>(null);
  const [revealed, setRevealed] = useState(false);
  const [deciding, setDeciding] = useState(false);

  useEffect(() => {
    let alive = true;
    const urls: string[] = [];
    (async () => {
      try {
        const r = await authedFetch(`/api/admin/staff/${member.id}/profile`);
        if (!alive) return;
        setData(r.profile);
        setMissing(r.missing || []);
      } catch (e: any) {
        if (alive) setError(e.message);
      }
    })();
    return () => {
      alive = false;
      urls.forEach((u) => URL.revokeObjectURL(u));
    };
  }, [member.id]);

  // The pictures are fetched only when the DG asks to see them (each reading is traced).
  const reveal = async () => {
    setRevealed(true);
    const idToken = await auth.currentUser?.getIdToken();
    for (const side of ["front", "back"] as const) {
      if (side === "front" ? !data?.hasIdFront : !data?.hasIdBack) continue;
      const response = await fetch(`/api/staff/profile/id-scan?uid=${member.id}&side=${side}`, { headers: { Authorization: `Bearer ${idToken}` }, cache: "no-store" });
      if (!response.ok) continue;
      const url = URL.createObjectURL(await response.blob());
      side === "front" ? setFront(url) : setBack(url);
    }
  };

  const row = (k: string, v?: string) => (
    <div className="flex justify-between gap-4 py-2 border-b border-line/60 text-sm"><span className="text-ink-soft">{k}</span><span className="font-semibold text-ink text-right">{v || "—"}</span></div>
  );

  return (
    <div className="fixed inset-0 z-[80] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={`Dossier de ${member.name}`}>
      <div className="bg-surface border border-line rounded-2xl w-full max-w-xl max-h-[90vh] overflow-y-auto p-6 shadow-2xl text-ink">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-4">
            {data?.photoUrl ? <img src={data.photoUrl} alt="" className="w-16 h-16 rounded-2xl object-cover border border-line" /> : <span className="w-16 h-16 rounded-2xl bg-surface-alt border border-line" />}
            <div>
              <p className="text-lg font-black">{member.name}</p>
              <p className="text-sm text-ink-soft">{member.jobTitle || ROLE_LABELS[member.role]}{member.department ? ` · ${departmentLabel(member.department)}` : ""}</p>
            </div>
          </div>
          <button onClick={onClose} aria-label="Fermer" className="w-10 h-10 rounded-lg text-ink-faint hover:text-ink">✕</button>
        </div>

        {error && <p className="mt-4 text-sm text-red-500">{error}</p>}
        {!data && !error && <p className="mt-4 text-sm text-ink-soft">Chargement…</p>}
        {data && (
          <>
            <p className="mt-4 text-xs text-ink-faint">L&apos;ouverture de ce dossier est enregistrée dans la traçabilité.</p>
            {missing.length > 0 && <p className="mt-2 text-sm text-amber-600">Il manque : {missing.join(" · ")}.</p>}
            <div className="mt-3">
              {row("Matricule", member.matricule)}
              {row("Téléphone", data.phone)}
              {row("Date de naissance", data.dateOfBirth)}
              {row("Adresse", data.address)}
              {row("Pièce d'identité", data.idType)}
              {row("Numéro de la pièce", data.idNumber)}
              {row("Expiration", data.idExpiry)}
              {row("Personne à prévenir", [data.emergencyName, data.emergencyPhone].filter(Boolean).join(" · "))}
              {row("Signature enregistrée", data.hasSignature ? "Oui" : "Non")}
            </div>
            <div className="mt-4 rounded-xl border border-line bg-surface-alt p-4 space-y-2">
              <p className="text-sm font-bold text-ink">Contrôle de la pièce d&apos;identité · {data.idStatus ? ID_STATUS_LABELS[data.idStatus as IdStatus] : "pas encore de pièce complète"}</p>
              <p className="text-xs text-ink-soft">Affichez les images, puis comparez avec ce qui est saisi ci-dessus : le <b>numéro</b> ({data.idNumber || "—"}), la <b>date de naissance</b> ({data.dateOfBirth || "—"}) et le <b>nom</b> ({member.name}). Tout doit être identique à la photo, qui doit être lisible.</p>
              {data.idNote && <p className="text-xs text-ink">Dernière remarque : {data.idNote}</p>}
              {data.idStatus && data.hasIdFront && (
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    disabled={deciding || data.idStatus === "verified"}
                    onClick={async () => {
                      setDeciding(true);
                      try {
                        const r = await authedFetch(`/api/admin/staff/${member.id}/profile`, { method: "PATCH", body: JSON.stringify({ action: "verify" }) });
                        setData(r.profile);
                        onChanged();
                      } catch (e: any) {
                        setError(e.message);
                      } finally {
                        setDeciding(false);
                      }
                    }}
                    className="px-4 min-h-[44px] rounded-xl bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm font-bold"
                  >
                    Conforme : valider la pièce
                  </button>
                  <button
                    disabled={deciding}
                    onClick={async () => {
                      const note = window.prompt("Qu'est-ce qui ne correspond pas ? (numéro, nom, date de naissance, photo illisible…) Ce message sera montré à la personne :", "");
                      if (!note || !note.trim()) return;
                      setDeciding(true);
                      try {
                        const r = await authedFetch(`/api/admin/staff/${member.id}/profile`, { method: "PATCH", body: JSON.stringify({ action: "reject", note }) });
                        setData(r.profile);
                        onChanged();
                      } catch (e: any) {
                        setError(e.message);
                      } finally {
                        setDeciding(false);
                      }
                    }}
                    className="px-4 min-h-[44px] rounded-xl border border-red-600/50 text-red-500 text-sm font-bold disabled:opacity-50"
                  >
                    Non conforme
                  </button>
                </div>
              )}
            </div>
            {(data.hasIdFront || data.hasIdBack) && (
              <div className="mt-4">
                {!revealed ? (
                  <button onClick={reveal} className={ghost}>Afficher les images de la pièce d&apos;identité</button>
                ) : (
                  <div className="grid sm:grid-cols-2 gap-3">
                    {front && <img src={front} alt="Pièce d'identité, recto" className="rounded-lg border border-line w-full" />}
                    {back && <img src={back} alt="Pièce d'identité, verso" className="rounded-lg border border-line w-full" />}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
