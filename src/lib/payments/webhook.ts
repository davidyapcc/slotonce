import { createClient } from "@supabase/supabase-js";
import Stripe from "stripe";
import type { Database } from "@/lib/supabase/database.types";

const WARN_OUTCOMES = new Set(["needs_refund", "underpaid", "unknown_booking"]);

export async function handleStripeWebhook(request: Request): Promise<Response> {
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  const paymentsToken = process.env.PAYMENTS_WEBHOOK_TOKEN;
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!webhookSecret || !paymentsToken || !supabaseUrl || !supabaseKey) {
    console.error("Stripe webhook is missing required environment variables.");
    return new Response("Server misconfigured", { status: 500 });
  }

  const signature = request.headers.get("stripe-signature");
  if (!signature) {
    return new Response("Missing stripe-signature header", { status: 400 });
  }

  const payload = await request.text();

  let event: Stripe.Event;
  try {
    event = Stripe.webhooks.constructEvent(payload, signature, webhookSecret);
  } catch {
    return new Response("Invalid signature", { status: 400 });
  }

  if (event.type !== "checkout.session.completed") {
    return new Response("Ignored", { status: 200 });
  }

  const session = event.data.object;
  if (session.payment_status !== "paid" || !session.client_reference_id) {
    return new Response("Ignored", { status: 200 });
  }

  const supabase = createClient<Database>(supabaseUrl, supabaseKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data, error } = await supabase.rpc("record_payment", {
    p_token: paymentsToken,
    p_event_id: event.id,
    p_event_type: event.type,
    p_booking_id: session.client_reference_id,
    p_session_id: session.id,
    p_amount_cents: session.amount_total ?? 0,
  });

  if (error) {
    console.error(`record_payment failed for event ${event.id}:`, error);
    return new Response("Failed to record payment", { status: 500 });
  }

  const outcome = data ?? "ok";
  if (WARN_OUTCOMES.has(outcome)) {
    console.warn(`record_payment returned ${outcome} for event ${event.id}`);
  }

  return new Response(outcome, { status: 200 });
}
