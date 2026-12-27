import { test } from "node:test";
import assert from "node:assert/strict";
import { needsCheckin } from "./checkin.js";

test("check-in appears before each seventh entry and no other entry", () => {
  for (let count = 0; count < 21; count++) assert.equal(needsCheckin(count), [6, 13, 20].includes(count));
});
