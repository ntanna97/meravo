import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { feedById, toExport } from "@/lib/skills/feeds";
import { sampleData } from "@/lib/skills/sample";
import { toCsv } from "@/lib/skills/csv";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The synthetic sample for one feed, in the platform's own export format. Members of the brand only.
export async function GET(_req: Request, ctx: { params: Promise<{ orgId: string; feed: string }> }) {
  const { orgId, feed: feedId } = await ctx.params;
  const feed = feedById(feedId);
  if (!UUID.test(orgId) || !feed) return new NextResponse("Not found", { status: 404 });
  const supabase = await createClient();
  const { data: org } = await supabase.from("organizations").select("id, name").eq("id", orgId).maybeSingle();
  if (!org) return new NextResponse("Not found", { status: 404 });
  const rows = sampleData(org.id, org.name)[feed.id] ?? [];
  return new NextResponse(toCsv(toExport(feed, rows)), {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="sample-${feed.id.replace(/_/g, "-")}.csv"`,
      "cache-control": "no-store",
    },
  });
}
