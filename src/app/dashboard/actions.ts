"use server";

import { refresh } from "next/cache";
import { createClient } from "@/lib/supabase/server";
import { createShopSchema, toFieldErrors, type FormState } from "@/lib/validation";

export async function createShop(_prev: FormState, formData: FormData): Promise<FormState> {
  const parsed = createShopSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return toFieldErrors(parsed.error);

  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims) return { error: "Your session has expired. Sign in again." };

  // create_shop() makes the shop and the owner membership in one transaction.
  const { error } = await supabase.rpc("create_shop", {
    p_name: parsed.data.name,
    p_slug: parsed.data.slug,
    p_timezone: parsed.data.timezone,
  });

  if (error) {
    if (error.code === "23505") return { fieldErrors: { slug: ["That link is taken. Try another."] } };
    if (error.code === "22023") return { fieldErrors: { timezone: ["Pick a valid time zone."] } };
    return { error: "Couldn't create the shop. Try again." };
  }

  refresh();
  return {};
}
