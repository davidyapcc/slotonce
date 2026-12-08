import "server-only";
import Stripe from "stripe";

let client: Stripe | undefined;

/** Stripe is optional: without a key, deposit services can't be booked. */
export function getStripe(): Stripe | undefined {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return undefined;
  client ??= new Stripe(key);
  return client;
}
