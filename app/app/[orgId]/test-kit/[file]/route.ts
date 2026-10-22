import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { KIT_FILES, type KitFile } from "@/lib/testkit/kit";
import { buildKitFile } from "@/lib/testkit/load";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Platform admins only: downloads a TEST file (made-up sales on the brand's real public videos / products).
export async function GET(_req: Request, ctx: { params: Promise<{ orgId: string; file: string }> }) {
  const { orgId, file } = await ctx.params;
  if (!UUID.test(orgId) || !(file in KIT_FILES)) return new NextResponse("Not found", { status: 404 });
  const supabase = await createClient();
  const [{ data: admin }, { data: org }] = await Promise.all([
    supabase.rpc("is_platform_admin"),
    supabase.from("organizations").select("is_demo").eq("id", orgId).maybeSingle(),
  ]);
  if (!admin || !org) return new NextResponse("Not found", { status: 404 });
  if (org.is_demo) return new NextResponse("The demo brand already has sample data.", { status: 400 });
  const out = await buildKitFile(supabase, orgId, file as KitFile);
  if ("error" in out) return new NextResponse(out.error, { status: 400, headers: { "content-type": "text/plain; charset=utf-8" } });
  return new NextResponse(out.text, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="${KIT_FILES[file as KitFile].file}"`,
      "cache-control": "no-store",
    },
  });
}
