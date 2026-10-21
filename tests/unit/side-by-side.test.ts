import assert from "node:assert/strict";
import { beatsByMoment, compareRows, framesByMoment, momentOf, parseCompareIds, parsePicks } from "../../lib/teardown/side-by-side.ts";
import { THEMES } from "../../lib/teardown/schema.ts";

assert.equal(momentOf(0, 30), "hook");
assert.equal(momentOf(2.9, 30), "hook");
assert.equal(momentOf(10, 30), "middle");
assert.equal(momentOf(26, 30), "ending");
assert.equal(momentOf(7, 9), "ending"); // short video: last third
assert.equal(momentOf(50, null), "middle");
const b = (start: number) => ({ start, end: start + 1, visual: "x", spoken: null, on_screen_text: null, sound: null });
const m = beatsByMoment([b(28), b(0), b(12), b(1.5)], 30);
assert.deepEqual(m.hook.map((x) => x.start), [0, 1.5]);
assert.deepEqual(m.middle.map((x) => x.start), [12]);
assert.deepEqual(m.ending.map((x) => x.start), [28]);
assert.equal(framesByMoment([{ at: 0.5 }, { at: 20 }], 22).ending.length, 1);

const t = THEMES[0], a = t.attrs[0];
const rows = compareRows([{ [t.key]: { [a.key]: a.kind === "bool" ? true : a.kind === "seconds" ? 1.2 : null, evidence: [] } }, {}]);
if (rows.length) { assert.equal(rows[0].values.length, 2); assert.equal(rows[0].values[1], "Not seen"); assert.ok(rows[0].differs); }
assert.deepEqual(compareRows([{}, {}]), []);

const u1 = "11111111-1111-4111-8111-111111111111", u2 = "22222222-2222-4222-8222-222222222222";
assert.deepEqual(parseCompareIds([u1, `${u2},${u1}`, "bad"]), [u1, u2]);
assert.equal(parseCompareIds(Array(6).fill(0).map((_, i) => `0000000${i}-1111-4111-8111-111111111111`)).length, 4);
const p = parsePicks([`v:${u1}`, `a:${u2}`, `V:${u1}`, "x:junk"]);
assert.deepEqual(p.videos, [u1]);
assert.deepEqual(p.ads, [u2]);
assert.equal(p.tooMany, false);
assert.ok(parsePicks([1, 2, 3, 4, 5].map((i) => `v:0000000${i}-1111-4111-8111-111111111111`)).tooMany);
console.log("ALL SIDE-BY-SIDE TESTS PASSED");
