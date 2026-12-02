import { timingSafeEqual } from "crypto";
import { NextResponse } from "next/server";
import { rateLimited, tooManyRequests } from "@/lib/rateLimit";
import { confirmPayment } from "@/lib/academy/payments";

/** The gateway calls back on a URL that carries a secret only we and the gateway know (PAYMENT_WEBHOOK_SECRET). */
function authorized(request: Request): boolean {
  const secret = process.env.PAYMENT_WEBHOOK_SECRET;
  if (!secret) return false; // no secret configured: nobody is allowed to confirm a payment
  const given = new URL(request.url).searchParams.get("key") || "";
  const a = Buffer.from(given);
  const b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Real callback target for the payment gateway (FlexPay / CinetPay /
 * Mobile Money) — see callbackUrl in /api/payment/initiate. Looks up the
 * pending payments/{reference} doc created at initiation time and, on
 * success, persists the enrollment + matricule via confirmPayment.
 *
 * Without the secret in the URL every call is refused: before this, anyone who knew a payment reference could post
 * "SUCCESS" and get an enrolment marked as paid for free.
 */
export async function POST(request: Request) {
  if (rateLimited(request, "payment-webhook", 120, 60000)) return tooManyRequests();
  if (!authorized(request)) return NextResponse.json({ error: "Non autorisé." }, { status: 401 });
  try {
    const body = await request.json();

    const { reference, transactionId, orderNumber, status, code, amount, currency, customerPhone, customerEmail } = body;
    const paymentRef = reference || orderNumber || transactionId;
    // Only the reference and the status are logged: phone numbers and e-mail addresses stay out of the logs.
    console.log("PAYMENT WEBHOOK RECEIVED:", { reference: paymentRef, status: status ?? code });

    if (!paymentRef || typeof paymentRef !== "string") {
      return NextResponse.json({ error: "Missing reference/transactionId" }, { status: 400 });
    }

    const result = await confirmPayment(paymentRef, {
      status: status ?? code,
      transactionId,
      amount,
      currency,
      customerPhone,
      customerEmail,
    });

    if (result.ok) {
      console.log(`✅ Paiement reçu pour ${paymentRef}`);
      return NextResponse.json({ status: "success", message: "Transaction validée" }, { status: 200 });
    }

    if (result.reason === "not-found") {
      return NextResponse.json({ status: "failed", message: "Unknown payment reference" }, { status: 404 });
    }
    if (result.reason === "admin-not-configured") {
      return NextResponse.json({ status: "failed", message: "Server not configured for persistence" }, { status: 503 });
    }
    if (result.reason === "amount-mismatch") {
      return NextResponse.json({ status: "failed", message: "Amount does not match" }, { status: 400 });
    }

    console.log(`❌ Paiement échoué ou rejeté pour la transaction : ${paymentRef}`);
    return NextResponse.json({ status: "failed", message: "Payment not approved" }, { status: 400 });
  } catch (error) {
    console.error("Error processing payment webhook:", error);
    return NextResponse.json({ error: "Server error" }, { status: 500 });
  }
}
