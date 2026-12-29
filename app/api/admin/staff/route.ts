import { NextResponse } from "next/server";
import { Resend } from "resend";
import { mailFrom } from "@/lib/mailFrom";
import { isAdminConfigured, getAdminAuth, getAdminDb } from "@/lib/firebase-admin";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { getStaffCaller } from "@/lib/staffAuth";
import { logTrail } from "@/lib/auditTrail";
import { ROLE_LABELS, departmentLabel, isAssignableRole, isDepartment } from "@/lib/roles";
import { ADMIN_EMAIL } from "@/lib/teacherAuth";
import { cleanJobTitle } from "@/lib/jobTitles";
import { ensureStaffMatricule } from "@/lib/matriculeServer";
import { syncIdStatus } from "@/lib/staffProfileServer";
import { sendWithText } from "@/lib/mailText";

export const dynamic = "force-dynamic";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://bmcorporation-cd.com";

const fail = (error: any) =>
  NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });

/** Lists the staff accounts (DG only). */
export async function GET(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    await getStaffCaller(bearer(request), "team.manage");
    const snap = await getAdminDb().collection("staff").get();
    const profiles = new Map((await getAdminDb().collection("staffProfiles").get()).docs.map((p) => [p.id, p.data()]));
    // Accounts created before matricules existed get theirs now, oldest first.
    const missing = snap.docs.filter((d) => !d.data().matricule).sort((a, b) => String(a.data().createdAt).localeCompare(String(b.data().createdAt)));
    const given = new Map<string, string>();
    for (const d of missing) {
      const m = await ensureStaffMatricule(d.id);
      if (m) given.set(d.id, m);
    }
    // Files completed before the identity control existed are put under control now.
    for (const d of snap.docs) {
      const prof = profiles.get(d.id);
      if (prof?.hasIdFront && !prof.idStatus) {
        await syncIdStatus(d.id);
        prof.idStatus = (await getAdminDb().collection("staffProfiles").doc(d.id).get()).data()?.idStatus;
      }
    }
    const staff = snap.docs.map((d) => ({ id: d.id, ...d.data(), idStatus: profiles.get(d.id)?.idStatus || "", matricule: d.data().matricule || given.get(d.id) || "", photoUrl: profiles.get(d.id)?.photoUrl || "", phone: profiles.get(d.id)?.phone || "", profileComplete: Boolean(profiles.get(d.id)?.complete) }));
    return NextResponse.json({ staff });
  } catch (error) {
    return fail(error);
  }
}

/**
 * Creates a staff account (director, agent or auditor): a Firebase Auth user
 * with a random password nobody knows, the `staff/{uid}` profile, and an
 * e-mail with a one-time link to choose their own password.
 */
