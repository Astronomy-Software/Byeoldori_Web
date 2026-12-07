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

function storageEvent(key: string | null, oldValue: string | null, newValue: string | null) {
  return Object.assign(new Event("storage"), { key, oldValue, newValue, storageArea: env.localStorage });
}

function fakeJwt(sub: string) {
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${enc({ alg: "HS256" })}.${enc({ sub })}.sig`;
}

test("다른 탭 로그아웃(storage 토큰 삭제): 이 탭도 로그아웃하고 복귀 경로는 남기지 않는다", () => {
  useAuthStore.setState({ user: USER, isSignedIn: true });
  env.window.dispatchEvent(storageEvent(TOKEN_KEY, "t", null));
  const s = useAuthStore.getState();
  assert.equal(s.user, null);
  assert.equal(s.isSignedIn, false);
  assert.equal(env.sessionStorage.getItem(RETURN_PATH_KEY), null);
});

test("진행 중이던 /users/me 응답은 그 사이 다른 탭에서 로그아웃했으면 로그인 상태를 되살리지 않는다", async () => {
  env.localStorage.setItem(TOKEN_KEY, "t");
  useAuthStore.setState({ user: null, isSignedIn: true });
  let respond!: () => void;
  globalThis.fetch = (() =>
    new Promise<Response>((resolve) => {
      respond = () => resolve(json({ success: true, data: USER }));
    })) as typeof fetch;
  const pending = useAuthStore.getState().loadUser();
  await new Promise((r) => setTimeout(r, 0));
  // 다른 탭이 로그아웃: 토큰이 지워지고 storage 이벤트가 온다
  env.localStorage.removeItem(TOKEN_KEY);
  env.window.dispatchEvent(storageEvent(TOKEN_KEY, "t", null));
  respond();
  assert.equal(await pending, false);
  assert.equal(useAuthStore.getState().user, null);
  assert.equal(useAuthStore.getState().isSignedIn, false);
});

test("다른 계정으로 바뀐 뒤 늦게 온 이전 계정의 /users/me 응답은 새 계정 정보를 덮지 않는다", async () => {
  const A = { id: 1, email: "a@b.c" } as never;
  const B = { id: 2, email: "b@b.c" } as never;
  env.localStorage.setItem(TOKEN_KEY, fakeJwt("a@b.c"));
  useAuthStore.setState({ user: A, isSignedIn: true });
  const responders: Array<() => void> = [];
  globalThis.fetch = ((_input: RequestInfo | URL, init: RequestInit = {}) =>
    new Promise<Response>((resolve) => {
      const auth = new Headers(init.headers).get("Authorization") ?? "";
      const data = auth.includes(fakeJwt("b@b.c")) ? B : A;
      responders.push(() => resolve(json({ success: true, data })));
    })) as typeof fetch;
  const stale = useAuthStore.getState().loadUser(); // A 토큰으로 보낸 요청
  await new Promise((r) => setTimeout(r, 0));
  // 다른 탭에서 B 로 로그인 → 이 탭은 사용자 정보를 비우고 B 로 다시 불러온다
  env.localStorage.setItem(TOKEN_KEY, fakeJwt("b@b.c"));
  env.window.dispatchEvent(storageEvent(TOKEN_KEY, fakeJwt("a@b.c"), fakeJwt("b@b.c")));
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(useAuthStore.getState().user, null);
  responders[1](); // B 응답 먼저
  await new Promise((r) => setTimeout(r, 0));
  responders[0](); // A 응답이 늦게 도착
  assert.equal(await stale, false);
  assert.deepEqual(useAuthStore.getState().user, B);
});

test("토큰 없이 보낸 요청의 401: 로그인 상태로 알던 탭은 세션 만료, 이미 로그아웃 상태면 아무것도 바꾸지 않는다", async () => {
  const { apiFetch } = await import("../lib/api/client.ts");
  stubFetch(() => json({ success: false, message: "Unauthorized" }, 401));

  // 이미 로그아웃 상태(비로그인 사용자의 401, 로그인 실패 등): 상태·복귀 경로 그대로
  await assert.rejects(apiFetch("users/me"));
  assert.equal(useAuthStore.getState().isSignedIn, false);
  assert.equal(env.sessionStorage.getItem(RETURN_PATH_KEY), null);
  assert.ok(!urls.includes("/api/auth/token"), "refresh 를 시도하지 않는다");

  // 로그인 상태로 알고 있었는데 토큰이 없다(다른 탭에서 지움): 세션 만료로 내리고 복귀 경로를 기억
  useAuthStore.setState({ user: USER, isSignedIn: true });
  await assert.rejects(apiFetch("users/me"));
  assert.equal(useAuthStore.getState().user, null);
  assert.equal(useAuthStore.getState().isSignedIn, false);
  assert.equal(env.sessionStorage.getItem(RETURN_PATH_KEY), "/community/posts/7?tab=comments");
});
