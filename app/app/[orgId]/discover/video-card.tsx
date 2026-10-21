"use client";

import { useState } from "react";

/** A public TikTok video: cover first, TikTok's official player only after a click (keeps the page light). */
export function TikTokPlayer({ tiktokId, cover, title }: { tiktokId: string; cover: string | null; title: string }) {
  const [play, setPlay] = useState(false);
  const [coverOk, setCoverOk] = useState(Boolean(cover));
  if (play) {
    return (
      <iframe
        src={`https://www.tiktok.com/player/v1/${tiktokId}?autoplay=1&loop=1&music_info=0&description=0&rel=0`}
        title={title} className="h-full w-full" allow="autoplay; encrypted-media; fullscreen; picture-in-picture" allowFullScreen />
    );
  }
  return (
    <button type="button" onClick={() => setPlay(true)} className="relative h-full w-full" aria-label={`Play: ${title}`}>
      {coverOk && cover ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={cover} alt="" className="h-full w-full object-cover" referrerPolicy="no-referrer" onError={() => setCoverOk(false)} />
      ) : (
        <span className="flex h-full w-full items-center justify-center p-4 text-center text-xs text-white/80">{title}</span>
      )}
      <span className="absolute inset-0 flex items-center justify-center">
        <span className="rounded-full bg-black/60 px-4 py-2 text-sm font-semibold text-white">▶ Play</span>
      </span>
    </button>
  );
}
