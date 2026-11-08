// Today's "from your ad data" items: the biggest finding of a few headline skills, only when every report the
// skill reads is the brand's own (upload, connection or built from Meravo data), never the sample.
import type { SupabaseClient } from "@supabase/supabase-js";
import { SKILLS } from "./registry";
import { loadSkillData } from "./load";
import { pickHeadlines, HEADLINE_SKILLS } from "./headline-pick.ts";

export async function skillHeadlines(supabase: SupabaseClient, org: { id: string; name: string; is_demo?: boolean | null }) {
  const skills = SKILLS.filter((s) => s.run && HEADLINE_SKILLS.includes(s.slug));
  const feeds = [...new Set(skills.flatMap((s) => s.feeds))];
  try {
    const { data, used } = await loadSkillData(supabase, org, feeds);
    const real = new Set(used.filter((u) => u.source !== "sample").map((u) => u.feed));
    return pickHeadlines(skills.filter((s) => s.feeds.every((f) => real.has(f))).map((s) => ({ slug: s.slug, skill: s.name, result: s.run!(data) })));
  } catch {
    return []; // Today never fails because of a skill.
  }
}
