import { test } from "node:test";
import assert from "node:assert/strict";
import { installBrowserEnv } from "../../../tests/support/browser-env.mjs";
import {
  SESSION_EXPIRED_EVENT,
  clearTokens,
  getAccessToken,
  isAuthenticated,
  notifySessionExpired,
  setAccessToken,
} from "./token.ts";

test("서버 렌더링(window 없음)에서는 토큰이 없고 만료 알림도 조용히 넘어간다", () => {
  const g = globalThis as { window?: unknown };
  const saved = g.window;
  delete g.window;
  try {
    assert.equal(getAccessToken(), null);
    assert.equal(isAuthenticated(), false);
    assert.doesNotThrow(() => notifySessionExpired());
  } finally {
    if (saved !== undefined) g.window = saved;
  }
});

test("access 토큰 저장·조회·삭제가 왕복하고, 저장소에는 access 키 하나만 쓴다", () => {
  const env = installBrowserEnv();
  assert.equal(getAccessToken(), null);
  setAccessToken("acc");
  assert.equal(getAccessToken(), "acc");
  assert.equal(isAuthenticated(), true);
  assert.deepEqual([...env.localStorage.map.keys()], ["byeoldori_access_token"]);
  clearTokens();
  assert.equal(getAccessToken(), null);
  assert.equal(isAuthenticated(), false);
});

test("notifySessionExpired 는 window 에 만료 이벤트를 한 번 보낸다", () => {
  const env = installBrowserEnv();
  let count = 0;
  env.window.addEventListener(SESSION_EXPIRED_EVENT, () => (count += 1));
  notifySessionExpired();
  assert.equal(count, 1);
});
