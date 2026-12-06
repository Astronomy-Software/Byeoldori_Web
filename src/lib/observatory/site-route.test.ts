import { test } from "node:test";
import assert from "node:assert/strict";
import { decideSiteRoute } from "./site-route.ts";

const site = { id: 1, name: "a", latitude: 1, longitude: 2, reviewCount: 0, totalLikes: 0, averageScore: 0 };

test("decideSiteRoute: 확정된 404 와 잘못된 id 만 notFound", () => {
  assert.deepEqual(decideSiteRoute("1", { kind: "not-found" }), { kind: "not-found" });
  assert.deepEqual(decideSiteRoute("01", { kind: "found", site }), { kind: "not-found" });
  assert.deepEqual(decideSiteRoute("9007199254740993", null), { kind: "not-found" });
  assert.deepEqual(decideSiteRoute("abc", null), { kind: "not-found" });
});

test("decideSiteRoute: 일시 오류는 초기 데이터 없이 렌더, 성공은 사이트 전달", () => {
  assert.deepEqual(decideSiteRoute("1", { kind: "error" }), { kind: "render", site: null });
  assert.deepEqual(decideSiteRoute("1", null), { kind: "render", site: null });
  assert.deepEqual(decideSiteRoute("1", { kind: "found", site }), { kind: "render", site });
});
