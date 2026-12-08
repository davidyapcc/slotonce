import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { Suspense } from "react";
import { createClient } from "@/lib/supabase/server";
import { signOut } from "@/app/login/actions";
import { CreateShopForm } from "./create-shop-form";

export const metadata: Metadata = { title: "Your shops" };

export default function DashboardPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 p-6">
      <header className="flex items-center justify-between">
        <h1 className="text-2xl font-semibold">Your shops</h1>
        <form action={signOut}>
          <button type="submit" className="text-sm underline">
            Sign out
          </button>
        </form>
      </header>

      {/* Reads the session cookie, so it streams in behind a boundary. */}
      <Suspense fallback={<p className="text-neutral-500">Loading your shops…</p>}>
        <ShopList />
      </Suspense>

      <CreateShopForm />
    </main>
  );
}

async function ShopList() {
  const supabase = await createClient();

  const { data: claims } = await supabase.auth.getClaims();
  const userId = claims?.claims.sub;
  if (!userId) redirect("/login");

  // RLS only returns memberships for shops this user belongs to.
  const { data: memberships, error } = await supabase
    .from("memberships")
    .select("role, shops (id, name, slug, timezone)")
    .eq("user_id", userId)
    .order("created_at");

  if (error) throw error;

  if (!memberships.length) {
    return <p className="text-neutral-500">No shops yet. Create your first one below.</p>;
  }

  return (
    <ul className="flex flex-col gap-2">
      {memberships.map(({ role, shops: shop }) =>
        shop ? (
          <li key={shop.id} className="flex items-center justify-between rounded border p-3">
            <span>
              <span className="font-medium">{shop.name}</span>{" "}
              <span className="text-sm text-neutral-500">/s/{shop.slug}</span>
            </span>
            <span className="text-xs uppercase text-neutral-500">{role}</span>
          </li>
        ) : null,
      )}
    </ul>
  );
}
