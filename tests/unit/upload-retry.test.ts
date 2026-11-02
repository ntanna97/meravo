import assert from "node:assert/strict";
import { isAlreadySaved, uploadWithRetry } from "../../lib/upload-retry.ts";

const sleep = async () => {};
const seq = (...results: ({ message?: string; statusCode?: string } | null)[]) => {
  let i = 0;
  return async () => ({ error: results[Math.min(i++, results.length - 1)] });
};

assert.deepEqual(await uploadWithRetry(seq(null), { sleep }), { ok: true, attempts: 1 });
// What Neil hit: 504 to the browser, but the file saved; the retry sees "already exists" = success.
assert.deepEqual(await uploadWithRetry(seq({ message: "Gateway Timeout", statusCode: "504" }, { message: "The resource already exists", statusCode: "409" }), { sleep }), { ok: true, attempts: 2 });
assert.deepEqual(await uploadWithRetry(seq({ message: "timeout" }, null), { sleep }), { ok: true, attempts: 2 });
const fail = await uploadWithRetry(seq({ message: "nope" }), { sleep });
assert.equal(fail.ok, false);
assert.equal(fail.attempts, 3);
// A thrown network error is retried too.
let n = 0;
assert.equal((await uploadWithRetry(async () => { if (n++ === 0) throw new Error("Failed to fetch"); return { error: null }; }, { sleep })).ok, true);
// "Already exists" on the very first try is NOT our own file, so it isn't treated as success.
assert.equal((await uploadWithRetry(seq({ message: "The resource already exists", statusCode: "409" }), { sleep, tries: 1 })).ok, false);
assert.ok(isAlreadySaved({ statusCode: 409 }));
assert.ok(!isAlreadySaved(null));
console.log("ALL UPLOAD RETRY TESTS PASSED");
