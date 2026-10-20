import { Suspense } from "react";

export const metadata = { title: "Unsubscribe" };

// Public page behind every creator email's unsubscribe link. No sign-in needed.
async function Body(props: PageProps<"/u/[token]">) {
  const { token } = await props.params;
  const sp = await props.searchParams;
  const valid = /^[a-f0-9]{64}$/.test(token);
  return (
    <>
      <h1 className="text-2xl font-semibold">Unsubscribe</h1>
      {sp.done === "1" ? (
        <p className="mt-4">Done. You won&apos;t get any more emails from this brand through Meravo.</p>
      ) : sp.done === "0" || !valid ? (
        <p className="mt-4">This link isn&apos;t valid any more. If you keep getting emails, reply &ldquo;stop&rdquo; and the brand will be told.</p>
      ) : (
        <form method="post" action={`/api/email/unsubscribe/${token}`} className="mt-6">
          <p>Stop emails from this brand about creator collaborations?</p>
          <button className="primary-button mt-4">Yes, unsubscribe me</button>
        </form>
      )}
    </>
  );
}

export default function Unsubscribe(props: PageProps<"/u/[token]">) {
  return (
    <main className="mx-auto max-w-md px-6 py-20 text-center">
      <Suspense fallback={<p>Loading…</p>}>
        <Body {...props} />
      </Suspense>
    </main>
  );
}
