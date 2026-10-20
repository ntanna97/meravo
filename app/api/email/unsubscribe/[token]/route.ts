import { NextResponse, type NextRequest } from "next/server";
import { createClient } from "@supabase/supabase-js";

// One-click unsubscribe (RFC 8058) and the button on /u/[token]. The token alone identifies one
// creator × brand; using it puts that creator on the brand's do-not-contact list. No sign-in involved.
export async function POST(request: NextRequest, context: RouteContext<"/api/email/unsubscribe/[token]">) {
  const { token } = await context.params;
  if (!/^[a-f0-9]{64}$/.test(token)) return NextResponse.json({ error: "bad link" }, { status: 400 });
  const supabase = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
  const { data, error } = await supabase.rpc("email_unsubscribe", { p_token: token });
  if (error) return NextResponse.json({ error: "try again" }, { status: 500 });
  const form = (request.headers.get("content-type") ?? "").includes("application/x-www-form-urlencoded");
  const oneClick = form && (await request.clone().text()).includes("List-Unsubscribe=One-Click");
  if (oneClick || !form) return NextResponse.json({ ok: !!data });
  return NextResponse.redirect(new URL(`/u/${token}?done=${data ? "1" : "0"}`, request.url), 303);
}
