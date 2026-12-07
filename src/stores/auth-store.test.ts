import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import "../../tests/support/ts-hooks.mjs";
import { installBrowserEnv } from "../../tests/support/browser-env.mjs";

const env = installBrowserEnv("https://byeoldori.test/community/posts/7?tab=comments");
const { useAuthStore } = await import("./auth-store.ts");
const { SESSION_EXPIRED_EVENT } = await import("../lib/auth/token.ts");
const { RETURN_PATH_KEY } = await import("../lib/auth/post-login.ts");

const TOKEN_KEY = "byeoldori_access_token";
const USER = { id: 1, email: "a@b.c", nickname: "별" } as never;

type Route = (url: string, init: RequestInit) => Response;
const urls: string[] = [];
function stubFetch(route: Route) {
  urls.length = 0;
  globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    urls.push(String(input));
    return route(String(input), init);
  }) as typeof fetch;
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });

beforeEach(() => {
  env.localStorage.clear();
  env.sessionStorage.clear();
  useAuthStore.setState({ user: null, isSignedIn: false, isLoading: false, error: null });
});

test("initAuth: 저장된 토큰이 있을 때만 로그인 상태가 된다", () => {
  useAuthStore.getState().initAuth();
  assert.equal(useAuthStore.getState().isSignedIn, false);
  env.localStorage.setItem(TOKEN_KEY, "t");
  useAuthStore.getState().initAuth();
  assert.equal(useAuthStore.getState().isSignedIn, true);
});

test("login 성공: access 토큰만 저장하고 로그인 상태·로딩 해제", async () => {
  stubFetch(() => json({ success: true, data: { accessToken: "acc", refreshToken: "ref" } }));
  await useAuthStore.getState().login({ email: "a@b.c", password: "pw" } as never);
  const s = useAuthStore.getState();
  assert.equal(s.isSignedIn, true);
  assert.equal(s.isLoading, false);
  assert.equal(s.error, null);
  assert.equal(env.localStorage.getItem(TOKEN_KEY), "acc");
  assert.ok(!JSON.stringify([...env.localStorage.map.values()]).includes("ref"), "refresh 토큰은 저장하지 않는다");
});

test("login 실패: 서버 문구를 error 로 남기고 다시 던지며 로그인 상태가 되지 않는다", async () => {
  stubFetch(() => json({ success: false, message: "비밀번호가 틀렸습니다" }, 400));
  await assert.rejects(useAuthStore.getState().login({ email: "a", password: "b" } as never));
  const s = useAuthStore.getState();
  assert.equal(s.isSignedIn, false);
  assert.equal(s.isLoading, false);
  assert.equal(s.error, "비밀번호가 틀렸습니다");
  assert.equal(env.localStorage.getItem(TOKEN_KEY), null);
});

test("loginWithSocial: access 토큰 저장 후 로그인 상태", () => {
  useAuthStore.getState().loginWithSocial({ accessToken: "s-acc", refreshToken: "s-ref" } as never);
  assert.equal(env.localStorage.getItem(TOKEN_KEY), "s-acc");
  assert.equal(useAuthStore.getState().isSignedIn, true);
});

test("logout: 서버 호출이 실패해도 토큰·사용자·복귀 경로를 모두 지운다", async () => {
  env.localStorage.setItem(TOKEN_KEY, "t");
  env.sessionStorage.setItem(RETURN_PATH_KEY, "/calendar");
  useAuthStore.setState({ user: USER, isSignedIn: true });
  stubFetch(() => {
    throw new TypeError("offline");
  });
  await useAuthStore.getState().logout();
  const s = useAuthStore.getState();
  assert.equal(s.user, null);
  assert.equal(s.isSignedIn, false);
  assert.equal(env.localStorage.getItem(TOKEN_KEY), null);
  assert.equal(env.sessionStorage.getItem(RETURN_PATH_KEY), null);
  assert.ok(urls.includes("/api/users/logout"));
});

test("loadUser 성공: 사용자 정보를 채우고 true", async () => {
  env.localStorage.setItem(TOKEN_KEY, "t");
  stubFetch(() => json({ success: true, data: USER }));
  assert.equal(await useAuthStore.getState().loadUser(), true);
  assert.deepEqual(useAuthStore.getState().user, USER);
  assert.equal(useAuthStore.getState().isSignedIn, true);
});

test("loadUser 401(refresh 도 실패): false, 토큰·사용자 정리, 지금 화면을 복귀 경로로 기억", async () => {
  env.localStorage.setItem(TOKEN_KEY, "t");
  useAuthStore.setState({ user: USER, isSignedIn: true });
  stubFetch(() => json({ success: false, message: "Unauthorized" }, 401));
  assert.equal(await useAuthStore.getState().loadUser(), false);
  const s = useAuthStore.getState();
  assert.equal(s.user, null);
  assert.equal(s.isSignedIn, false);
  assert.equal(env.localStorage.getItem(TOKEN_KEY), null);
  assert.equal(env.sessionStorage.getItem(RETURN_PATH_KEY), "/community/posts/7?tab=comments");
});

test("loadUser 5xx·네트워크 오류: false 지만 로그아웃하지 않는다", async () => {
  env.localStorage.setItem(TOKEN_KEY, "t");
  useAuthStore.setState({ user: USER, isSignedIn: true });
  stubFetch(() => json({ success: false, message: "boom" }, 503));
  assert.equal(await useAuthStore.getState().loadUser(), false);
  stubFetch(() => {
    throw new TypeError("offline");
  });
  assert.equal(await useAuthStore.getState().loadUser(), false);
  assert.equal(useAuthStore.getState().isSignedIn, true);
  assert.deepEqual(useAuthStore.getState().user, USER);
  assert.equal(env.localStorage.getItem(TOKEN_KEY), "t");
});

test("세션 만료 이벤트: 사용자·로그인 상태를 내리고 복귀 경로를 기억한다", () => {
  useAuthStore.setState({ user: USER, isSignedIn: true });
  env.window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
  const s = useAuthStore.getState();
  assert.equal(s.user, null);
  assert.equal(s.isSignedIn, false);
  assert.equal(env.sessionStorage.getItem(RETURN_PATH_KEY), "/community/posts/7?tab=comments");
});
