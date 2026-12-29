import { NextResponse } from "next/server";
import { Resend } from "resend";
import { isAdminConfigured, getAdminDb } from "@/lib/firebase-admin";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { getStaffCaller } from "@/lib/staffAuth";
import { logTrail } from "@/lib/auditTrail";
import { mailFrom } from "@/lib/mailFrom";
import { sendWithText } from "@/lib/mailText";
import { LEAVE_LABELS, overlaps } from "@/lib/leave";
import { toLeave } from "@/lib/leaveServer";

export const dynamic = "force-dynamic";

const fail = (error: any) => {
  if (!(error instanceof AuthError)) console.error("Leave API error:", error);
  return NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });
};

/** Every leave request: human resources and the direction. */
export async function GET(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    await getStaffCaller(bearer(request), "hr.prepare");
    const snap = await getAdminDb().collection("leaveRequests").limit(1000).get();
    return NextResponse.json({ requests: snap.docs.map((d) => toLeave(d.id, d.data())).sort((a, b) => b.startDate.localeCompare(a.startDate)) });
  } catch (error) {
    return fail(error);
  }
}

/** The decision (director of human resources or direction): approve, or refuse with the reason, which the person receives by e-mail. */
export async function PATCH(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request), "hr.manage");
    const body = await request.json().catch(() => ({}));
    const ref = getAdminDb().collection("leaveRequests").doc(String(body.id || "x"));
    const snap = await ref.get();
    if (!snap.exists) return NextResponse.json({ error: "Demande introuvable." }, { status: 404 });
    const d = snap.data()!;
    if (d.status !== "pending") return NextResponse.json({ error: "Cette demande a déjà été traitée." }, { status: 400 });
    const approve = body.action === "approve";
    if (!approve && body.action !== "refuse") return NextResponse.json({ error: "Action inconnue." }, { status: 400 });
    const note = String(body.note ?? "").trim().slice(0, 300);
    if (!approve && !note) return NextResponse.json({ error: "Indiquez le motif du refus." }, { status: 400 });
    if (approve) {
      const others = await getAdminDb().collection("leaveRequests").where("uid", "==", d.uid).get();
      if (others.docs.some((o) => o.id !== ref.id && o.data().status === "approved" && overlaps(d.startDate, d.endDate, o.data().startDate, o.data().endDate))) {
        return NextResponse.json({ error: "Cette personne a déjà un congé accordé sur ces dates." }, { status: 409 });
      }
    }
    await ref.update({ status: approve ? "approved" : "refused", decidedByName: caller.name, decidedAt: new Date(), decisionNote: note });
    await logTrail(caller, { action: approve ? "leave.approve" : "leave.refuse", summary: `${approve ? "A accordé" : "A refusé"} le ${LEAVE_LABELS[d.type as keyof typeof LEAVE_LABELS]?.toLowerCase() || "congé"} de ${d.name} (${d.days} jour${d.days > 1 ? "s" : ""})${note ? ` — ${note}` : ""}`, department: d.department === "direction" ? null : d.department, target: { type: "leave", id: ref.id, label: d.name } });
    if (process.env.RESEND_API_KEY && d.uid) {
      try {
        const email = (await getAdminDb().collection("staff").doc(d.uid).get()).data()?.email;
        if (email) {
          await sendWithText(new Resend(process.env.RESEND_API_KEY), {
            from: mailFrom("BM Corporation"),
            to: email,
            subject: approve ? "Votre congé est accordé" : "Votre demande de congé n'a pas été accordée",
            html: `<div style="font-family:sans-serif;max-width:560px;margin:0 auto;padding:24px;color:#333"><h2 style="color:#7a1f2b">Bonjour ${String(d.name).split(" ")[0]},</h2><p>Votre demande de <b>${LEAVE_LABELS[d.type as keyof typeof LEAVE_LABELS]?.toLowerCase()}</b> du ${d.startDate.slice(8)}/${d.startDate.slice(5, 7)}/${d.startDate.slice(0, 4)} au ${d.endDate.slice(8)}/${d.endDate.slice(5, 7)}/${d.endDate.slice(0, 4)} ${approve ? "est <b>accordée</b>." : `n'a pas été accordée.<br>Motif : ${note.replace(/</g, "&lt;")}`}</p><p style="font-size:12px;color:#777">Brightened Mind Corporation · Ressources humaines</p></div>`,
          });
        }
      } catch (error) {
        console.error("Leave e-mail failed (non-fatal):", error);
      }
    }
    return NextResponse.json({ request: toLeave(ref.id, (await ref.get()).data()) });
  } catch (error) {
    return fail(error);
  }
}
