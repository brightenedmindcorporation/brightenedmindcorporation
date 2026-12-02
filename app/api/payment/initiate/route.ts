import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { rateLimited, tooManyRequests } from "@/lib/rateLimit";
import { isAdminConfigured, getAdminAuth, getAdminDb } from "@/lib/firebase-admin";
import { confirmPayment } from "@/lib/academy/payments";
import { isFlexPayConfigured, initiateFlexPayPayment } from "@/lib/academy/flexpay";
import { DEFAULT_FEES, clampMonths, feeFor } from "@/lib/academy/billing";
import { getFees } from "@/lib/academy/billingServer";

const OPERATOR_LABELS: Record<string, string> = { mpesa: "M-Pesa", orange: "Orange Money", airtel: "Airtel Money", afrimoney: "Afrimoney" };

/**
 * The simulated payment (no real money, instant "success") exists only for development. On the live site it would let
 * anyone mark an enrolment as paid and open or extend their access for free, so it is refused there unless the
 * administration explicitly sets ALLOW_PAYMENT_SIMULATION=1.
 */
const simulationAllowed = () => process.env.NODE_ENV !== "production" || process.env.ALLOW_PAYMENT_SIMULATION === "1";

const clean = (value: unknown, max: number) => (typeof value === "string" ? value.replace(/[\u0000-\u001f]/g, " ").trim().slice(0, max) : "");

