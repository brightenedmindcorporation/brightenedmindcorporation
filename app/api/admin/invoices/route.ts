import { NextResponse } from "next/server";
import { isAdminConfigured, getAdminDb } from "@/lib/firebase-admin";
import { AuthError, bearer } from "@/lib/teacherAuth";
import { canSee, getStaffCaller } from "@/lib/staffAuth";
import { logTrail } from "@/lib/auditTrail";
import { departmentLabel, isDepartment, oversees, type Department } from "@/lib/roles";
import { uploadToCloudinary } from "@/lib/cloudinary";
import { refuseUpload } from "@/lib/uploadPolicy";
import { toInvoice } from "@/lib/invoicesServer";

export const dynamic = "force-dynamic";

const text = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);
const fail = (error: any) => {
  if (!(error instanceof AuthError)) console.error("Invoices API error:", error);
  return NextResponse.json({ error: error?.message || "Erreur serveur." }, { status: error instanceof AuthError ? error.status : error?.status || 500 });
};

/** DG and auditors read all invoices; a director their department; an agent only the ones they registered. */
export async function GET(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request), "invoices.read");
    const snap = await getAdminDb().collection("invoices").limit(2000).get();
    const invoices = snap.docs
      .filter((d) => canSee(caller, { department: d.data().department, actorUid: d.data().createdByUid }))
      .map((d) => toInvoice(d.id, d.data()))
      .sort((a, b) => b.date.localeCompare(a.date) || b.createdAt.localeCompare(a.createdAt));
    return NextResponse.json({ invoices });
  } catch (error) {
    return fail(error);
  }
}

/** Registers an invoice with its file (multipart form). The same number cannot be registered twice. */
export async function POST(request: Request) {
  try {
    if (!isAdminConfigured()) return NextResponse.json({ error: "Serveur non configuré." }, { status: 503 });
    const caller = await getStaffCaller(bearer(request), "invoices.write");
    const form = await request.formData();

    const number = text(form.get("number"), 60);
    const kind = form.get("kind") === "purchase" ? "purchase" : "sale";
    const date = text(form.get("date"), 10);
    const party = text(form.get("party"), 120);
    const amount = Math.round(Number(form.get("amount")) * 100) / 100;
    const vatRaw = text(form.get("vat"), 20);
    const vat = vatRaw === "" ? null : Math.round(Number(vatRaw) * 100) / 100;
    const currency = form.get("currency") === "CDF" ? "CDF" : "USD";
    if (!number) return NextResponse.json({ error: "Indiquez le numéro de la facture." }, { status: 400 });
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return NextResponse.json({ error: "Date invalide." }, { status: 400 });
    if (!party) return NextResponse.json({ error: kind === "sale" ? "Indiquez le client." : "Indiquez le fournisseur." }, { status: 400 });
    if (!Number.isFinite(amount) || amount <= 0 || amount > 1_000_000_000) return NextResponse.json({ error: "Montant invalide." }, { status: 400 });
    if (vat !== null && (!Number.isFinite(vat) || vat < 0 || vat > amount)) return NextResponse.json({ error: "Montant de TVA invalide." }, { status: 400 });

    const department: Department = oversees(caller.role) ? (isDepartment(form.get("department")) ? (form.get("department") as Department) : "academia") : (caller.department as Department);

    const dup = await getAdminDb().collection("invoices").where("number", "==", number).get();
    if (dup.docs.some((d) => d.data().kind === kind && !d.data().voided)) {
      return NextResponse.json({ error: "Une facture avec ce numéro est déjà enregistrée. Vérifiez qu'il ne s'agit pas d'un doublon." }, { status: 409 });
    }

    let fileUrl = "";
    let fileName = "";
    const file = form.get("file");
    if (file instanceof File && file.size > 0) {
      const refused = refuseUpload([file]);
      if (refused) return NextResponse.json({ error: refused }, { status: 400 });
      if (file.size > 10 * 1024 * 1024) return NextResponse.json({ error: "Fichier trop lourd (10 Mo maximum)." }, { status: 400 });
      const isImage = /\.(jpe?g|png|webp)$/i.test(file.name);
      fileUrl = await uploadToCloudinary(file, "bm-invoices", isImage ? "image" : "raw");
      fileName = file.name;
    }

    const doc = {
      number,
      kind,
      date,
      party,
      partyTaxId: text(form.get("partyTaxId"), 40),
      amount,
      ...(vat !== null ? { vat } : {}),
      currency,
      description: text(form.get("description"), 300),
      department,
      ledgerRef: text(form.get("ledgerRef"), 40),
      fileUrl,
      fileName,
      createdAt: new Date(),
      createdByUid: caller.uid,
      createdByName: caller.name,
      voided: false,
      auditStatus: "none",
    };
    const ref = await getAdminDb().collection("invoices").add(doc);
    await logTrail(caller, {
      action: "invoice.register",
      summary: `A enregistré la facture ${kind === "sale" ? "de vente" : "d'achat"} ${number} — ${party} (${amount} ${currency})${fileUrl ? "" : " — sans fichier"}`,
      department,
      target: { type: "invoice", id: ref.id, label: number },
      amount: { value: amount, currency },
    });
    return NextResponse.json({ invoice: toInvoice(ref.id, doc) });
  } catch (error) {
    return fail(error);
  }
}
