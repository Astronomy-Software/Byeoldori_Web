import { test } from "node:test";
import assert from "node:assert/strict";
import { kstDateParts, withKstOffset } from "./kst.ts";

test("kstDateParts: 기기 시간대와 무관하게 KST 날짜", () => {
  // UTC 11/30 23:00 = KST 12/1 08:00
  assert.deepEqual(kstDateParts(new Date("2026-11-30T23:00:00Z")), { year: 2026, month: 12, day: 1 });
  assert.deepEqual(kstDateParts(new Date("2026-12-31T15:00:00Z")), { year: 2027, month: 1, day: 1 });
});

test("withKstOffset: 시간대 없는 서버 시각에만 +09:00 을 붙인다", () => {
  assert.equal(withKstOffset("2026-07-19T20:48:48.035589"), "2026-07-19T20:48:48.035589+09:00");
  assert.equal(withKstOffset("2026-07-19T20:48:48"), "2026-07-19T20:48:48+09:00");
  assert.equal(withKstOffset("2026-07-19T20:48"), "2026-07-19T20:48+09:00");
  assert.equal(withKstOffset("2026-07-19T11:48:48Z"), "2026-07-19T11:48:48Z");
  assert.equal(withKstOffset("2026-07-19T20:48:48+09:00"), "2026-07-19T20:48:48+09:00");
  assert.equal(withKstOffset("2026-07-19"), "2026-07-19");
  assert.equal(withKstOffset("bad"), "bad");
  assert.equal(new Date(withKstOffset("2026-07-19T20:48:48")).toISOString(), "2026-07-19T11:48:48.000Z");
});
