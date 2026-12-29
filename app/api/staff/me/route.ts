import { NextResponse } from "next/server";
import { isAdminConfigured } from "@/lib/firebase-admin";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { getStaffCaller } from "@/lib/staffAuth";
import { readProfile } from "@/lib/staffProfileServer";
import { ensureStaffMatricule } from "@/lib/matriculeServer";
import { permissionsFor } from "@/lib/roles";

export const dynamic = "force-dynamic";

/** Who the signed-in staff member is: name, role, department. 403 for anyone who is not staff. */
export async function GET(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request));
    const { pub } = await readProfile(caller.uid);
    const matricule = caller.role === "dg" ? "" : (await ensureStaffMatricule(caller.uid)) || "";
    return NextResponse.json({
      staff: { uid: caller.uid, name: caller.name, email: caller.email, role: caller.role, department: caller.department, jobTitle: caller.jobTitle, matricule, permissions: permissionsFor(caller.role, caller.department), photoUrl: pub.photoUrl || "", profileComplete: pub.complete },
    });
  } catch (error: any) {
    return NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : 500 });
  }
}
