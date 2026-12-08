import Link from "next/link";

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-1 flex-col justify-center gap-6 p-6">
      <h1 className="text-4xl font-semibold">Slotonce</h1>
      <p className="text-lg">
        Bookings for barbers and small service shops. Every slot is booked once: the database
        guarantees it, and the tests prove it.
      </p>
      <p className="text-sm text-neutral-500">Demo project. Payments run in Stripe test mode.</p>
      <Link href="/login" className="self-start rounded bg-foreground px-4 py-2 text-background">
        Sign in or create a shop
      </Link>
    </main>
  );
}
