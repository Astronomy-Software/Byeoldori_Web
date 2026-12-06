import { test } from "node:test";
import assert from "node:assert/strict";
import { canonicalPostPath, decidePostRoute } from "./post-route.ts";

const post = (type: string) => ({ id: 5, type, title: "t", content: "c" }) as never;

test("decidePostRoute: 모르는 유형·잘못된 id 는 notFound", () => {
  assert.deepEqual(decidePostRoute("abc", "5", { kind: "found", post: post("FREE") }), { kind: "not-found" });
  assert.deepEqual(decidePostRoute("free", "05", null), { kind: "not-found" });
  assert.deepEqual(decidePostRoute("free", "x", null), { kind: "not-found" });
});

test("decidePostRoute: 서버가 확정한 404 와 유형이 다른 글은 notFound", () => {
  assert.deepEqual(decidePostRoute("free", "5", { kind: "not-found" }), { kind: "not-found" });
  assert.deepEqual(decidePostRoute("abc", "5", { kind: "not-found" }), { kind: "not-found" });
  assert.deepEqual(decidePostRoute("review", "5", { kind: "found", post: post("FREE") }), { kind: "not-found" });
});

test("decidePostRoute: 성공은 글 전달, 오류·예외(null)는 unavailable(5xx)", () => {
  const p = post("EDUCATION");
  assert.deepEqual(decidePostRoute("program", "5", { kind: "found", post: p }), { kind: "render", post: p });
  assert.deepEqual(decidePostRoute("education", "5", { kind: "found", post: p }), { kind: "render", post: p });
  assert.deepEqual(decidePostRoute("review", "5", { kind: "error" }), { kind: "unavailable" });
  assert.deepEqual(decidePostRoute("review", "5", null), { kind: "unavailable" });
});

test("canonicalPostPath: 교육 글은 항상 program 주소", () => {
  assert.equal(canonicalPostPath("education", "5"), "/community/program/5");
  assert.equal(canonicalPostPath("program", "5"), "/community/program/5");
  assert.equal(canonicalPostPath("review", "5"), "/community/review/5");
});
