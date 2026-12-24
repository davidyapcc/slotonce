"use client";

import Link from "next/link";
import { useActionState } from "react";
import { bookSlot, type BookingFormState } from "./actions";

type BookingFormProps = {
  shopSlug: string;
  serviceId: string;
  serviceName: string;
  staffId: string;
  staffName: string;
  startsAt: string;
  formattedDate: string;
  formattedTime: string;
  formattedPrice: string;
  formattedDeposit?: string;
};

export function BookingForm({
  shopSlug,
  serviceId,
  serviceName,
  staffId,
  staffName,
  startsAt,
  formattedDate,
  formattedTime,
  formattedPrice,
  formattedDeposit,
}: BookingFormProps) {
  const [state, action, pending] = useActionState<BookingFormState, FormData>(bookSlot, {});

  if (state.bookingId) {
    return (
      <div role="status" className="rounded border border-green-300 bg-green-50 p-4 text-sm text-green-900">
        <p className="font-medium">
          Booked: {serviceName} with {staffName} on {formattedDate} at {formattedTime}.
        </p>
        <p className="mt-2">
          <Link href={`/s/${shopSlug}`} className="underline">
            Book another slot
          </Link>
        </p>
      </div>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-3 rounded border p-4">
      <p className="text-sm text-neutral-600">
        {serviceName} ({formattedPrice}) with {staffName} on {formattedDate} at {formattedTime}
      </p>

      {formattedDeposit && (
        <p className="text-sm text-neutral-600">
          A {formattedDeposit} deposit holds this slot for 35 minutes while you complete payment.
        </p>
      )}

      <input type="hidden" name="shopSlug" value={shopSlug} />
      <input type="hidden" name="serviceId" value={serviceId} />
      <input type="hidden" name="staffId" value={staffId} />
      <input type="hidden" name="startsAt" value={startsAt} />

      <label className="flex flex-col gap-1 text-sm">
        Name
        <input name="customerName" type="text" required autoComplete="name" className="rounded border px-3 py-2" />
        <FieldError messages={state.fieldErrors?.customerName} />
      </label>

      <label className="flex flex-col gap-1 text-sm">
        Email
        <input name="customerEmail" type="email" required autoComplete="email" className="rounded border px-3 py-2" />
        <FieldError messages={state.fieldErrors?.customerEmail} />
      </label>

      {state.error && (
        <p role="alert" className="text-sm text-red-600">
          {state.error}
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="self-start rounded bg-foreground px-4 py-2 text-background disabled:opacity-60"
      >
        {pending
          ? formattedDeposit
            ? "Redirecting…"
            : "Booking…"
          : formattedDeposit
            ? `Pay ${formattedDeposit} deposit`
            : "Confirm booking"}
      </button>
    </form>
  );
}

function FieldError({ messages }: { messages?: string[] }) {
  if (!messages?.length) return null;
  return <span className="text-red-600">{messages[0]}</span>;
}
