import { handleStripeWebhook } from "@/lib/payments/webhook";

export async function POST(request: Request) {
  return handleStripeWebhook(request);
}
