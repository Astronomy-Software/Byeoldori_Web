import { test } from "node:test";
import assert from "node:assert/strict";
import { isPublicPath } from "./public-paths.ts";

test("isPublicPath: 공개 경로", () => {
  for (const p of [
    "/observatory",
    "/observatory/12",
    "/community",
    "/community/free/5",
    "/community/program/5",
    "/community/review/7",
    "/community/free/5/",
    "/community/free/5?x=1",
    "/observatory/12/",
    "/community/",
  ]) {
    assert.equal(isPublicPath(p), true, p);
  }
});

test("isPublicPath: 비공개 경로", () => {
  for (const p of [
    "/community/home/free",
    "/community/free/abc",
    "/community/x/5",
    "/community/free/new",
    "/community/free/new/",
    "/community/free/5/edit",
    "/community/free/5/edit?x=1",
    "/community/program/author",
    "/community/program/stats",
    "/community/program/author/",
    "/home",
    "/mypage",
    "/mypage/profile",
    "/admin",
    "/admin/users",
    "/observatory/1/2",
    "/",
  ]) {
    assert.equal(isPublicPath(p), false, p);
  }
});
