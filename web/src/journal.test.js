import { test } from "node:test";
import assert from "node:assert/strict";
import { journalEditable, safeTranslations, startAgain } from "./journal.js";

test("journal locks at 2 AM IST the next day", () => {
  assert.equal(journalEditable("2026-12-27", Date.parse("2026-12-28T01:59:59+05:30")), true);
  assert.equal(journalEditable("2026-12-27", Date.parse("2026-12-28T02:00:00+05:30")), false);
});

test("start again requires two confirmations and retains the handle", async () => {
  const data = new Map([["delta-handle", "maya"], ["delta-muted", "true"]]);
  let state, screen, confirmations = 0, resets = 0;
  await startAgain({ getItem: (key) => data.get(key) }, (value) => { state = value; }, (value) => { screen = value; }, () => { confirmations++; return true; }, async (handle) => { resets++; assert.equal(handle, "maya"); return { profile: { good_day: "rest" }, entries: [] }; });
  assert.equal(confirmations, 2);
  assert.equal(resets, 1);
  assert.equal(data.get("delta-handle"), "maya");
  assert.equal(data.get("delta-muted"), "true");
  assert.deepEqual(state, { profile: { good_day: "rest" }, entries: [] });
  assert.equal(screen, "trend");
});

test("cancelling either confirmation never clears history", async () => {
  for (const cancelledAt of [1, 2]) {
    let calls = 0, changed = false;
    await startAgain({ getItem: () => "maya" }, () => { changed = true; }, () => { changed = true; }, () => ++calls !== cancelledAt, async () => { changed = true; });
    assert.equal(calls, cancelledAt);
    assert.equal(changed, false);
  }
});

test("wrong-language and legacy cached labels are ignored", () => {
  assert.deepEqual(safeTranslations({ display_language_code: "hi-IN", translations: { language_code: "ta-IN", labels: { Today: "தமிழ்" } } }), {});
  assert.deepEqual(safeTranslations({ language_code: "ta-IN", translations: { labels: { Today: "தமிழ்" } } }), {});
});
