import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { formatDate, formatPrice, formatTime, nextDates } from "@/lib/time";
import { BookingForm } from "./booking-form";

export default function ShopBookingPage({ params, searchParams }: PageProps<"/s/[slug]">) {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-8 p-6">
      <Suspense fallback={<p className="text-neutral-500">Loading shop…</p>}>
        <ShopBooking params={params} searchParams={searchParams} />
      </Suspense>
    </main>
  );
}

async function ShopBooking({
  params,
  searchParams,
}: {
  params: PageProps<"/s/[slug]">["params"];
  searchParams: PageProps<"/s/[slug]">["searchParams"];
}) {
  const { slug } = await params;
  const sp = await searchParams;

  const serviceParam = typeof sp.service === "string" ? sp.service : undefined;
  const dateParam = typeof sp.date === "string" ? sp.date : undefined;
  const staffParam = typeof sp.staff === "string" ? sp.staff : undefined;
  const atParam = typeof sp.at === "string" ? sp.at : undefined;

  const supabase = await createClient();

  const { data: shop, error: shopError } = await supabase
    .from("shops")
    .select("id, slug, name, timezone")
    .eq("slug", slug)
    .maybeSingle();

  if (shopError) throw shopError;
  if (!shop) notFound();

  const [{ data: services, error: servicesError }, { data: staff, error: staffError }] = await Promise.all([
    supabase
      .from("services")
      .select("id, name, duration_minutes, price_cents, deposit_cents")
      .eq("shop_id", shop.id)
      .eq("active", true)
      .order("created_at"),
    supabase
      .from("staff")
      .select("id, display_name")
      .eq("shop_id", shop.id)
      .eq("active", true)
      .order("created_at"),
  ]);

  if (servicesError) throw servicesError;
  if (staffError) throw staffError;

  const selectedService = services.find((s) => s.id === serviceParam);
  const dates = nextDates(7, shop.timezone);
  const selectedDate =
    selectedService && dateParam && /^\d{4}-\d{2}-\d{2}$/.test(dateParam) ? dateParam : undefined;

  const slotsByStaff = new Map<string, string[]>();
  if (selectedService && selectedDate) {
    const { data: slots, error: slotsError } = await supabase.rpc("available_slots", {
      p_shop_slug: shop.slug,
      p_service_id: selectedService.id,
      p_date: selectedDate,
    });
    if (slotsError) throw slotsError;

    for (const slot of slots) {
      const list = slotsByStaff.get(slot.staff_id) ?? [];
      list.push(slot.starts_at);
      slotsByStaff.set(slot.staff_id, list);
    }
  }

  const selectedStaff = selectedDate && staffParam ? staff.find((st) => st.id === staffParam) : undefined;
  const selectedAt = selectedStaff && atParam ? atParam : undefined;

  return (
    <>
      <header>
        <h1 className="text-2xl font-semibold">{shop.name}</h1>
      </header>

      <section aria-labelledby="step-service" className="flex flex-col gap-3">
        <h2 id="step-service" className="text-lg font-medium">
          1. Choose a service
        </h2>
        {services.length === 0 ? (
          <p className="text-sm text-neutral-500">No services available.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            {services.map((service) => {
              const selected = service.id === selectedService?.id;
              return (
                <li key={service.id}>
                  <Link
                    href={`/s/${shop.slug}?service=${service.id}`}
                    aria-current={selected ? "true" : undefined}
                    className={`flex items-center justify-between rounded border p-3 ${
                      selected ? "border-foreground bg-neutral-100 font-medium" : "hover:border-neutral-400"
                    }`}
                  >
                    <span>
                      {service.name}{" "}
                      <span className="text-sm text-neutral-500">({service.duration_minutes} min)</span>
                    </span>
                    <span className="text-sm">{formatPrice(service.price_cents)}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {selectedService && (
        <section aria-labelledby="step-date" className="flex flex-col gap-3">
          <h2 id="step-date" className="text-lg font-medium">
            2. Choose a date
          </h2>
          <div className="flex flex-wrap gap-2">
            {dates.map((date) => {
              const selected = date === selectedDate;
              return (
                <Link
                  key={date}
                  href={`/s/${shop.slug}?service=${selectedService.id}&date=${date}`}
                  aria-current={selected ? "true" : undefined}
                  className={`rounded border px-3 py-2 text-sm ${
                    selected ? "border-foreground bg-neutral-100 font-medium" : "hover:border-neutral-400"
                  }`}
                >
                  {formatDate(date)}
                </Link>
              );
            })}
          </div>
        </section>
      )}

      {selectedService && selectedDate && (
        <section aria-labelledby="step-time" className="flex flex-col gap-4">
          <h2 id="step-time" className="text-lg font-medium">
            3. Choose a time
          </h2>
          {slotsByStaff.size === 0 ? (
            <p className="text-sm text-neutral-500">No times available on this date.</p>
          ) : (
            <div className="flex flex-col gap-4">
              {staff.map((barber) => {
                const times = slotsByStaff.get(barber.id);
                if (!times?.length) return null;
                return (
                  <div key={barber.id} role="group" aria-labelledby={`barber-${barber.id}`} className="flex flex-col gap-2">
                    <h3 id={`barber-${barber.id}`} className="text-sm font-medium">
                      {barber.display_name}
                    </h3>
                    <div className="flex flex-wrap gap-2">
                      {times.map((startsAt) => {
                        const selected = barber.id === selectedStaff?.id && startsAt === selectedAt;
                        return (
                          <Link
                            key={startsAt}
                            href={`/s/${shop.slug}?service=${selectedService.id}&date=${selectedDate}&staff=${barber.id}&at=${encodeURIComponent(startsAt)}`}
                            aria-current={selected ? "true" : undefined}
                            className={`rounded border px-3 py-1.5 text-sm ${
                              selected ? "border-foreground bg-neutral-100 font-medium" : "hover:border-neutral-400"
                            }`}
                          >
                            {formatTime(startsAt, shop.timezone)}
                          </Link>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {selectedService && selectedDate && selectedStaff && selectedAt && (
        <section aria-labelledby="step-details" className="flex flex-col gap-3">
          <h2 id="step-details" className="text-lg font-medium">
            4. Your details
          </h2>
          <BookingForm
            key={`${selectedStaff.id}-${selectedAt}`}
            shopSlug={shop.slug}
            serviceId={selectedService.id}
            serviceName={selectedService.name}
            staffId={selectedStaff.id}
            staffName={selectedStaff.display_name}
            startsAt={selectedAt}
            formattedDate={formatDate(selectedDate)}
            formattedTime={formatTime(selectedAt, shop.timezone)}
            formattedPrice={formatPrice(selectedService.price_cents)}
            formattedDeposit={
              selectedService.deposit_cents > 0 ? formatPrice(selectedService.deposit_cents) : undefined
            }
          />
        </section>
      )}
    </>
  );
}
