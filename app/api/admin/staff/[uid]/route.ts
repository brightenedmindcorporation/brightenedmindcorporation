import { NextResponse } from "next/server";
import { Resend } from "resend";
import { mailFrom } from "@/lib/mailFrom";
import { isAdminConfigured, getAdminAuth, getAdminDb } from "@/lib/firebase-admin";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { getStaffCaller } from "@/lib/staffAuth";
import { logTrail } from "@/lib/auditTrail";
import { ROLE_LABELS, departmentLabel, isAssignableRole, isDepartment } from "@/lib/roles";
import { sendWithText } from "@/lib/mailText";
import { cleanJobTitle } from "@/lib/jobTitles";

export const dynamic = "force-dynamic";

const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || "https://bmcorporation-cd.com";

const fail = (error: any) =>
  NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });

/** Changes a staff account: name, role, department, active/disabled, or re-sends the invite (DG only). */
export async function PATCH(request: Request, { params }: { params: Promise<{ uid: string }> }) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const dg = await getStaffCaller(bearer(request), "team.manage");
    const { uid } = await params;
    const body = await request.json();

    const ref = getAdminDb().collection("staff").doc(uid);
    const snap = await ref.get();
    if (!snap.exists) return NextResponse.json({ error: "Compte introuvable." }, { status: 404 });
    const member = snap.data()!;

    if (body.resendInvite) {
      const inviteLink = await getAdminAuth().generatePasswordResetLink(member.email, { url: `${SITE_URL}/admin` });
      let emailSent = false;
      if (process.env.RESEND_API_KEY) {
        const { error } = await sendWithText(new Resend(process.env.RESEND_API_KEY), {
          from: mailFrom("Brightened Mind Corporation"),
          to: member.email,
          subject: "Votre accès BM Corporation",
          html: `<div style="font-family: sans-serif; padding: 24px; max-width: 560px; margin: 0 auto;"><p>Bonjour ${member.name},</p><p>Voici votre lien pour définir (ou redéfinir) votre mot de passe :</p><p><a href="${inviteLink}" style="background:#7a1f2b;color:#fff;padding:14px 26px;border-radius:10px;text-decoration:none;font-weight:bold;">Définir mon mot de passe</a></p><p>Connexion : <a href="${SITE_URL}/admin">${SITE_URL}/admin</a></p></div>`,
        });
        emailSent = !error;
      }
      await logTrail(dg, { action: "staff.invite", summary: `A renvoyé l'invitation à ${member.name}`, department: member.department ?? null, target: { type: "staff", id: uid, label: member.name } });
      return NextResponse.json({ status: "success", emailSent, inviteLink: emailSent ? undefined : inviteLink });
    }

    const update: Record<string, unknown> = {};
    const changes: string[] = [];
    if (typeof body.name === "string" && body.name.trim()) {
      update.name = body.name.trim().slice(0, 80);
      changes.push(`nom → ${update.name}`);
    }
    if (typeof body.jobTitle === "string") {
      update.jobTitle = cleanJobTitle(body.jobTitle);
      changes.push(update.jobTitle ? `poste → ${update.jobTitle}` : "poste retiré");
    }
    if (body.role !== undefined || body.department !== undefined) {
      const role = body.role !== undefined ? body.role : member.role;
      if (!isAssignableRole(role)) return NextResponse.json({ error: "Rôle invalide." }, { status: 400 });
      const needsDepartment = role === "director" || role === "agent";
      const department = needsDepartment ? (body.department !== undefined ? body.department : member.department) : null;
      if (needsDepartment && !isDepartment(department)) return NextResponse.json({ error: "Choisissez le département." }, { status: 400 });
      if (role === "general" && member.active !== false) {
        const others = await getAdminDb().collection("staff").where("role", "==", "general").where("active", "==", true).get();
        if (others.docs.some((d) => d.id !== uid)) return NextResponse.json({ error: "Il y a déjà un Directeur Général actif." }, { status: 409 });
      }
      if (role === "director" && member.active !== false) {
        const others = await getAdminDb().collection("staff").where("role", "==", "director").where("department", "==", department).where("active", "==", true).get();
        if (others.docs.some((d) => d.id !== uid)) {
          return NextResponse.json({ error: `${departmentLabel(department)} a déjà un directeur actif.` }, { status: 409 });
        }
      }
      update.role = role;
      update.department = department;
      changes.push(`${ROLE_LABELS[role as keyof typeof ROLE_LABELS]}${department ? ` · ${departmentLabel(department)}` : ""}`);
    }
    if (typeof body.active === "boolean") {
      if (body.active && member.role === "general") {
        const others = await getAdminDb().collection("staff").where("role", "==", "general").where("active", "==", true).get();
        if (others.docs.some((d) => d.id !== uid)) return NextResponse.json({ error: "Il y a déjà un Directeur Général actif. Désactivez-le d'abord." }, { status: 409 });
      }
      if (body.active && member.role === "director") {
        const others = await getAdminDb().collection("staff").where("role", "==", "director").where("department", "==", member.department).where("active", "==", true).get();
        if (others.docs.some((d) => d.id !== uid)) {
          return NextResponse.json({ error: `${departmentLabel(member.department)} a déjà un directeur actif.` }, { status: 409 });
        }
      }
      update.active = body.active;
      // A deactivated account can no longer sign in at all.
      if (!member.linked) await getAdminAuth().updateUser(uid, { disabled: !body.active });
      changes.push(body.active ? "réactivé" : "désactivé");
    }
    if (typeof update.name === "string" && !member.linked) await getAdminAuth().updateUser(uid, { displayName: update.name });
    if (Object.keys(update).length === 0) return NextResponse.json({ error: "Rien à modifier." }, { status: 400 });

    await ref.update(update);
    await logTrail(dg, {
      action: "staff.update",
      summary: `A modifié le compte de ${member.name} : ${changes.join(", ")}`,
      department: (update.department as any) ?? member.department ?? null,
      target: { type: "staff", id: uid, label: member.name },
    });
    return NextResponse.json({ status: "success" });
  } catch (error) {
    return fail(error);
  }
}

/**
 * Removes the staff account for good. Their past actions stay in the trail
 * (it is never rewritten), so deleting an account never hides what it did.
 */
export async function DELETE(request: Request, { params }: { params: Promise<{ uid: string }> }) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const dg = await getStaffCaller(bearer(request), "team.manage");
    const { uid } = await params;
    const ref = getAdminDb().collection("staff").doc(uid);
    const snap = await ref.get();
    if (!snap.exists) return NextResponse.json({ error: "Compte introuvable." }, { status: 404 });
    const member = snap.data()!;
    await ref.delete();
    // A role added to an existing account (teacher, student): only the team role goes, never their sign-in.
    if (!member.linked) {
      try {
        await getAdminAuth().deleteUser(uid);
      } catch (error) {
        console.error("Staff auth user delete failed (non-fatal):", error);
      }
    }
    await logTrail(dg, { action: "staff.delete", summary: `A supprimé le compte de ${member.name}`, department: member.department ?? null, target: { type: "staff", id: uid, label: member.name } });
    return NextResponse.json({ status: "success" });
  } catch (error) {
    return fail(error);
  }
}
