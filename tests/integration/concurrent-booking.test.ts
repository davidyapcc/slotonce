import { createClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import type { Database } from "@/lib/supabase/database.types";

// Talks to local Supabase (`npx supabase start`) over the real HTTP API,
// exactly like the browser does. No service-role key.
const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321";
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const ATTEMPTS = 50;

const newClient = () =>
  createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false } });

let slug: string;
let serviceId: string;
let staffId: string;
let startsAt: string;

beforeAll(async () => {
  const owner = newClient();
  const id = Date.now().toString(36);
  slug = `race-${id}`;

  const { error: signUpError } = await owner.auth.signUp({
    email: `race-${id}@example.test`,
    password: "correct-horse-battery",
  });
  if (signUpError) throw signUpError;

  const { data: shopId, error: shopError } = await owner.rpc("create_shop", { p_name: "Race Shop", p_slug: slug });
  if (shopError) throw shopError;

  const service = await owner
    .from("services")
    .insert({ shop_id: shopId, name: "Haircut", duration_minutes: 30, price_cents: 3000 })
    .select("id")
    .single();
  const staff = await owner.from("staff").insert({ shop_id: shopId, display_name: "Ali" }).select("id").single();
  const hours = await owner
    .from("opening_hours")
    .insert([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ shop_id: shopId, weekday, opens_at: "09:00", closes_at: "18:00" })));
  if (service.error || staff.error || hours.error) throw service.error ?? staff.error ?? hours.error;

  serviceId = service.data.id;
  staffId = staff.data.id;

  // Tomorrow 10:00 Kuala Lumpur time (UTC+8, no daylight saving).
  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  startsAt = `${tomorrow}T10:00:00+08:00`;
});

describe("no double booking under load", () => {
  it(`${ATTEMPTS} customers booking the same slot at once: exactly 1 succeeds`, async () => {
    const results = await Promise.all(
      Array.from({ length: ATTEMPTS }, (_, i) =>
        newClient().rpc("book_slot", {
          p_shop_slug: slug,
          p_service_id: serviceId,
          p_staff_id: staffId,
          p_starts_at: startsAt,
          p_customer_name: `Customer ${i}`,
          p_customer_email: `customer-${i}@example.test`,
        }),
      ),
    );

    const succeeded = results.filter((r) => !r.error);
    const slotTaken = results.filter((r) => r.error?.code === "SL409");

    expect(succeeded).toHaveLength(1);
    expect(slotTaken).toHaveLength(ATTEMPTS - 1);
  });
});
