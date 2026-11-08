// Every synthetic feed for one brand, from all batches.
import type { Row } from "./types.ts";
import { synthesize } from "./synth.ts";
import { synthesizeMeasure } from "./synth-measure.ts";
import { synthesizeCreative } from "./synth-creative.ts";
import { synthesizeSearch } from "./synth-search.ts";

export function sampleData(orgId: string, orgName: string, today = new Date()): Record<string, Row[]> {
  return { ...synthesize(orgId, orgName, today), ...synthesizeMeasure(orgId, today), ...synthesizeCreative(orgId, orgName, today), ...synthesizeSearch(orgId, orgName, today) };
}
