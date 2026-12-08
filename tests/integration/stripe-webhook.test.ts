import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import Stripe from "stripe";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { POST } from "@/app/api/stripe/webhook/route";
import type { Database } from "@/lib/supabase/database.types";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!;
const WEBHOOK_SECRET = "whsec_integration_test";
const PAYMENTS_TOKEN = "local-dev-payments-token"; // matches supabase/seed.sql

function newClient() {
  return createClient<Database>(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

let owner: SupabaseClient<Database>;
let slug: string;
let serviceId: string;
let staffId: string;
let klDate: string;
let hour = 9;

beforeAll(async () => {
  owner = newClient();
  const unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const { data: auth, error: authError } = await owner.auth.signUp({
    email: `owner-${unique}@example.test`,
    password: "test-password-123",
  });
  if (authError || !auth.session) throw authError ?? new Error("signUp returned no session");

  slug = `pay-${unique}`;
  const { data: shopId, error: shopError } = await owner.rpc("create_shop", { p_name: "Deposit Barber", p_slug: slug });
  if (shopError || !shopId) throw shopError ?? new Error("create_shop failed");

  const { data: service, error: serviceError } = await owner
    .from("services")
    .insert({ shop_id: shopId, name: "Haircut + beard", duration_minutes: 45, price_cents: 4500, deposit_cents: 1000 })
    .select("id")
    .single();
  if (serviceError) throw serviceError;
  serviceId = service.id;

  const { data: staff, error: staffError } = await owner
    .from("staff")
    .insert({ shop_id: shopId, display_name: "Ali" })
    .select("id")
    .single();
  if (staffError) throw staffError;
  staffId = staff.id;

  const hours = Array.from({ length: 7 }, (_, weekday) => ({
    shop_id: shopId,
    weekday,
    opens_at: "09:00",
    closes_at: "18:00",
  }));
  const { error: hoursError } = await owner.from("opening_hours").insert(hours);
  if (hoursError) throw hoursError;

  klDate = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur" }).format(
    new Date(Date.now() + 24 * 60 * 60 * 1000),
  );
});

beforeEach(() => {
  process.env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;
  process.env.PAYMENTS_WEBHOOK_TOKEN = PAYMENTS_TOKEN;
});

/** Books the next free hour as an anonymous customer: a pending hold. */
async function newPendingBooking(): Promise<string> {
  const startsAt = `${klDate}T${String(hour++).padStart(2, "0")}:00:00+08:00`;
  const { data, error } = await newClient().rpc("book_slot", {
    p_shop_slug: slug,
    p_service_id: serviceId,
    p_staff_id: staffId,
    p_starts_at: startsAt,
    p_customer_name: "Webhook Customer",
    p_customer_email: "customer@example.test",
  });
  if (error) throw error;
  return data;
}

function completedEvent(bookingId: string, amountTotal = 1000) {
  const id = Math.random().toString(36).slice(2, 10);
  return {
    id: `evt_test_${id}`,
    object: "event",
    type: "checkout.session.completed",
    data: {
      object: {
        id: `cs_test_${id}`,
        object: "checkout.session",
        client_reference_id: bookingId,
        payment_status: "paid",
        amount_total: amountTotal,
      },
    },
  };
}

function signedRequest(event: object, secret = WEBHOOK_SECRET) {
  const payload = JSON.stringify(event);
  const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret });
  return new Request("http://localhost/api/stripe/webhook", {
    method: "POST",
    headers: { "stripe-signature": signature, "content-type": "application/json" },
    body: payload,
  });
}

async function bookingStatus(bookingId: string) {
  const { data, error } = await owner
    .from("bookings")
    .select("status, amount_paid_cents, stripe_checkout_session_id")
    .eq("id", bookingId)
    .single();
  if (error) throw error;
  return data;
}

test("rejects a payload that wasn't signed with our webhook secret", async () => {
  const bookingId = await newPendingBooking();
  const res = await POST(signedRequest(completedEvent(bookingId), "whsec_attacker"));

  expect(res.status).toBe(400);
  expect((await bookingStatus(bookingId)).status).toBe("pending");
});

test("a paid checkout confirms the booking once, and a replay changes nothing", async () => {
  const bookingId = await newPendingBooking();
  const event = completedEvent(bookingId);

  const first = await POST(signedRequest(event));
  expect(first.status).toBe(200);
  expect(await first.text()).toBe("confirmed");
  expect(await bookingStatus(bookingId)).toEqual({
    status: "confirmed",
    amount_paid_cents: 1000,
    stripe_checkout_session_id: event.data.object.id,
  });

  const replay = await POST(signedRequest(event));
  expect(replay.status).toBe(200);
  expect(await replay.text()).toBe("duplicate");
});

test("5 simultaneous deliveries of one event confirm exactly once", async () => {
  const bookingId = await newPendingBooking();
  const event = completedEvent(bookingId);

  const responses = await Promise.all(Array.from({ length: 5 }, () => POST(signedRequest(event))));
  const outcomes = await Promise.all(responses.map((r) => r.text()));

  expect(responses.every((r) => r.status === 200)).toBe(true);
  expect(outcomes.sort()).toEqual(["confirmed", "duplicate", "duplicate", "duplicate", "duplicate"]);
});

test("a wrong payments token returns 500 so Stripe retries, and the retry succeeds", async () => {
  const bookingId = await newPendingBooking();
  const event = completedEvent(bookingId);

  process.env.PAYMENTS_WEBHOOK_TOKEN = "wrong-token";
  const failed = await POST(signedRequest(event));
  expect(failed.status).toBe(500);
  expect((await bookingStatus(bookingId)).status).toBe("pending");

  process.env.PAYMENTS_WEBHOOK_TOKEN = PAYMENTS_TOKEN;
  const retry = await POST(signedRequest(event));
  expect(await retry.text()).toBe("confirmed");
});

test("an underpaid session leaves the booking pending", async () => {
  const bookingId = await newPendingBooking();
  const res = await POST(signedRequest(completedEvent(bookingId, 500)));

  expect(await res.text()).toBe("underpaid");
  expect((await bookingStatus(bookingId)).status).toBe("pending");
});

test("events we don't handle are acknowledged and ignored", async () => {
  const res = await POST(signedRequest({ id: "evt_test_other", object: "event", type: "customer.created", data: { object: {} } }));
  expect(res.status).toBe(200);
});
