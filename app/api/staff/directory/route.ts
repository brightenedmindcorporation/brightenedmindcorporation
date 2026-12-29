import { NextResponse } from "next/server";
import { isAdminConfigured, getAdminDb } from "@/lib/firebase-admin";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { getStaffCaller } from "@/lib/staffAuth";
import { oversees } from "@/lib/roles";

export const dynamic = "force-dynamic";

/** The people of my scope (DG: everybody; director/agent: my department), only what is needed to prefill a card request. */
export async function GET(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request), "cards.request");
    const db = getAdminDb();
    const [staffSnap, profSnap] = await Promise.all([db.collection("staff").get(), db.collection("staffProfiles").get()]);
    const photos = new Map(profSnap.docs.map((p) => [p.id, p.data().photoUrl || ""]));
    const people = staffSnap.docs
      .map((d) => ({ uid: d.id, ...(d.data() as any) }))
      .filter((s) => s.active !== false && s.role !== "auditor" && (oversees(caller.role) || s.department === caller.department))
      .map((s) => ({ uid: s.uid, name: s.name, jobTitle: s.jobTitle || "", department: s.department || "", matricule: s.matricule || "", photoUrl: photos.get(s.uid) || "" }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return NextResponse.json({ people });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });
  }
}
