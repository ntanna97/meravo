import { NextResponse, type NextRequest } from "next/server";
import { tasks } from "@trigger.dev/sdk";
import { verifyWebhook } from "@/lib/email/email";
import type { emailEvent } from "@/src/trigger/send-email";

// Resend webhook: verify the signature, then hand the event to the kitchen. No other work here.
export async function POST(request: NextRequest) {
  const body = await request.text();
  const ok = verifyWebhook(process.env.RESEND_WEBHOOK_SECRET ?? "", {
    id: request.headers.get("svix-id"), timestamp: request.headers.get("svix-timestamp"), signature: request.headers.get("svix-signature"),
  }, body);
  if (!ok) return NextResponse.json({ error: "bad signature" }, { status: 401 });
  let event: { type?: string; data?: Record<string, unknown> };
  try { event = JSON.parse(body); } catch { return NextResponse.json({ error: "bad body" }, { status: 400 }); }
  if (!event?.type || !["email.received", "email.delivered", "email.bounced", "email.complained"].includes(event.type))
    return NextResponse.json({ ignored: true });
  await tasks.trigger<typeof emailEvent>("email-event", { event: event as never }, { idempotencyKey: `resend-${request.headers.get("svix-id")}` });
  return NextResponse.json({ ok: true });
}