export async function POST(request: Request) {
  if (rateLimited(request, "payment-initiate", 10, 600000)) return tooManyRequests();
  try {
    const body = await request.json().catch(() => ({}));
    const { currency, phone: rawPhone, courseName, level, method, operator: rawOperator, studyDays: clientStudyDays, months: rawMonths } = body;
    const langCode = clean(body.langCode, 20);
    if (!/^[A-Za-z0-9_-]{1,20}$/.test(langCode)) {
      return NextResponse.json({ error: "Formation invalide." }, { status: 400 });
    }

    // Who is paying: always the signed-in student, never an identity sent in the request.
    let uid = "";
    let studentName: string | null = null;
    let studentEmail: string | null = null;
    if (isAdminConfigured()) {
      const idToken = request.headers.get("authorization")?.replace(/^Bearer /, "");
      if (!idToken) return NextResponse.json({ error: "Connectez-vous pour payer." }, { status: 401 });
      const decoded = await getAdminAuth().verifyIdToken(idToken).catch(() => null);
      if (!decoded) return NextResponse.json({ error: "Session expirée : reconnectez-vous." }, { status: 401 });
      uid = decoded.uid;
      studentEmail = decoded.email ?? null;
      studentName = (decoded.name as string | undefined) || null;
    } else if (simulationAllowed()) {
      uid = clean(body.uid, 128); // development only
      studentName = clean(body.studentName, 120) || null;
      studentEmail = clean(body.studentEmail, 160) || null;
    } else {
      return NextResponse.json({ error: "Service de paiement indisponible." }, { status: 503 });
    }
    if (!uid) return NextResponse.json({ error: "Identité requise." }, { status: 400 });

    const flexPay = isFlexPayConfigured();
    if (!flexPay && !simulationAllowed()) {
      return NextResponse.json(
        { error: "Le paiement en ligne n'est pas encore disponible. Payez au bureau : l'administration enregistre votre paiement et met votre échéance à jour." },
        { status: 503 }
      );
    }
    // A real gateway must never run without the secret that authenticates its confirmations.
    const webhookSecret = process.env.PAYMENT_WEBHOOK_SECRET;
    if (flexPay && !webhookSecret) {
      console.error("[payment] PAYMENT_WEBHOOK_SECRET is not set: refusing to start a real payment.");
      return NextResponse.json({ error: "Configuration du paiement incomplète. Contactez l'administration." }, { status: 503 });
    }

    // The amount is never taken from the browser: it is the monthly fee of the student's plan
    // (standard or intensive) times the number of months being paid.
    const months = clampMonths(rawMonths);
    let studyDays: number = clientStudyDays === 5 ? 5 : 3;
    let fees = DEFAULT_FEES;
    if (isAdminConfigured()) {
      const enrollment = await getAdminDb().collection("enrollments").doc(`${uid}_${langCode}`).get();
      if (enrollment.exists) {
        const data = enrollment.data()!;
        if (data.status === "Rejected") return NextResponse.json({ error: "Cette inscription n'a pas été approuvée." }, { status: 403 });
        studyDays = data.studyDays === 5 ? 5 : 3;
        studentName = String(data.name || studentName || "") || null;
      }
      fees = await getFees();
    }
    const amount = feeFor(studyDays, fees) * months;
    const phone = clean(rawPhone, 25);

    // Unguessable: the status page is public and only the person who started the payment knows this reference.
    const reference = `BM-${Date.now()}-${randomBytes(5).toString("hex")}`;

    if (isAdminConfigured()) {
      const adminDb = getAdminDb();
      await adminDb.collection("payments").doc(reference).set({
        uid,
        langCode,
        level: typeof level === "number" && level >= 1 && level <= 3 ? level : 1,
        studentName,
        amount,
        months,
        currency: "USD",
        phone: phone || null,
        // How the student paid (shown on the receipt and in the journal).
        method: method === "card" ? "card" : "mobile",
        operator: method === "card" ? "Carte / banque" : OPERATOR_LABELS[String(rawOperator)] ?? null,
        status: "pending",
        // No real gateway: the payment is only simulated (development), so it must never count as money received.
        ...(flexPay ? {} : { simulated: true }),
        createdAt: new Date(),
      });
    }

    if (flexPay) {
      // Real gateway: confirmation is asynchronous (the customer approves
      // a USSD prompt on their phone, or completes a card page), so this
      // only ever reports "pending" — /api/payment/webhook is what
      // actually confirms the payment once FlexPay calls back.
      const site = process.env.NEXT_PUBLIC_SITE_URL || new URL(request.url).origin;
      const callbackUrl = `${site}/api/payment/webhook?key=${encodeURIComponent(webhookSecret!)}`;
      try {
        const result = await initiateFlexPayPayment({
          reference,
          amount,
          currency: "USD",
          phone,
          description: `Paiement Formation ${clean(courseName, 80)} - ${studentName ?? ""} (${months} mois)`,
          callbackUrl,
          type: method === "card" ? "2" : "1",
        });

        if (!result.ok) {
          if (isAdminConfigured()) {
            await getAdminDb().collection("payments").doc(reference).update({ status: "failed", failedAt: new Date() });
          }
          return NextResponse.json(
            { error: result.message || "La passerelle de paiement a refusé la demande." },
            { status: 502 }
          );
        }

        return NextResponse.json({ status: "pending", reference });
      } catch (gatewayError) {
        console.error("Error calling FlexPay:", gatewayError);
        return NextResponse.json({ error: "Erreur de la passerelle de paiement. Réessayez dans un moment." }, { status: 502 });
      }
    }

    // Development only (no gateway account yet): simulate an immediate confirmation, through the same
    // Firestore/matricule path the webhook would use for a real payment.
    const confirmation = await confirmPayment(reference, {
      status: "SUCCESS",
      amount,
      currency: "USD",
      customerPhone: phone,
      customerEmail: studentEmail ?? undefined,
    });

    if (confirmation.ok) {
      return NextResponse.json({
        status: "success",
        message: "Paiement confirmé (mode simulation — FlexPay pas encore configuré)",
        reference,
      });
    }

    return NextResponse.json({
      status: "success",
      message: "Demande de paiement envoyée, en attente de validation manuelle",
      reference,
    });
  } catch (error) {
    console.error("Error initiating payment:", error);
    return NextResponse.json(
      { error: "Erreur lors de l'initialisation du paiement" },
      { status: 500 }
    );
  }
}
