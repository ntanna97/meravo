import Link from "next/link";

export default function Home() {
  return (
    <main className="flex flex-1 items-center justify-center px-6 py-24">
      <div className="max-w-xl text-center">
        <p className="text-sm font-medium uppercase tracking-[0.2em] opacity-60">
          Coming soon
        </p>
        <h1 className="mt-4 text-5xl font-semibold tracking-tight sm:text-6xl">
          Meravo
        </h1>
        <p className="mt-6 text-lg leading-relaxed opacity-80">
          Launch a product. Test how to sell it. Learn what really works.
        </p>
        <Link
          href="/login"
          className="mt-10 inline-block rounded-lg bg-foreground px-5 py-3 font-medium text-background"
        >
          Sign in
        </Link>
        <p className="mt-10 text-sm opacity-50">
          The AI growth platform for beauty brands on TikTok Shop.
        </p>
      </div>
    </main>
  );
}
