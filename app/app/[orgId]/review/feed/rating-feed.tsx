"use client";

import { useCallback, useEffect, useState, useTransition } from "react";
import Link from "next/link";
import { FLAGS, playerUrl, type Card, type Flag } from "@/lib/review/ratings";
import { submitRating } from "./actions";

type Meta = Record<string, { caption: string | null; creator: string | null }>;

function Player({ id, label }: { id: string; label?: string }) {
  return (
    <figure className="w-full max-w-[340px]">
      {label && <figcaption className="mb-1 text-center text-sm font-semibold">{label}</figcaption>}
      <div className="aspect-[9/16] w-full overflow-hidden rounded-2xl bg-black">
        <iframe
          key={id}
          src={playerUrl(id)}
          title="TikTok video"
          className="h-full w-full"
          allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
          allowFullScreen
        />
      </div>
    </figure>
  );
}

const Scale = ({ value, onPick, name }: { value: number | null; onPick: (n: number) => void; name: string }) => (
  <div role="radiogroup" aria-label={name} className="grid grid-cols-5 gap-2">
    {[1, 2, 3, 4, 5].map((n) => (
      <button
        key={n}
        type="button"
        role="radio"
        aria-checked={value === n}
        onClick={() => onPick(n)}
        className={`h-12 rounded-xl border text-lg font-semibold ${value === n ? "border-[var(--accent)] bg-[var(--accent)] text-white" : "border-current/20 hover:bg-current/5"}`}
      >
        {n}
      </button>
    ))}
  </div>
);

export function RatingFeed({ orgId, cards, meta }: { orgId: string; cards: Card[]; meta: Meta }) {
  const [i, setI] = useState(0);
  const [sell, setSell] = useState<number | null>(null);
  const [hook, setHook] = useState<number | null>(null);
  const [flags, setFlags] = useState<Flag[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(0);
  const [pending, start] = useTransition();
  const card = cards[i];

  const next = useCallback(() => { setI((x) => x + 1); setSell(null); setHook(null); setFlags([]); setError(null); }, []);
  const save = useCallback((input: Parameters<typeof submitRating>[1]) => {
    start(async () => {
      const res = await submitRating(orgId, input);
      if (res.error) { setError(res.error); return; }
      setSaved((n) => n + 1);
      next();
    });
  }, [orgId, next]);
  const submitScore = useCallback(() => {
    if (!card || card.kind !== "score") return;
    if (sell === null) { setError("Pick 1–5 for “Would this sell?” first."); return; }
    save({ kind: "score", tiktok_id: card.tiktok_id, would_sell: sell, hook, flags });
  }, [card, sell, hook, flags, save]);

  // Keyboard: 1–5 = would it sell, Enter = save, S = skip; on pairs: A / B / T (can't tell).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (pending || !card || e.target instanceof HTMLInputElement) return;
      const k = e.key.toLowerCase();
      if (card.kind === "score") {
        if (["1", "2", "3", "4", "5"].includes(k)) setSell(Number(k));
        else if (k === "enter") submitScore();
        else if (k === "s") next();
      } else if (k === "a" || k === "b" || k === "t") {
        save({ kind: "pair", a: card.a, b: card.b, winner: k === "t" ? "tie" : (k as "a" | "b") });
      } else if (k === "s") next();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [card, pending, submitScore, save, next]);

  if (!card) {
    return (
      <section className="mt-8 rounded-xl border border-current/15 p-6">
        <h2 className="text-lg font-semibold">{saved ? `Done: ${saved} ratings saved. Thank you!` : "Nothing to rate right now."}</h2>
        <p className="mt-1 text-sm opacity-70">Every rating sharpens the expert scores and, over time, the weekly briefs.</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <a href={`/app/${orgId}/review/feed`} className="primary-button">Rate another 20</a>
          <Link href={`/app/${orgId}/review/scores`} className="secondary-button">See expert scores</Link>
        </div>
      </section>
    );
  }

  const m = card.kind === "score" ? meta[card.tiktok_id] : null;
  return (
    <section className="mt-6" aria-live="polite">
      <div className="mb-3 flex items-center justify-between text-sm">
        <span className="tabular-nums opacity-80">{i + 1} of {cards.length}</span>
        <div className="h-1.5 w-40 rounded bg-current/10"><div className="h-1.5 rounded bg-[var(--accent)]" style={{ width: `${(i / cards.length) * 100}%` }} /></div>
      </div>

      {card.kind === "score" ? (
        <div className="flex flex-col gap-6 md:flex-row md:items-start">
          <Player id={card.tiktok_id} />
          <div className="w-full max-w-md">
            {m?.creator && <p className="text-sm opacity-80">@{m.creator}</p>}
            {m?.caption && <p className="mt-1 line-clamp-2 text-sm opacity-70">{m.caption}</p>}
            <h2 className="mt-4 text-lg font-semibold">Would this sell? <span className="text-sm font-normal opacity-70">(1 = no, 5 = definitely)</span></h2>
            <div className="mt-2"><Scale name="Would this sell" value={sell} onPick={setSell} /></div>
            <h3 className="mt-5 font-semibold">Hook strength <span className="text-sm font-normal opacity-70">(optional)</span></h3>
            <div className="mt-2"><Scale name="Hook strength" value={hook} onPick={setHook} /></div>
            <h3 className="mt-5 font-semibold">Anything wrong? <span className="text-sm font-normal opacity-70">(optional)</span></h3>
            <div className="mt-2 flex flex-wrap gap-2">
              {(Object.keys(FLAGS) as Flag[]).map((f) => (
                <button
                  key={f}
                  type="button"
                  aria-pressed={flags.includes(f)}
                  onClick={() => setFlags((xs) => (xs.includes(f) ? xs.filter((x) => x !== f) : [...xs, f]))}
                  className={`rounded-full border px-3 py-1 text-sm ${flags.includes(f) ? "border-amber-700 bg-amber-50 text-amber-900" : "border-current/20"}`}
                >
                  {FLAGS[f]}
                </button>
              ))}
            </div>
            <div className="mt-6 flex gap-3">
              <button type="button" className="primary-button flex-1 justify-center" disabled={pending} onClick={submitScore}>{pending ? "Saving…" : "Save & next"}</button>
              <button type="button" className="secondary-button" disabled={pending} onClick={next}>Skip</button>
            </div>
            <p className="mt-3 text-xs opacity-70">Keys: 1–5 to rate · Enter to save · S to skip. Views and sales are hidden so they don&apos;t sway you.</p>
          </div>
        </div>
      ) : (
        <div>
          <h2 className="text-lg font-semibold">Which would sell more?</h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            <Player id={card.a} label="A" />
            <Player id={card.b} label="B" />
          </div>
          <div className="mt-4 flex flex-wrap gap-3">
            <button type="button" className="primary-button" disabled={pending} onClick={() => save({ kind: "pair", a: card.a, b: card.b, winner: "a" })}>A sells more</button>
            <button type="button" className="primary-button" disabled={pending} onClick={() => save({ kind: "pair", a: card.a, b: card.b, winner: "b" })}>B sells more</button>
            <button type="button" className="secondary-button" disabled={pending} onClick={() => save({ kind: "pair", a: card.a, b: card.b, winner: "tie" })}>Can&apos;t tell</button>
          </div>
          <p className="mt-3 text-xs opacity-70">Keys: A, B or T (can&apos;t tell) · S to skip.</p>
        </div>
      )}
      {error && <p role="alert" className="mt-4 text-sm text-red-700">{error}</p>}
    </section>
  );
}