export async function POST(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const dg = await getStaffCaller(bearer(request), "team.create");

    const { name, email, role, department, linkExisting, jobTitle } = await request.json();
    // The Directeur Général creates the team below them; only the administration appoints a Directeur Général.
    if (role === "general" && dg.role !== "dg") return NextResponse.json({ error: "Seule l'administration peut nommer un Directeur Général." }, { status: 403 });
    const cleanName = String(name || "").trim().slice(0, 80);
    const cleanEmail = String(email || "").trim().toLowerCase();
    if (!cleanName || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return NextResponse.json({ error: "Nom et e-mail valides requis." }, { status: 400 });
    }
    if (!isAssignableRole(role)) return NextResponse.json({ error: "Rôle invalide." }, { status: 400 });
    const needsDepartment = role === "director" || role === "agent";
    if (needsDepartment && !isDepartment(department)) {
      return NextResponse.json({ error: "Choisissez le département." }, { status: 400 });
    }
    const dept = needsDepartment ? department : null;

    // One Directeur Général at a time: to hand over, the previous one is deactivated first.
    if (role === "general") {
      const existing = await getAdminDb().collection("staff").where("role", "==", "general").where("active", "==", true).get();
      if (!existing.empty) {
        return NextResponse.json({ error: "Il y a déjà un Directeur Général actif. Désactivez-le d'abord pour passer le relais." }, { status: 409 });
      }
    }
    // One director per department: "chacun chapeaute un département".
    if (role === "director") {
      const existing = await getAdminDb().collection("staff").where("role", "==", "director").where("department", "==", dept).where("active", "==", true).get();
      if (!existing.empty) {
        return NextResponse.json({ error: `${departmentLabel(dept)} a déjà un directeur actif. Désactivez-le d'abord.` }, { status: 409 });
      }
    }

    const auth = getAdminAuth();
    if (cleanEmail === ADMIN_EMAIL) return NextResponse.json({ error: "Cette adresse est celle du Directeur Général : elle a déjà tous les accès." }, { status: 400 });

    // The person may already have an account here (teacher, student): the team role is then ADDED to it,
    // with the same password and without touching what they already do. The DG must confirm it.
    let user: { uid: string } | null = null;
    let linked = false;
    try {
      const existing = await auth.getUserByEmail(cleanEmail);
      const db = getAdminDb();
      if ((await db.collection("staff").doc(existing.uid).get()).exists) {
        return NextResponse.json({ error: "Cette personne fait déjà partie de l'équipe." }, { status: 409 });
      }
      const [teacher, student] = await Promise.all([db.collection("teachers").doc(existing.uid).get(), db.collection("students").doc(existing.uid).get()]);
      const kind = teacher.exists ? "professeur" : student.exists ? "étudiant" : "autre";
      if (!linkExisting) {
        return NextResponse.json({ code: "exists", kind, error: `Un compte ${kind} existe déjà avec cet e-mail.` }, { status: 409 });
      }
      user = existing;
      linked = true;
    } catch (error: any) {
      if (error?.code !== "auth/user-not-found") throw error;
    }
    if (!user) user = await auth.createUser({ email: cleanEmail, displayName: cleanName, password: crypto.randomUUID() + crypto.randomUUID() });

    await getAdminDb().collection("staff").doc(user.uid).set({
      uid: user.uid,
      name: cleanName,
      email: cleanEmail,
      role,
      department: dept,
      jobTitle: cleanJobTitle(jobTitle),
      active: true,
      // true when the role was added to an account that already existed (teacher, student): its sign-in is not ours to disable or delete.
      linked,
      createdAt: new Date().toISOString(),
      createdBy: dg.email,
    });

    const matricule = await ensureStaffMatricule(user.uid);
    const inviteLink = linked ? "" : await auth.generatePasswordResetLink(cleanEmail, { url: `${SITE_URL}/admin` });
    const where = dept ? ` — ${departmentLabel(dept)}` : "";

    let emailSent = false;
    if (process.env.RESEND_API_KEY) {
      const { error } = await sendWithText(new Resend(process.env.RESEND_API_KEY), {
        from: mailFrom("Brightened Mind Corporation"),
        to: cleanEmail,
        subject: "Votre compte BM Corporation",
        html: `
          <div style="font-family: sans-serif; padding: 24px; color: #333; max-width: 560px; margin: 0 auto;">
            <h2 style="color: #7a1f2b;">Bienvenue chez BM Corporation, ${cleanName} !</h2>
            <p>Un compte a été créé pour vous : <b>${cleanJobTitle(jobTitle) || ROLE_LABELS[role as keyof typeof ROLE_LABELS]}${where}</b>.</p>
            <p>Toutes vos actions sur la plateforme sont enregistrées (traçabilité).</p>
            ${linked ? `<p>Vous gardez <b>le même mot de passe</b> que d'habitude : ce nouveau rôle s'ajoute à votre compte existant.</p>` : `<p>Choisissez votre mot de passe personnel, ne le partagez avec personne :</p>
            <p style="margin: 28px 0;"><a href="${inviteLink}" style="background: #7a1f2b; color: #fff; padding: 14px 26px; border-radius: 10px; text-decoration: none; font-weight: bold;">Définir mon mot de passe</a></p>`}
            <p>Ensuite, connectez-vous ici : <a href="${SITE_URL}/admin">${SITE_URL}/admin</a></p>
            <p style="font-size: 12px; color: #777;">Ce lien est personnel et à usage unique. Brightened Mind Corporation</p>
          </div>`,
      });
      emailSent = !error;
      if (error) console.error("Staff invite email failed:", error);
    }

    await logTrail(dg, {
      action: "staff.create",
      summary: `${linked ? "A ajouté le rôle d'équipe à" : "A créé le compte de"} ${cleanName} (${ROLE_LABELS[role as keyof typeof ROLE_LABELS]}${where})`,
      department: dept,
      target: { type: "staff", id: user.uid, label: cleanName },
    });

    return NextResponse.json({ status: "success", uid: user.uid, matricule, linked, emailSent, inviteLink: !linked && !emailSent ? inviteLink : undefined });
  } catch (error) {
    return fail(error);
  }
}
