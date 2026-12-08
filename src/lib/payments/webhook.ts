import { createClient } from "@supabase/supabase-js";
import Stripe from "stripe";
import type { Database } from "@/lib/supabase/database.types";

/**
 * Verifies a Stripe webhook and records the payment in Postgres.
 *
 * The app has no service-role key, so this calls record_payment() as the
 * anon role with a narrow capability token. That function checks the token,
 * dedupes the event id and confirms the booking in one transaction.
 *
 * Status codes tell Stripe what to do next: 2xx means "stop sending",
 * anything else means "retry later".
 */
export async function handleStripeWebhook(request: Request): Promise<Response> {
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  const paymentsToken = process.env.PAYMENTS_WEBHOOK_TOKEN;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!webhookSecret || !paymentsToken || !supabaseUrl || !publishableKey) {
    return text("Payments are not configured", 500);
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature) return text("Missing Stripe-Signature header", 400);

  // Verify the exact bytes Stripe signed. Parsing JSON first would break it.
  const payload = await request.text();
  let event: Stripe.Event;
  try {
    event = Stripe.webhooks.constructEvent(payload, signature, webhookSecret);
  } catch {
    return text("Invalid signature", 400);
  }

  if (event.type !== "checkout.session.completed") {
    // Expiry is handled by pg_cron in Postgres, so other events need no work.
    return text(`Ignored ${event.type}`, 200);
  }

  const session = event.data.object;
  const bookingId = session.client_reference_id;
  if (session.payment_status !== "paid" || !bookingId || session.amount_total == null) {
    return text("Ignored unpaid or unlinked session", 200);
  }

  const supabase = createClient<Database>(supabaseUrl, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: outcome, error } = await supabase.rpc("record_payment", {
    p_token: paymentsToken,
    p_event_id: event.id,
    p_event_type: event.type,
    p_booking_id: bookingId,
    p_session_id: session.id,
    p_amount_cents: session.amount_total,
  });

  if (error) {
    console.error("record_payment failed", { eventId: event.id, code: error.code });
    // 500 so Stripe retries. The event row was rolled back with the error,
    // so the retry is processed as a first delivery.
    return text("Could not record payment", 500);
  }

  if (outcome === "needs_refund" || outcome === "underpaid" || outcome === "unknown_booking") {
    console.warn("payment needs attention", { eventId: event.id, bookingId, outcome });
  }
  return text(outcome, 200);
}

function text(body: string, status: number) {
  return new Response(body, { status, headers: { "content-type": "text/plain" } });
}
