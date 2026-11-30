import { test } from "node:test";
import assert from "node:assert/strict";
import { currentHourTmefKst, mergeHourlyForecast } from "./hourly-merge.ts";

const ultra = (tmef: string, t1h = 5) => ({ tmef, sky: 1, pty: 0, t1h, rn1: 0, suitability: 80 });
const short = (tmef: string, tmp = 9) => ({ tmef, sky: 3, pty: 0, tmp, pop: 20, suitability: 50 });

test("mergeHourlyForecast: 초단기가 빠뜨린 중간 시각은 단기로 채운다", () => {
  // 2026-11-30 14:38: 초단기가 18시·20시만 내려왔다(15~17시·19시 없음)
  const items = mergeHourlyForecast(
    [ultra("202611301800"), ultra("202611302000")],
    ["1500", "1600", "1700", "1800", "1900", "2000", "2100"].map((h) => short(`20261130${h}`)),
    "202611301400",
  );
  assert.deepEqual(items.map((i) => i.tmef.slice(8)), ["1500", "1600", "1700", "1800", "1900", "2000", "2100"]);
  assert.equal(items.find((i) => i.tmef === "202611301800")?.temp, 5); // 겹치면 초단기 우선
  assert.equal(items.find((i) => i.tmef === "202611301800")?.pop, null);
  assert.equal(items.find((i) => i.tmef === "202611301700")?.temp, 9); // 빠진 시각은 단기
  assert.equal(items.find((i) => i.tmef === "202611301700")?.pop, 20);
});

test("mergeHourlyForecast: 지난 시각은 버리고 시각순으로 정렬한다", () => {
  const items = mergeHourlyForecast(
    [ultra("202611301600"), ultra("202611301300")],
    [short("202611301200"), short("202611301700")],
    "202611301400",
  );
  assert.deepEqual(items.map((i) => i.tmef), ["202611301600", "202611301700"]);
});

test("mergeHourlyForecast: 둘 다 비면 빈 목록", () => {
  assert.deepEqual(mergeHourlyForecast([], [], "202611301400"), []);
});

test("currentHourTmefKst: 보는 사람의 시간대와 무관하게 KST 정시", () => {
  assert.equal(currentHourTmefKst(new Date("2026-11-30T05:38:00Z")), "202611301400");
  assert.equal(currentHourTmefKst(new Date("2026-11-30T15:05:00Z")), "202612010000");
});
