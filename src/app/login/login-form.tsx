"use client";

import { useActionState, useState } from "react";
import { signIn, signUp } from "./actions";
import type { FormState } from "@/lib/validation";

export function LoginForm() {
  const [mode, setMode] = useState<"sign-in" | "sign-up">("sign-in");
  const [state, action, pending] = useActionState<FormState, FormData>(
    mode === "sign-in" ? signIn : signUp,
    {},
  );

  return (
    <form action={action} className="flex w-full max-w-sm flex-col gap-4">
      <h1 className="text-2xl font-semibold">
        {mode === "sign-in" ? "Sign in to Slotonce" : "Create your Slotonce account"}
      </h1>

      <label className="flex flex-col gap-1 text-sm">
        Email
        <input name="email" type="email" required autoComplete="email" className="rounded border px-3 py-2" />
        <FieldError messages={state.fieldErrors?.email} />
      </label>

      <label className="flex flex-col gap-1 text-sm">
        Password
        <input
          name="password"
          type="password"
          required
          minLength={8}
          autoComplete={mode === "sign-in" ? "current-password" : "new-password"}
          className="rounded border px-3 py-2"
        />
        <FieldError messages={state.fieldErrors?.password} />
      </label>

      {state.error && (
        <p role="alert" className="text-sm text-red-600">
          {state.error}
        </p>
      )}

      <button type="submit" disabled={pending} className="rounded bg-foreground px-4 py-2 text-background disabled:opacity-60">
        {pending ? "Please wait…" : mode === "sign-in" ? "Sign in" : "Create account"}
      </button>

      <button
        type="button"
        onClick={() => setMode(mode === "sign-in" ? "sign-up" : "sign-in")}
        className="text-sm underline"
      >
        {mode === "sign-in" ? "New here? Create an account" : "Already have an account? Sign in"}
      </button>
    </form>
  );
}

function FieldError({ messages }: { messages?: string[] }) {
  if (!messages?.length) return null;
  return <span className="text-red-600">{messages[0]}</span>;
}
