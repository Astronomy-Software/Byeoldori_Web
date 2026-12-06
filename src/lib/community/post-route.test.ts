import { test } from "node:test";
import assert from "node:assert/strict";
import { decidePostRoute } from "./post-route.ts";

const post = (type: string) => ({ id: 5, type, title: "t", content: "c" }) as never;

test("decidePostRoute: 모르는 유형·잘못된 id 는 notFound", () => {
  assert.deepEqual(decidePostRoute("abc", "5", { kind: "found", post: post("FREE") }), { kind: "not-found" });
  assert.deepEqual(decidePostRoute("free", "05", null), { kind: "not-found" });
  assert.deepEqual(decidePostRoute("free", "x", null), { kind: "not-found" });
});

test("decidePostRoute: 확정된 404 는 notFound, 유형이 다른 글도 notFound", () => {
  assert.deepEqual(decidePostRoute("free", "5", { kind: "not-found" }), { kind: "not-found" });
  assert.deepEqual(decidePostRoute("review", "5", { kind: "found", post: post("FREE") }), { kind: "not-found" });
});

test("decidePostRoute: 성공은 글 전달, 오류·예외(null)는 데이터 없이 렌더", () => {
  const p = post("EDUCATION");
  assert.deepEqual(decidePostRoute("program", "5", { kind: "found", post: p }), { kind: "render", post: p });
  assert.deepEqual(decidePostRoute("education", "5", { kind: "found", post: p }), { kind: "render", post: p });
  assert.deepEqual(decidePostRoute("review", "5", { kind: "error" }), { kind: "render", post: null });
  assert.deepEqual(decidePostRoute("review", "5", null), { kind: "render", post: null });
});
