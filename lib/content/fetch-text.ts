// Kitchen-only helpers for reading public text files (subtitles) the video scraper links to.

/** Fetch text with the Apify token when the link points at Apify storage. */
export async function fetchText(url: string): Promise<string | null> {
  try {
    const u = new URL(url);
    const headers: Record<string, string> = {};
    if (u.hostname.endsWith("apify.com")) headers.Authorization = `Bearer ${process.env.APIFY_TOKEN}`;
    const r = await fetch(u, { headers, signal: AbortSignal.timeout(15000) });
    return r.ok ? await r.text() : null;
  } catch {
    return null;
  }
}

export async function inBatches<T>(items: T[], size: number, fn: (t: T) => Promise<void>) {
  for (let i = 0; i < items.length; i += size) await Promise.all(items.slice(i, i + size).map(fn));
}
