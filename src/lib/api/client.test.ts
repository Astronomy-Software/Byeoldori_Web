import { test, beforeEach } from "node:test";
import assert from "node:assert/strict";
import "../../../tests/support/ts-hooks.mjs";
import { installBrowserEnv } from "../../../tests/support/browser-env.mjs";

const env = installBrowserEnv();
// Node 버전에 따라 navigator.locks 가 있거나 없다. 탭 안의 중복 갱신 방지(isRefreshing)만으로
// refresh 가 한 번인지 확인하도록 잠금 API 를 뺀다(탭 사이 조정은 refresh-coordination.test.ts).
Object.defineProperty(globalThis, "navigator", { value: {}, configurable: true, writable: true });
const { apiFetch, apiUpload, ApiError } = await import("./client.ts");
const { SESSION_EXPIRED_EVENT } = await import("../auth/token.ts");

const TOKEN_KEY = "byeoldori_access_token";

type Call = { url: string; method: string; auth: string | null; contentType: string | null; body: unknown };
type Handler = (call: Call) => Response | Promise<Response>;

let calls: Call[] = [];
let expiredEvents = 0;
env.window.addEventListener(SESSION_EXPIRED_EVENT, () => {
  expiredEvents += 1;
});

function stubFetch(handler: Handler) {
  calls = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const headers = new Headers(init.headers);
    const call: Call = {
      url: String(input),
      method: init.method ?? "GET",
      auth: headers.get("Authorization"),
      contentType: headers.get("Content-Type"),
      body: init.body,
    };
    calls.push(call);
    return handler(call);
  }) as typeof fetch;
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
const ok = (data: unknown) => json({ success: true, message: "ok", data });
const unauthorized = () => json({ success: false, message: "Unauthorized" }, 401);
const isRefresh = (c: Call) => c.url === "/api/auth/token";

beforeEach(() => {
  env.localStorage.clear();
  expiredEvents = 0;
});

test("토큰을 Bearer 로 붙이고 JSON Content-Type 을 넣으며 봉투의 data 를 돌려준다", async () => {
  env.localStorage.setItem(TOKEN_KEY, " tok ");
  stubFetch(() => ok({ id: 1 }));
  const data = await apiFetch<{ id: number }>("/users/me");
  assert.deepEqual(data, { id: 1 });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "/api/users/me");
  assert.equal(calls[0].auth, "Bearer tok");
  assert.equal(calls[0].contentType, "application/json");
});

test("401 → refresh 성공 → 새 토큰으로 한 번만 다시 보낸다", async () => {
  env.localStorage.setItem(TOKEN_KEY, "old");
  stubFetch((c) => {
    if (isRefresh(c)) return ok({ accessToken: "new", refreshToken: "ignored" });
    return c.auth === "Bearer new" ? ok("done") : unauthorized();
  });
  assert.equal(await apiFetch<string>("posts/1"), "done");
  assert.deepEqual(
    calls.map((c) => [c.url, c.auth]),
    [
      ["/api/posts/1", "Bearer old"],
      ["/api/auth/token", null],
      ["/api/posts/1", "Bearer new"],
    ],
  );
  const refreshCall = calls[1];
  assert.equal(refreshCall.method, "POST");
  assert.equal(refreshCall.body, undefined, "refresh 토큰은 httpOnly 쿠키로만 보낸다");
  assert.equal(env.localStorage.getItem(TOKEN_KEY), "new");
  assert.equal(expiredEvents, 0);
});

test("동시에 401 을 받은 요청들은 refresh 를 한 번만 하고 모두 새 토큰으로 재시도한다", async () => {
  env.localStorage.setItem(TOKEN_KEY, "old");
  let releaseRefresh!: () => void;
  const refreshGate = new Promise<void>((r) => (releaseRefresh = r));
  let firstAttempts = 0;
  stubFetch(async (c) => {
    if (isRefresh(c)) {
      await refreshGate;
      return ok({ accessToken: "new" });
    }
    if (c.auth === "Bearer new") return ok(c.url);
    firstAttempts += 1;
    if (firstAttempts === 3) setTimeout(releaseRefresh, 5);
    return unauthorized();
  });
  const results = await Promise.all([apiFetch("a"), apiFetch("b"), apiFetch("c")]);
  assert.deepEqual(results, ["/api/a", "/api/b", "/api/c"]);
  assert.equal(calls.filter(isRefresh).length, 1);
  assert.equal(calls.length, 3 + 1 + 3);
});

test("refresh 가 끝난 직후 늦게 도착한 401 은 서버 refresh 없이 저장된 새 토큰으로 재시도한다", async () => {
  env.localStorage.setItem(TOKEN_KEY, "old");
  stubFetch((c) => {
    if (isRefresh(c)) return ok({ accessToken: "unexpected" });
    return c.auth === "Bearer new" ? ok("ok") : unauthorized();
  });
  // 옛 토큰으로 떠난 요청의 401 이 도착하기 전에 다른 갱신이 이미 새 토큰을 저장한 상황
  env.localStorage.setItem(TOKEN_KEY, "old");
  const lateRequest = apiFetch("late");
  env.localStorage.setItem(TOKEN_KEY, "new");
  assert.equal(await lateRequest, "ok");
  assert.equal(calls.filter(isRefresh).length, 0);
  assert.equal(env.localStorage.getItem(TOKEN_KEY), "new");
});

