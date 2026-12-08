"use client";

import { useActionState } from "react";
import { bookSlot, type BookingState } from "./actions";

type Props = { slug: string; serviceId: string; staffId: string; startsAt: string; summary: string };

export function BookingForm({ slug, serviceId, staffId, startsAt, summary }: Props) {
  const [state, action, pending] = useActionState<BookingState, FormData>(bookSlot, {});

  if (state.bookingId) {
    return (
      <p role="status" className="rounded border border-green-600 p-4">
        Booked: {summary}. See you then!
      </p>
    );
  }

  return (
    <form action={action} className="flex flex-col gap-3 rounded border p-4">
      <p className="font-medium">{summary}</p>
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="serviceId" value={serviceId} />
      <input type="hidden" name="staffId" value={staffId} />
      <input type="hidden" name="startsAt" value={startsAt} />
      <label className="flex flex-col gap-1 text-sm">
        Your name
        <input name="name" required className="rounded border px-3 py-2" />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Email
        <input name="email" type="email" required className="rounded border px-3 py-2" />
      </label>
      {state.error && (
        <p role="alert" className="text-sm text-red-600">
          {state.error}
        </p>
      )}
      <button type="submit" disabled={pending} className="self-start rounded bg-foreground px-4 py-2 text-background disabled:opacity-60">
        {pending ? "Booking…" : "Confirm booking"}
      </button>
    </form>
  );
}
