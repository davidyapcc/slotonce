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

  // Read the deposit before booking, so a shop without Stripe set up never
  // leaves an unpayable hold on the slot.
  const { data: service, error: serviceError } = await supabase
    .from("services")
    .select("name, deposit_cents")
    .eq("id", parsed.data.serviceId)
    .maybeSingle();
  if (serviceError) return { error: "Couldn't complete your booking. Try again." };
  if (!service) return { error: "This shop or service is no longer available." };

  const stripe = service.deposit_cents > 0 ? getStripe() : undefined;
  if (service.deposit_cents > 0 && !stripe) {
    return { error: "Online deposits aren't available yet. Pick a service without a deposit." };
  }

  const { data: bookingId, error } = await supabase.rpc("book_slot", {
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

  if (!stripe) {
    refresh();
    return { bookingId };
  }

  // The booking is now a pending hold (35 minutes in Postgres). Send the
  // customer to Stripe to pay the deposit; the webhook confirms the booking.
  const origin = (await headers()).get("origin");
  let checkoutUrl: string | null;
  try {
    const session = await stripe.checkout.sessions.create({
      mode: "payment",
      client_reference_id: bookingId,
      customer_email: parsed.data.customerEmail,
      line_items: [
        {
          quantity: 1,
          price_data: {
            currency: "myr",
            unit_amount: service.deposit_cents,
            product_data: { name: `Deposit: ${service.name}` },
          },
        },
      ],
      // Stripe's minimum is 30 minutes. The hold lasts 35, so it outlives this.
      expires_at: Math.floor(Date.now() / 1000) + 31 * 60,
      success_url: `${origin}/s/${parsed.data.shopSlug}/booked`,
      cancel_url: `${origin}/s/${parsed.data.shopSlug}`,
    });
    checkoutUrl = session.url;
  } catch (e) {
    console.error("Stripe Checkout failed", { bookingId, message: e instanceof Error ? e.message : e });
    checkoutUrl = null;
  }

  if (!checkoutUrl) {
    return { error: "Couldn't start the deposit payment. Your slot is held for 35 minutes; try again shortly." };
  }
  // redirect() throws, so it stays outside the try/catch above.
  redirect(checkoutUrl);
}