test("재시도도 401 이면 다시 refresh 하지 않고 ApiError(401)로 끝난다(무한 루프 없음)", async () => {
  env.localStorage.setItem(TOKEN_KEY, "old");
  stubFetch((c) => (isRefresh(c) ? ok({ accessToken: "new" }) : unauthorized()));
  await assert.rejects(apiFetch("admin/only"), (e: unknown) => e instanceof ApiError && e.status === 401);
  assert.equal(calls.length, 3);
  assert.equal(calls.filter(isRefresh).length, 1);
});

test("refresh 실패 → 토큰 삭제·세션 만료 이벤트, 로그인 필요 API 는 'Session expired' 401", async () => {
  env.localStorage.setItem(TOKEN_KEY, "old");
  stubFetch(() => unauthorized());
  await assert.rejects(
    apiFetch("users/me"),
    (e: unknown) => e instanceof ApiError && e.status === 401 && e.body === "Session expired",
  );
  assert.equal(env.localStorage.getItem(TOKEN_KEY), null);
  assert.equal(expiredEvents, 1);
  // 원 요청, refresh, 익명 재전송 — 그 이상은 없다
  assert.deepEqual(
    calls.map((c) => [c.url, c.auth]),
    [
      ["/api/users/me", "Bearer old"],
      ["/api/auth/token", null],
      ["/api/users/me", null],
    ],
  );
});

test("refresh 실패 후 공개 API 는 Authorization 없이 다시 보내 성공한다", async () => {
  env.localStorage.setItem(TOKEN_KEY, "expired");
  stubFetch((c) => {
    if (isRefresh(c)) return unauthorized();
    return c.auth ? unauthorized() : ok(["post"]);
  });
  assert.deepEqual(await apiFetch("community/posts"), ["post"]);
  assert.equal(env.localStorage.getItem(TOKEN_KEY), null);
  assert.equal(expiredEvents, 1);
});

test("refresh 응답이 200 이어도 accessToken 이 없거나 JSON 이 아니면 실패로 본다", async () => {
  for (const refreshRes of [
    () => ok({ refreshToken: "only" }),
    () => new Response("<html>", { status: 200, headers: { "content-type": "text/html" } }),
    () => {
      throw new TypeError("network down");
    },
  ]) {
    env.localStorage.setItem(TOKEN_KEY, "old");
    expiredEvents = 0;
    stubFetch((c) => (isRefresh(c) ? refreshRes() : unauthorized()));
    await assert.rejects(apiFetch("users/me"), (e: unknown) => e instanceof ApiError && e.status === 401);
    assert.equal(env.localStorage.getItem(TOKEN_KEY), null);
    assert.equal(expiredEvents, 1);
  }
});

test("refresh 는 졌지만 그 사이 다른 탭이 새 토큰을 저장했으면 지우지 않고 그 토큰으로 재시도한다", async () => {
  env.localStorage.setItem(TOKEN_KEY, "old");
  stubFetch((c) => {
    if (isRefresh(c)) {
      env.localStorage.setItem(TOKEN_KEY, "from-other-tab");
      return unauthorized();
    }
    return c.auth === "Bearer from-other-tab" ? ok("ok") : unauthorized();
  });
  assert.equal(await apiFetch("posts"), "ok");
  assert.equal(env.localStorage.getItem(TOKEN_KEY), "from-other-tab");
  assert.equal(expiredEvents, 0);
});

test("토큰 없이 받은 401 은 refresh 없이 세션 만료 이벤트를 한 번 알린다(로그인 상태였는지는 auth-store 가 판단)", async () => {
  // 다른 탭에서 로그아웃해 토큰이 지워진 탭이 보낸 요청 등
  stubFetch(() => unauthorized());
  await assert.rejects(apiFetch("users/me"), (e: unknown) => e instanceof ApiError && e.status === 401);
  assert.equal(calls.length, 1);
  assert.ok(!calls.some(isRefresh), "refresh 를 시도하지 않는다");
  assert.equal(expiredEvents, 1);
});

test("오류 응답은 서버 message 를, 2xx 라도 success:false 면 ApiError 로 던진다", async () => {
  stubFetch(() => json({ success: false, message: "닉네임 중복" }, 409));
  await assert.rejects(apiFetch("x"), (e: unknown) => e instanceof ApiError && e.status === 409 && e.body === "닉네임 중복");
  stubFetch(() => json({ success: false, message: "거절" }, 200));
  await assert.rejects(apiFetch("x"), (e: unknown) => e instanceof ApiError && e.body === "거절");
  stubFetch(() => new Response(null, { status: 204 }));
  assert.equal(await apiFetch("x"), undefined);
});

test("apiUpload: Content-Type 을 직접 넣지 않고, 401 → refresh 후 같은 FormData 로 다시 올린다", async () => {
  env.localStorage.setItem(TOKEN_KEY, "old");
  const form = new FormData();
  form.append("file", new Blob(["png-bytes"], { type: "image/png" }), "a.png");
  stubFetch((c) => {
    if (isRefresh(c)) return ok({ accessToken: "new" });
    return c.auth === "Bearer new" ? ok({ url: "https://cdn/a.png" }) : unauthorized();
  });
  const res = await apiUpload<{ url: string }>("files/image", form);
  assert.equal(res.url, "https://cdn/a.png");
  const uploads = calls.filter((c) => !isRefresh(c));
  assert.equal(uploads.length, 2);
  for (const u of uploads) {
    assert.equal(u.method, "POST");
    assert.equal(u.contentType, null, "multipart boundary 는 fetch 가 정해야 한다");
    assert.equal(u.body, form);
  }
  assert.equal((form.get("file") as File).size, "png-bytes".length, "재시도 뒤에도 파일이 남아 있다");
});
