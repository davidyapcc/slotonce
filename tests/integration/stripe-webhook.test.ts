import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import Stripe from "stripe";
import { beforeAll, beforeEach, expect, test } from "vitest";
import { POST } from "@/app/api/stripe/webhook/route";
import type { Database } from "@/lib/supabase/database.types";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

if (!url || !key) {
  throw new Error("NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY must be set");
}

const WEBHOOK_SECRET = "whsec_test_secret_slotonce";
const PAYMENTS_TOKEN = "local-dev-payments-token";

function newClient() {
  return createClient<Database>(url!, key!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

let owner: SupabaseClient<Database>;
let slug: string;
let serviceId: string;
let staffId: string;
let klDate: string;
let unique: string;
let slotCounter = 0;
let eventCounter = 0;

function nextSlot() {
  const hour = 9 + slotCounter;
  slotCounter += 1;
  return `${klDate}T${String(hour).padStart(2, "0")}:00:00+08:00`;
}

function nextId(prefix: string) {
  eventCounter += 1;
  return `${prefix}_${unique}_${eventCounter}`;
}

async function createPendingBooking() {
  const { data, error } = await newClient().rpc("book_slot", {
    p_shop_slug: slug,
    p_service_id: serviceId,
    p_staff_id: staffId,
    p_starts_at: nextSlot(),
    p_customer_name: "Test Customer",
    p_customer_email: `customer-${eventCounter}@example.test`,
  });
  if (error || !data) {
    throw error ?? new Error("book_slot failed");
  }
  return data;
}

async function readBooking(bookingId: string) {
  const { data, error } = await owner
    .from("bookings")
    .select("status, amount_paid_cents, stripe_checkout_session_id, paid_at")
    .eq("id", bookingId)
    .single();
  if (error || !data) {
    throw error ?? new Error("readBooking failed");
  }
  return data;
}

function postSignedEvent(event: Record<string, unknown>, secret = WEBHOOK_SECRET) {
  const payload = JSON.stringify(event);
  const signature = Stripe.webhooks.generateTestHeaderString({ payload, secret });
  const request = new Request("http://localhost:3000/api/stripe/webhook", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "stripe-signature": signature,
    },
    body: payload,
  });
  return POST(request);
}

function checkoutCompletedEvent({
  eventId,
  sessionId,
  bookingId,
  amountTotal = 1000,
}: {
  eventId: string;
  sessionId: string;
  bookingId: string;
  amountTotal?: number;
}) {
  return {
    id: eventId,
    object: "event",
    api_version: "2024-06-20",
    created: Math.floor(Date.now() / 1000),
    type: "checkout.session.completed",
    data: {
      object: {
        id: sessionId,
        object: "checkout.session",
        payment_status: "paid",
        client_reference_id: bookingId,
        amount_total: amountTotal,
      },
    },
  };
}

