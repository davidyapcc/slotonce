import { createClient } from "@supabase/supabase-js";
import { beforeAll, expect, test } from "vitest";
import type { Database } from "@/lib/supabase/database.types";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

if (!url || !key) {
  throw new Error("NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY must be set");
}

function newClient() {
  return createClient<Database>(url!, key!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

let slug: string;
let serviceId: string;
let staffId: string;
let startsAt: string;

beforeAll(async () => {
  const owner = newClient();
  const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const { data: authData, error: authError } = await owner.auth.signUp({
    email: `owner-${unique}@example.test`,
    password: "test-password-123",
  });
  if (authError || !authData.session) {
    throw authError ?? new Error("signUp returned no session");
  }

  slug = `conc-${unique}`;
  const { data: shopId, error: shopError } = await owner.rpc("create_shop", {
    p_name: "Concurrent Barber",
    p_slug: slug,
  });
  if (shopError || !shopId) {
    throw shopError ?? new Error("create_shop failed");
  }

  const { data: service, error: serviceError } = await owner
    .from("services")
    .insert({
      shop_id: shopId,
      name: "Haircut",
      duration_minutes: 30,
      price_cents: 3000,
    })
    .select("id")
    .single();
  if (serviceError || !service) {
    throw serviceError ?? new Error("insert service failed");
  }
  serviceId = service.id;

  const { data: staff, error: staffError } = await owner
    .from("staff")
    .insert({
      shop_id: shopId,
      display_name: "Ali",
    })
    .select("id")
    .single();
  if (staffError || !staff) {
    throw staffError ?? new Error("insert staff failed");
  }
  staffId = staff.id;

  const hours = Array.from({ length: 7 }, (_, weekday) => ({
    shop_id: shopId,
    weekday,
    opens_at: "09:00",
    closes_at: "18:00",
  }));
  const { error: hoursError } = await owner.from("opening_hours").insert(hours);
  if (hoursError) {
    throw hoursError;
  }

  const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const klDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(tomorrow);
  startsAt = `${klDate}T10:00:00+08:00`;
});

test("50 concurrent bookings for the same barber and slot yield 1 success and 49 SL409s", async () => {
  const results = await Promise.all(
    Array.from({ length: 50 }, (_, i) =>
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
  expect(results.filter((r) => !r.error)).toHaveLength(1);
  expect(results.filter((r) => r.error?.code === "SL409")).toHaveLength(49);
}, 30_000);
