import { NextResponse } from "next/server";
import { isAdminConfigured, getAdminDb } from "@/lib/firebase-admin";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { getStaffCaller } from "@/lib/staffAuth";

export const dynamic = "force-dynamic";

/**
 * The personnel as human resources sees it: every account with its post, matricule, contract, file and identity state,
 * and who is on leave today. No identity number, no picture of a document, no salary: those have their own protected screens.
 */
export async function GET(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    await getStaffCaller(bearer(request), "hr.prepare");
    const db = getAdminDb();
    const today = new Date(Date.now() + 2 * 3600_000).toISOString().slice(0, 10);
    const [staffSnap, profSnap, engSnap, leaveSnap] = await Promise.all([
      db.collection("staff").get(),
      db.collection("staffProfiles").get(),
      db.collection("engagements").get(),
      db.collection("leaveRequests").where("status", "==", "approved").get(),
    ]);
    const profiles = new Map(profSnap.docs.map((d) => [d.id, d.data()]));
    const engagements = engSnap.docs.map((d) => ({ id: d.id, ...(d.data() as any) }));
    const onLeave = new Set(leaveSnap.docs.filter((d) => d.data().startDate <= today && d.data().endDate >= today).map((d) => d.data().uid));
    const rank = (s: string) => (s === "signed" ? 0 : s === "draft" ? 1 : 2);
    const engOf = (uid: string) => engagements.filter((e) => e.staffUid === uid).sort((a, b) => rank(a.status) - rank(b.status))[0];
    const eng = (e: any) => (e ? { id: e.id, status: e.status, contractType: e.contractType, startDate: e.startDate, endDate: e.endDate || "", number: e.number || "", salaryAmount: e.salaryAmount || "", salaryCurrency: e.salaryCurrency === "CDF" ? "CDF" : "USD", paymentMode: e.paymentMode || "", bankName: e.bankName || "", bankAccount: e.bankAccount || "", accountHolder: e.accountHolder || "", mobileOperator: e.mobileOperator || "", mobileNumber: e.mobileNumber || "", mobileHolder: e.mobileHolder || "", changes: Array.isArray(e.salaryHistory) ? e.salaryHistory.length : 0 } : null);
    // "Prénom Nom Postnom" is the usual order of the team list: the first word is the first name.
    const parts = (full: string) => { const w = String(full || "").trim().split(/\s+/); return { firstName: w[0] || "", lastName: (w[1] || "").toUpperCase(), middleName: w.slice(2).join(" ").toUpperCase() }; };

    const people = staffSnap.docs.map((d) => {
      const s = d.data() as any;
      const p = (profiles.get(d.id) || {}) as any;
      return { uid: d.id, name: s.name, email: s.email, role: s.role, department: s.department || "", jobTitle: s.jobTitle || "", matricule: s.matricule || "", active: s.active !== false, photoUrl: p.photoUrl || "", phone: p.phone || "", profileComplete: Boolean(p.complete), idStatus: p.idStatus || "", onLeave: onLeave.has(d.id), engagement: eng(engOf(d.id)), nameParts: parts(s.name) };
    });
    // Engagements of people who have no account yet: they are personnel too.
    const known = new Set(staffSnap.docs.map((d) => d.id));
    const withoutAccount = engagements
      .filter((e) => e.status === "signed" && (!e.staffUid || !known.has(e.staffUid)))
      .map((e) => ({ uid: "", name: `${e.lastName} ${e.middleName || ""} ${e.firstName}`.replace(/\s+/g, " ").trim(), email: e.email || "", role: "", department: e.department, jobTitle: e.jobTitle, matricule: e.employeeNo || "", active: true, photoUrl: "", phone: e.phone || "", profileComplete: false, idStatus: "", onLeave: false, engagement: eng(e), nameParts: { firstName: e.firstName || "", lastName: e.lastName || "", middleName: e.middleName || "" } }));
    return NextResponse.json({ people: [...people, ...withoutAccount].sort((a, b) => a.name.localeCompare(b.name)) });
  } catch (error: any) {
    if (!(error instanceof AuthError)) console.error("Personnel failed:", error);
    return NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });
  }
}
