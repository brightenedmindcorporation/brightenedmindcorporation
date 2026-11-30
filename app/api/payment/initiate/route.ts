import { NextResponse } from "next/server";
import { isAdminConfigured, getAdminDb } from "@/lib/firebase-admin";
import { confirmPayment } from "@/lib/academy/payments";
import { isFlexPayConfigured, initiateFlexPayPayment } from "@/lib/academy/flexpay";
import { DEFAULT_FEES, clampMonths, feeFor } from "@/lib/academy/billing";
import { getFees } from "@/lib/academy/billingServer";

const OPERATOR_LABELS: Record<string, string> = { mpesa: "M-Pesa", orange: "Orange Money", airtel: "Airtel Money", afrimoney: "Afrimoney" };

export async function POST(request: Request) {
  try {
    const { currency, phone, studentName, studentEmail, courseName, uid, langCode, level, method, operator: rawOperator, studyDays: clientStudyDays, months: rawMonths } =
      await request.json();

    if (!uid || !langCode) {
      return NextResponse.json({ error: "uid et langCode sont requis" }, { status: 400 });
    }

    // The amount is never taken from the browser: it is the monthly fee of the student's plan
    // (standard or intensive) times the number of months being paid.
    const months = clampMonths(rawMonths);
    let studyDays: number = clientStudyDays === 5 ? 5 : 3;
    let fees = DEFAULT_FEES;
    if (isAdminConfigured()) {
      const enrollment = await getAdminDb().collection("enrollments").doc(`${uid}_${langCode}`).get();
      if (enrollment.exists) studyDays = enrollment.data()?.studyDays === 5 ? 5 : 3;
      fees = await getFees();
    }
    const amount = feeFor(studyDays, fees) * months;

    const reference = `BM-${Date.now()}`;

    if (isAdminConfigured()) {
      const adminDb = getAdminDb();
      await adminDb.collection("payments").doc(reference).set({
        uid,
        langCode,
        level: level ?? 1,
        studentName: studentName ?? null,
        amount,
        months,
        currency: currency || "USD",
        phone: phone ?? null,
        // How the student paid (shown on the receipt and in the journal).
        method: method === "card" ? "card" : "mobile",
        operator: method === "card" ? "Carte / banque" : OPERATOR_LABELS[String(rawOperator)] ?? null,
        status: "pending",
        // No real gateway yet: the payment is only simulated, so it must never count as money received.
        ...(isFlexPayConfigured() ? {} : { simulated: true }),
        createdAt: new Date(),
      });
    }

    if (isFlexPayConfigured()) {
      // Real gateway: confirmation is asynchronous (the customer approves
      // a USSD prompt on their phone, or completes a card page), so this
      // only ever reports "pending" — /api/payment/webhook is what
      // actually confirms the payment once FlexPay calls back.
      const callbackUrl = `${new URL(request.url).origin}/api/payment/webhook`;
      try {
        const result = await initiateFlexPayPayment({
          reference,
          amount,
          currency: currency || "USD",
          phone,
          description: `Paiement Formation ${courseName} - ${studentName} (${months} mois)`,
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
      } catch (gatewayError: any) {
        console.error("Error calling FlexPay:", gatewayError);
        return NextResponse.json({ error: gatewayError.message || "Erreur de la passerelle de paiement." }, { status: 502 });
      }
    }

    // FlexPay not configured yet: simulate an immediate confirmation
    // (same Firestore/matricule path the webhook would use for a real
    // payment) so the rest of the flow stays testable while the gateway
    // account is being set up.
    const confirmation = await confirmPayment(reference, {
      status: "SUCCESS",
      amount,
      currency,
      customerPhone: phone,
      customerEmail: studentEmail,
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
