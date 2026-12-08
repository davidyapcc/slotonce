"use client";

import { useActionState, useState } from "react";
import { createShop } from "./actions";
import { toSlug } from "@/lib/slug";
import type { FormState } from "@/lib/validation";

export function CreateShopForm() {
  const [state, action, pending] = useActionState<FormState, FormData>(createShop, {});
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugEdited, setSlugEdited] = useState(false);

  return (
    <form action={action} className="flex flex-col gap-3 rounded border p-4">
      <h2 className="font-semibold">Create a shop</h2>

      <label className="flex flex-col gap-1 text-sm">
        Shop name
        <input
          name="name"
          required
          value={name}
          onChange={(e) => {
            setName(e.target.value);
            if (!slugEdited) setSlug(toSlug(e.target.value));
          }}
          className="rounded border px-3 py-2"
        />
        <FieldError messages={state.fieldErrors?.name} />
      </label>

      <label className="flex flex-col gap-1 text-sm">
        Booking link
        <span className="flex items-center gap-1">
          <span className="text-neutral-500">/s/</span>
          <input
            name="slug"
            required
            value={slug}
            onChange={(e) => {
              setSlug(e.target.value);
              setSlugEdited(true);
            }}
            className="flex-1 rounded border px-3 py-2"
          />
        </span>
        <FieldError messages={state.fieldErrors?.slug} />
      </label>

      <input type="hidden" name="timezone" value="Asia/Kuala_Lumpur" />

      {state.error && (
        <p role="alert" className="text-sm text-red-600">
          {state.error}
        </p>
      )}

      <button type="submit" disabled={pending} className="self-start rounded bg-foreground px-4 py-2 text-background disabled:opacity-60">
        {pending ? "Creating…" : "Create shop"}
      </button>
    </form>
  );
}

function FieldError({ messages }: { messages?: string[] }) {
  if (!messages?.length) return null;
  return <span className="text-red-600">{messages[0]}</span>;
}
