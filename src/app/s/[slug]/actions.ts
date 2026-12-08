"use server";

import { z } from "zod";
import { createClient } from "@/lib/supabase/server";

const bookingSchema = z.object({
  slug: z.string().min(1),
  serviceId: z.uuid(),
  staffId: z.uuid(),
  startsAt: z.iso.datetime({ offset: true }),
  name: z.string().trim().min(1, "Tell the shop your name.").max(80),
  email: z.email("Enter a valid email address."),
});

export type BookingState = { bookingId?: string; error?: string };

export async function bookSlot(_prev: BookingState, formData: FormData): Promise<BookingState> {
  const parsed = bookingSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form and try again." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("book_slot", {
    p_shop_slug: parsed.data.slug,
    p_service_id: parsed.data.serviceId,
    p_staff_id: parsed.data.staffId,
    p_starts_at: parsed.data.startsAt,
    p_customer_name: parsed.data.name,
    p_customer_email: parsed.data.email,
  });

  if (error) {
    if (error.code === "SL409") return { error: "Someone just booked that time. Please pick another." };
    if (error.code === "22023") return { error: "That time is no longer available. Please pick another." };
    return { error: "Couldn't book that slot. Try again." };
  }
  return { bookingId: data };
}
