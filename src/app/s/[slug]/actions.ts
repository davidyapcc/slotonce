"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { getStripe } from "@/lib/stripe";
import { createClient } from "@/lib/supabase/server";
import { bookSlotSchema, toFieldErrors, type FormState } from "@/lib/validation";

export type BookingFormState = FormState & {
  bookingId?: string;
};

export async function bookSlot(_prev: BookingFormState, formData: FormData): Promise<BookingFormState> {
  const parsed = bookSlotSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return toFieldErrors(parsed.error);

  const supabase = await createClient();

  const { data: service } = await supabase
    .from("services")
    .select("name, deposit_cents")
    .eq("id", parsed.data.serviceId)
    .eq("active", true)
    .maybeSingle();

  const requiresDeposit = Boolean(service && service.deposit_cents > 0);
  const stripe = requiresDeposit ? getStripe() : undefined;
  if (requiresDeposit && !stripe) {
    return { error: "Online deposits are not configured yet." };
  }

  const { data, error } = await supabase.rpc("book_slot", {
    p_shop_slug: parsed.data.shopSlug,
    p_service_id: parsed.data.serviceId,
    p_staff_id: parsed.data.staffId,
    p_starts_at: parsed.data.startsAt,
    p_customer_name: parsed.data.customerName,
    p_customer_email: parsed.data.customerEmail,
  });

  if (error) {
    if (error.code === "SL409") {
      return { error: "That slot was just taken. Pick another time." };
    }
    if (error.code === "SL410") {
      return { error: "That time has already passed. Pick a later time." };
    }
    if (error.code === "SL422") {
      return { error: "That time is outside opening hours. Pick another time." };
    }
    if (error.code === "P0002") {
      return { error: "This shop or service is no longer available." };
    }
    return { error: "Couldn't complete your booking. Try again." };
  }

  if (!service || service.deposit_cents === 0 || !stripe) {
    refresh();
    return { bookingId: data };
  }

  const requestHeaders = await headers();
  const host = requestHeaders.get("host");
  const proto = requestHeaders.get("x-forwarded-proto") ?? "http";
  const origin = requestHeaders.get("origin") ?? (host ? `${proto}://${host}` : "http://localhost:3000");

  let checkoutUrl: string | null = null;
  try {
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      client_reference_id: data,
      customer_email: parsed.data.customerEmail,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "myr",
            unit_amount: service.deposit_cents,
            product_data: {
              name: `${service.name} deposit`,
            },
          },
        },
      ],
      expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
      success_url: `${origin}/s/${parsed.data.shopSlug}/booked?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${origin}/s/${parsed.data.shopSlug}`,
    });
    checkoutUrl = session.url;
  } catch {
    return { error: "Couldn't start payment checkout. Try again." };
  }

  if (!checkoutUrl) {
    return { error: "Couldn't start payment checkout. Try again." };
  }

  redirect(checkoutUrl);
}
