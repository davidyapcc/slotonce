import { z } from "zod";
import { SLUG_PATTERN } from "@/lib/slug";

export const credentialsSchema = z.object({
  email: z.email("Enter a valid email address."),
  password: z.string().min(8, "Use at least 8 characters."),
});

export const createShopSchema = z.object({
  name: z.string().trim().min(1, "Give your shop a name.").max(80, "Keep the name under 80 characters."),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .regex(SLUG_PATTERN, "Use 3-40 lowercase letters, numbers or hyphens, starting and ending with a letter or number."),
  timezone: z.string().min(1).default("Asia/Kuala_Lumpur"),
});

export const bookSlotSchema = z.object({
  shopSlug: z.string().trim().min(1),
  serviceId: z.uuid("Pick a valid service."),
  staffId: z.uuid("Pick a valid barber."),
  startsAt: z.iso.datetime({ offset: true, error: "Pick a valid time." }),
  customerName: z.string().trim().min(1, "Enter your name.").max(80, "Keep your name under 80 characters."),
  customerEmail: z.email("Enter a valid email address."),
});

export type FormState = { error?: string; fieldErrors?: Record<string, string[] | undefined> };

/** Flattens a zod error into per-field messages for the form. */
export function toFieldErrors(error: z.ZodError): FormState {
  return { fieldErrors: z.flattenError(error).fieldErrors as Record<string, string[] | undefined> };
}
