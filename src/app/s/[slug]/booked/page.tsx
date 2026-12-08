import Link from "next/link";
import { Suspense } from "react";

// Stripe sends the customer here after paying. The booking is confirmed by
// the webhook, not by this page, because a redirect can be lost or faked.
export default function BookedPage({ params }: PageProps<"/s/[slug]/booked">) {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-4 p-6">
      <h1 className="text-2xl font-semibold">Deposit received</h1>
      <p>
        Thanks! Your booking is confirmed as soon as Stripe tells us the payment went through, usually within a
        few seconds. Stripe emails your receipt.
      </p>
      <Suspense>
        <BackLink params={params} />
      </Suspense>
    </main>
  );
}

async function BackLink({ params }: { params: PageProps<"/s/[slug]/booked">["params"] }) {
  const { slug } = await params;
  return (
    <Link href={`/s/${slug}`} className="underline">
      Back to the shop
    </Link>
  );
}
