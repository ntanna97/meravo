import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { exportFile, type ChangeItem, type Platform } from "@/lib/agency/changes";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The bulk-import file for an APPROVED change set. Reads through the person's own locks; the database refuses to
// record an export for anything that isn't approved, and without that record no file is sent.
export async function GET(_: Request, { params }: { params: Promise<{ orgId: string; setId: string }> }) {
  const { orgId, setId } = await params;
  if (!UUID.test(orgId) || !UUID.test(setId)) return new NextResponse("Not found", { status: 404 });
  const supabase = await createClient();
  const { data: set } = await supabase.from("change_sets").select("platform, title, items").eq("org_id", orgId).eq("id", setId).maybeSingle();
  if (!set) return new NextResponse("Not found", { status: 404 });
  const { error } = await supabase.from("change_set_events").insert({ org_id: orgId, set_id: setId, kind: "exported" });
  if (error) return new NextResponse("This change set isn't approved, so there is no file yet.", { status: 409 });
  const file = exportFile(set.platform as Platform, set.title, set.items as ChangeItem[]);
  return new NextResponse(file.csv, { headers: { "content-type": "text/csv; charset=utf-8", "content-disposition": `attachment; filename="${file.filename}"`, "cache-control": "no-store" } });
}
