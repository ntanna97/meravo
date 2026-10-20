import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { isProvider, UUID, type Provider } from "./model.ts";
export const STATE_COOKIE = "meravo_tiktok_state";
export const JOURNEY_COOKIE = "meravo_tiktok_journey";
export const hashState = (state: string) =>
  createHash("sha256").update(state).digest("hex");
export const newState = () => randomBytes(32).toString("base64url");
export function validState(
  received: string | null,
  expected: string | undefined,
) {
  if (
    !received ||
    !expected ||
    !/^[A-Za-z0-9_-]{43}$/.test(received) ||
    !/^[A-Za-z0-9_-]{43}$/.test(expected)
  )
    return false;
  return timingSafeEqual(Buffer.from(received), Buffer.from(expected));
}
export type Journey = { orgId: string; attempted: Provider[]; expires: number };
export function parseJourney(
  value: string | undefined,
  now = Date.now(),
): Journey | null {
  try {
    const j = JSON.parse(value ?? "null");
    if (
      !j ||
      typeof j.orgId !== "string" ||
      !UUID.test(j.orgId) ||
      !Array.isArray(j.attempted) ||
      j.attempted.length > 3 ||
      !j.attempted.every(isProvider) ||
      !Number.isFinite(j.expires) ||
      j.expires <= now ||
      j.expires > now + 30 * 60_000
    )
      return null;
    return j;
  } catch {
    return null;
  }
}
