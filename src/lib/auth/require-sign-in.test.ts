import { test } from "node:test";
import assert from "node:assert/strict";
import { requireSignIn } from "./require-sign-in.ts";
import { RETURN_PATH_KEY } from "./post-login.ts";

function fakeStorage() {
  const m = new Map<string, string>();
  return {
    m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

test("requireSignIn: 로그인 상태면 true, 이동·저장 없음", () => {
  const st = fakeStorage();
  const went: string[] = [];
  assert.equal(requireSignIn(true, "/community/free/1", (u) => went.push(u), st), true);
  assert.deepEqual(went, []);
  assert.equal(st.m.size, 0);
});

test("requireSignIn: 비로그인이면 복귀 경로 저장 후 /login 으로 보내고 false", () => {
  const st = fakeStorage();
  const went: string[] = [];
  assert.equal(requireSignIn(false, "/community/free/1", (u) => went.push(u), st), false);
  assert.deepEqual(went, ["/login"]);
  assert.equal(st.m.get(RETURN_PATH_KEY), "/community/free/1");
});

test("requireSignIn: 안전하지 않은 경로는 저장하지 않지만 /login 으로는 보낸다", () => {
  const st = fakeStorage();
  const went: string[] = [];
  assert.equal(requireSignIn(false, "//evil.com", (u) => went.push(u), st), false);
  assert.deepEqual(went, ["/login"]);
  assert.equal(st.m.size, 0);
});
