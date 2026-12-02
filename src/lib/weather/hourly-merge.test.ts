import { test } from "node:test";
import assert from "node:assert/strict";
import { currentHourTmefKst, formatIssue, mergeHourlyForecast, oldestStaleIssue } from "./hourly-merge.ts";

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

test("mergeHourlyForecast: 칸마다 출처와 발표시각을 남긴다(서버가 안 보내면 null)", () => {
  const items = mergeHourlyForecast(
    [{ ...ultra("202612021300"), tmfc: "202612021230" }],
    [{ ...short("202612021300"), tmfc: "202612021100" }, short("202612021400")],
    "202612021300",
  );
  assert.deepEqual(items.map((i) => [i.tmef.slice(8), i.source, i.tmfc]), [
    ["1300", "ultra", "202612021230"],
    ["1400", "short", null],
  ]);
});

test("oldestStaleIssue: 오래된 발표 값을 쓰는 칸 중 가장 오래된 발표시각, 모두 최근이면 null", () => {
  const now = new Date("2026-12-02T04:41:00Z"); // KST 13:41
  const at = (tmef: string, source: "ultra" | "short", tmfc: string | null) =>
    ({ tmef, sky: 1, pty: 0, temp: 5, pop: null, rainMm: null, suit: 80, source, tmfc });

  // 초단기 12:30, 단기 11:00 발표 → 최근
  assert.equal(oldestStaleIssue([at("202612021400", "ultra", "202612021230"), at("202612021800", "short", "202612021100")], now), null);
  // 초단기 08:30 발표(5시간 전)와 단기 08:00 발표(5시간 41분 전)가 섞였다 → 더 오래된 것
  assert.equal(
    oldestStaleIssue([
      at("202612021400", "ultra", "202612020830"),
      at("202612021500", "ultra", "202612021230"),
      at("202612021800", "short", "202612020800"),
    ], now),
    "202612020800",
  );
  // 초단기 2시간 기준, 단기 4시간 기준
  assert.equal(oldestStaleIssue([at("202612021400", "ultra", "202612021130")], now), "202612021130");
  assert.equal(oldestStaleIssue([at("202612021800", "short", "202612021000")], now), null);
  // 발표시각이 없거나 형식이 다르면 판단하지 않는다
  assert.equal(oldestStaleIssue([at("202612021400", "ultra", null), at("202612021500", "ultra", "2026120208")], now), null);
});

test("formatIssue: 발표시각을 짧게", () => {
  assert.equal(formatIssue("202612020800"), "12/2 08:00");
  assert.equal(formatIssue("202611301730"), "11/30 17:30");
});
