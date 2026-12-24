import Link from "next/link";
import { Suspense } from "react";

export default function BookedPage({ params }: { params: Promise<{ slug: string }> }) {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-4 p-6">
      <h1 className="text-2xl font-semibold">Deposit received</h1>
      <p className="text-sm text-neutral-600">
        Your booking is confirmed as soon as Stripe tells us the payment went through.
      </p>
      <Suspense fallback={null}>
        <BackToShop params={params} />
      </Suspense>
    </main>
  );
}

async function BackToShop({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  return (
    <p>
      <Link href={`/s/${slug}`} className="text-sm underline">
        Back to shop
      </Link>
    </p>
  );
}
