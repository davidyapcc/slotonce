import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { formatDate, formatPrice, formatTime, nextDates } from "@/lib/time";
import { BookingForm } from "./booking-form";

export default function ShopPage(props: PageProps<"/s/[slug]">) {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 p-6">
      <Suspense fallback={<p className="text-neutral-500">Loading…</p>}>
        <BookingFlow {...props} />
      </Suspense>
    </main>
  );
}

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

async function BookingFlow({ params, searchParams }: PageProps<"/s/[slug]">) {
  const { slug } = await params;
  const sp = await searchParams;
  const serviceId = one(sp.service);
  const date = one(sp.date);
  const staffId = one(sp.staff);
  const startsAt = one(sp.at);

  const supabase = await createClient();
  const { data: shop } = await supabase
    .from("shops")
    .select("name, timezone, services (id, name, duration_minutes, price_cents, deposit_cents), staff (id, display_name)")
    .eq("slug", slug)
    .maybeSingle();
  if (!shop) notFound();

  const service = shop.services.find((s) => s.id === serviceId);
  const href = (q: Record<string, string>) => `/s/${slug}?${new URLSearchParams(q)}`;

  return (
    <>
      <h1 className="text-3xl font-semibold">{shop.name}</h1>

      <section aria-labelledby="step-1" className="flex flex-col gap-2">
        <h2 id="step-1" className="font-semibold">1. Choose a service</h2>
        <ul className="flex flex-col gap-2">
          {shop.services.map((s) => (
            <li key={s.id}>
              <Link
                href={href({ service: s.id })}
                aria-current={s.id === serviceId ? "true" : undefined}
                className="flex justify-between rounded border p-3 aria-[current]:border-foreground aria-[current]:font-medium"
              >
                <span>
                  {s.name} · {s.duration_minutes} min
                </span>
                <span>{formatPrice(s.price_cents)}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {service && (
        <section aria-labelledby="step-2" className="flex flex-col gap-2">
          <h2 id="step-2" className="font-semibold">2. Choose a day</h2>
          <div className="flex flex-wrap gap-2">
            {nextDates(new Date(), shop.timezone, 7).map((d) => (
              <Link
                key={d}
                href={href({ service: service.id, date: d })}
                aria-current={d === date ? "true" : undefined}
                className="rounded border px-3 py-2 text-sm aria-[current]:bg-foreground aria-[current]:text-background"
              >
                {formatDate(d)}
              </Link>
            ))}
          </div>
        </section>
      )}

      {service && date && (
        <Slots slug={slug} serviceId={service.id} date={date} timeZone={shop.timezone} staff={shop.staff} href={href} />
      )}

      {service && date && staffId && startsAt && (
        <BookingForm
          key={`${staffId}-${startsAt}`}
          slug={slug}
          serviceId={service.id}
          staffId={staffId}
          startsAt={startsAt}
          summary={`${service.name} with ${shop.staff.find((s) => s.id === staffId)?.display_name ?? "your barber"}, ${formatDate(date)} at ${formatTime(startsAt, shop.timezone)}`}
        />
      )}
    </>
  );
}

async function Slots(props: {
  slug: string;
  serviceId: string;
  date: string;
  timeZone: string;
  staff: { id: string; display_name: string }[];
  href: (q: Record<string, string>) => string;
}) {
  const supabase = await createClient();
  const { data: slots, error } = await supabase.rpc("available_slots", {
    p_shop_slug: props.slug,
    p_service_id: props.serviceId,
    p_date: props.date,
  });
  if (error) throw error;

  return (
    <section aria-labelledby="step-3" className="flex flex-col gap-2">
      <h2 id="step-3" className="font-semibold">3. Choose a time</h2>
      {slots.length === 0 && <p className="text-neutral-500">No free times that day. Try another day.</p>}
      {props.staff.map((person) => {
        const theirs = slots.filter((s) => s.staff_id === person.id);
        if (!theirs.length) return null;
        return (
          <div key={person.id} className="flex flex-col gap-1">
            <h3 className="text-sm text-neutral-500">{person.display_name}</h3>
            <div className="flex flex-wrap gap-2">
              {theirs.map((s) => (
                <Link
                  key={s.starts_at}
                  href={props.href({ service: props.serviceId, date: props.date, staff: person.id, at: s.starts_at })}
                  className="rounded border px-3 py-1 text-sm"
                >
                  {formatTime(s.starts_at, props.timeZone)}
                </Link>
              ))}
            </div>
          </div>
        );
      })}
    </section>
  );
}
