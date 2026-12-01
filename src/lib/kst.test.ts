import { test } from "node:test";
import assert from "node:assert/strict";
import { kstDateParts } from "./kst.ts";

test("kstDateParts: 기기 시간대와 무관하게 KST 날짜", () => {
  // UTC 11/30 23:00 = KST 12/1 08:00
  assert.deepEqual(kstDateParts(new Date("2026-11-30T23:00:00Z")), { year: 2026, month: 12, day: 1 });
  assert.deepEqual(kstDateParts(new Date("2026-12-31T15:00:00Z")), { year: 2027, month: 1, day: 1 });
});
