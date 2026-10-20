// Turns a zod schema into the JSON-schema dialect Gemini's structured output accepts.
// Pure (no network) so it can be unit-tested.
import { z } from "zod";

type J = Record<string, unknown>;

function simplify(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(simplify);
  if (!node || typeof node !== "object") return node;
  const n = { ...(node as J) };
  delete n.$schema;
  delete n.additionalProperties;
  // `X | null` arrives as anyOf [X, {type: null}]: express it as X with a nullable type list.
  if (Array.isArray(n.anyOf)) {
    const parts = n.anyOf as J[];
    const nonNull = parts.filter((p) => p.type !== "null");
    if (nonNull.length === 1 && parts.length === 2) {
      const inner = simplify(nonNull[0]) as J;
      const { anyOf: _drop, ...rest } = n;
      void _drop;
      const t = inner.type;
      const out: J = { ...inner, ...rest, type: Array.isArray(t) ? [...t, "null"] : [t, "null"] };
      if (Array.isArray(inner.enum)) out.enum = [...(inner.enum as unknown[]), null];
      return out;
    }
  }
  for (const [k, v] of Object.entries(n)) n[k] = simplify(v);
  return n;
}

export function toGeminiSchema(schema: z.ZodTypeAny): J {
  return simplify(z.toJSONSchema(schema)) as J;
}