beforeAll(async () => {
  owner = newClient();
  unique = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

  const { data: authData, error: authError } = await owner.auth.signUp({
    email: `webhook-owner-${unique}@example.test`,
    password: "test-password-123",
  });
  if (authError || !authData.session) {
    throw authError ?? new Error("signUp returned no session");
  }

  slug = `wh-${unique}`;
  const { data: shopId, error: shopError } = await owner.rpc("create_shop", {
    p_name: "Webhook Barber",
    p_slug: slug,
  });
  if (shopError || !shopId) {
    throw shopError ?? new Error("create_shop failed");
  }

  const { data: service, error: serviceError } = await owner
    .from("services")
    .insert({
      shop_id: shopId,
      name: "Haircut + beard",
      duration_minutes: 45,
      price_cents: 4500,
      deposit_cents: 1000,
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
  klDate = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kuala_Lumpur",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(tomorrow);
});

beforeEach(() => {
  process.env.STRIPE_WEBHOOK_SECRET = WEBHOOK_SECRET;
  process.env.PAYMENTS_WEBHOOK_TOKEN = PAYMENTS_TOKEN;
});

test("rejects webhook signed with wrong secret and leaves booking pending", async () => {
  const bookingId = await createPendingBooking();
  const event = checkoutCompletedEvent({
    eventId: nextId("evt"),
    sessionId: nextId("cs"),
    bookingId,
  });

  const response = await postSignedEvent(event, "whsec_wrong_secret");
  expect(response.status).toBe(400);

  const booking = await readBooking(bookingId);
  expect(booking.status).toBe("pending");
});

test("confirms booking on paid event and marks replay as duplicate", async () => {
  const bookingId = await createPendingBooking();
  const sessionId = nextId("cs");
  const event = checkoutCompletedEvent({
    eventId: nextId("evt"),
    sessionId,
    bookingId,
  });

  const first = await postSignedEvent(event);
  expect(first.status).toBe(200);
  expect(await first.text()).toBe("confirmed");

  const booking = await readBooking(bookingId);
  expect(booking.status).toBe("confirmed");
  expect(booking.amount_paid_cents).toBe(1000);
  expect(booking.stripe_checkout_session_id).toBe(sessionId);
  expect(booking.paid_at).not.toBeNull();

  const replay = await postSignedEvent(event);
  expect(replay.status).toBe(200);
  expect(await replay.text()).toBe("duplicate");
});

test("5 concurrent deliveries of the same event yield 1 confirmed and 4 duplicates", async () => {
  const bookingId = await createPendingBooking();
  const event = checkoutCompletedEvent({
    eventId: nextId("evt"),
    sessionId: nextId("cs"),
    bookingId,
  });

  const responses = await Promise.all(Array.from({ length: 5 }, () => postSignedEvent(event)));
  const bodies = await Promise.all(
    responses.map(async (r) => {
      expect(r.status).toBe(200);
      return r.text();
    }),
  );

  expect(bodies.filter((b) => b === "confirmed")).toHaveLength(1);
  expect(bodies.filter((b) => b === "duplicate")).toHaveLength(4);
});

test("wrong PAYMENTS_WEBHOOK_TOKEN returns 500 and leaves booking pending until retry succeeds", async () => {
  const bookingId = await createPendingBooking();
  const event = checkoutCompletedEvent({
    eventId: nextId("evt"),
    sessionId: nextId("cs"),
    bookingId,
  });

  process.env.PAYMENTS_WEBHOOK_TOKEN = "wrong-token";
  const failed = await postSignedEvent(event);
  expect(failed.status).toBe(500);

  const pendingBooking = await readBooking(bookingId);
  expect(pendingBooking.status).toBe("pending");

  process.env.PAYMENTS_WEBHOOK_TOKEN = PAYMENTS_TOKEN;
  const retried = await postSignedEvent(event);
  expect(retried.status).toBe(200);
  expect(await retried.text()).toBe("confirmed");

  const confirmedBooking = await readBooking(bookingId);
  expect(confirmedBooking.status).toBe("confirmed");
});

test("underpaid checkout session returns underpaid and leaves booking pending", async () => {
  const bookingId = await createPendingBooking();
  const event = checkoutCompletedEvent({
    eventId: nextId("evt"),
    sessionId: nextId("cs"),
    bookingId,
    amountTotal: 500,
  });

  const response = await postSignedEvent(event);
  expect(response.status).toBe(200);
  expect(await response.text()).toBe("underpaid");

  const booking = await readBooking(bookingId);
  expect(booking.status).toBe("pending");
});

test("ignores non-checkout events with 200", async () => {
  const event = {
    id: nextId("evt"),
    object: "event",
    api_version: "2024-06-20",
    created: Math.floor(Date.now() / 1000),
    type: "customer.created",
    data: {
      object: {
        id: nextId("cus"),
        object: "customer",
      },
    },
  };

  const response = await postSignedEvent(event);
  expect(response.status).toBe(200);
});
