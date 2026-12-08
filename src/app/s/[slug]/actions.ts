"use server";

import { refresh } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { bookSlotSchema, toFieldErrors, type FormState } from "@/lib/validation";

export type BookingFormState = FormState & {
  bookingId?: string;
};

export async function bookSlot(_prev: BookingFormState, formData: FormData): Promise<BookingFormState> {
  const parsed = bookSlotSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return toFieldErrors(parsed.error);

  const supabase = await createClient();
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

  refresh();
  return { bookingId: data };
}
