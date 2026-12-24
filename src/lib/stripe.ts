import "server-only";
import Stripe from "stripe";

let cached: Stripe | undefined;

export function getStripe(): Stripe | undefined {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return undefined;
  cached ??= new Stripe(key);
  return cached;
}
