// Saving a spreadsheet to Supabase Storage sometimes times out (504) even though the file DID save a moment later.
// So: try again after a short wait, and treat "that file already exists" as success (it's our own file from the
// first try; every path has a fresh random name). Pure and unit-tested; the screens pass in the real upload call.

type UploadResult = { error: { message?: string; statusCode?: string | number } | null };

export const isAlreadySaved = (e: UploadResult["error"]) =>
  !!e && (String(e.statusCode ?? "") === "409" || /already exists|duplicate/i.test(e.message ?? ""));

export async function uploadWithRetry(
  upload: () => Promise<UploadResult>,
  { tries = 3, waitMs = 1500, sleep = (ms: number) => new Promise((r) => setTimeout(r, ms)) } = {},
): Promise<{ ok: true; attempts: number } | { ok: false; attempts: number; message: string }> {
  let last = "";
  for (let attempt = 1; attempt <= tries; attempt++) {
    const { error } = await upload().catch((e: unknown) => ({ error: { message: e instanceof Error ? e.message : String(e) } }));
    if (!error || (attempt > 1 && isAlreadySaved(error))) return { ok: true, attempts: attempt };
    last = error.message ?? "upload failed";
    if (attempt < tries) await sleep(waitMs * attempt);
  }
  return { ok: false, attempts: tries, message: last };
}
