import { test, beforeEach, afterEach, mock } from "node:test";
import assert from "node:assert/strict";
import "../../../../tests/support/ts-hooks.mjs";
import type { NextRequest } from "next/server";

// BACKEND_URL 은 모듈을 불러올 때 읽는다.
process.env.NEXT_PUBLIC_API_URL = "https://backend.internal:8443";
const route = await import("./route.ts");
const { PROXY_SECRET_HEADER, CLIENT_IP_HEADER } = await import("../../../lib/api/proxy-client-ip.ts");

type Sent = { url: string; method: string; headers: Headers; body: ArrayBuffer | undefined; signal: AbortSignal };
let sent: Sent[] = [];
let respond: (s: Sent) => Response | Promise<Response>;

beforeEach(() => {
  sent = [];
  delete process.env.PROXY_SHARED_SECRET;
  respond = () => new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
  globalThis.fetch = (async (input: RequestInfo | URL, init: RequestInit = {}) => {
    const s: Sent = {
      url: String(input),
      method: init.method ?? "GET",
      headers: new Headers(init.headers),
      body: init.body as ArrayBuffer | undefined,
      signal: init.signal as AbortSignal,
    };
    sent.push(s);
    return respond(s);
  }) as typeof fetch;
});

afterEach(() => {
  mock.timers.reset();
});

function request(path: string, init: { method?: string; headers?: Record<string, string>; body?: BodyInit } = {}): NextRequest {
  const url = new URL(path, "https://byeoldori.test");
  const req = new Request(url, { method: init.method ?? "GET", headers: init.headers, body: init.body });
  // route 는 nextUrl·headers·method·arrayBuffer 만 쓴다
  return Object.assign(req, { nextUrl: url }) as unknown as NextRequest;
}

test("/api 접두사를 떼고 쿼리까지 붙여 설정된 백엔드로만 보낸다", async () => {
  await route.GET(request("/api/community/posts?page=2&keyword=%EB%B3%84"));
  assert.equal(sent.length, 1);
  assert.equal(sent[0].url, "https://backend.internal:8443/community/posts?page=2&keyword=%EB%B3%84");
  assert.equal(sent[0].method, "GET");
  assert.equal(sent[0].body, undefined);
});

test("/api@host·//host·/api 밖 경로는 백엔드로 보내지 않고 400", async () => {
  for (const p of ["/api@evil.example", "/api@evil.example/x", "/api//evil.example/x", "/api/x/../../evil"]) {
    const res = await route.GET(request(p));
    assert.equal(res.status, 400, p);
    assert.deepEqual(await res.json(), { success: false, message: "Invalid proxy path" });
  }
  assert.equal(sent.length, 0);
});

test("인코딩된 슬래시·@·.. 는 경로 문자로만 남아 설정된 백엔드로 간다", async () => {
  for (const p of ["/api/@evil.example/x", "/api/..%2f..%2fevil", "/api/%2F%2Fevil.example"]) {
    await route.GET(request(p));
  }
  assert.equal(sent.length, 3);
  for (const s of sent) {
    assert.equal(new URL(s.url).origin, "https://backend.internal:8443", s.url);
  }
});

test("요청 헤더는 allowlist 만 넘기고 Host·Origin·X-Forwarded-For·위조한 프록시 헤더는 버린다", async () => {
  await route.GET(
    request("/api/users/me", {
      headers: {
        authorization: "Bearer t",
        cookie: "refreshToken=r",
        accept: "application/json",
        "accept-language": "ko",
        "content-type": "application/json",
        origin: "https://evil.example",
        "x-forwarded-for": "198.51.100.66",
        "x-real-ip": "198.51.100.66",
        "cf-connecting-ip": "203.0.113.7",
        [PROXY_SECRET_HEADER]: "guessed",
        [CLIENT_IP_HEADER]: "192.0.2.99",
      },
    }),
  );
  const names = [...sent[0].headers.keys()].sort();
  assert.deepEqual(names, ["accept", "accept-language", "authorization", "content-type", "cookie"]);
  assert.equal(sent[0].headers.get("authorization"), "Bearer t");
  assert.equal(sent[0].headers.get("cookie"), "refreshToken=r");
});

test("PROXY_SHARED_SECRET 이 있으면 비밀과 CF-Connecting-IP 를 넘기고, 브라우저가 보낸 값은 덮어쓴다", async () => {
  process.env.PROXY_SHARED_SECRET = " real-secret ";
  await route.POST(
    request("/api/auth/login", {
      method: "POST",
      headers: { "cf-connecting-ip": "203.0.113.7", [PROXY_SECRET_HEADER]: "guessed", [CLIENT_IP_HEADER]: "192.0.2.99" },
      body: "{}",
    }),
  );
  assert.equal(sent[0].headers.get(PROXY_SECRET_HEADER), "real-secret");
  assert.equal(sent[0].headers.get(CLIENT_IP_HEADER), "203.0.113.7");

  // CF-Connecting-IP 가 없으면(직접 호출 등) 아무것도 넣지 않는다
  await route.GET(request("/api/x", { headers: { [CLIENT_IP_HEADER]: "192.0.2.99" } }));
  assert.equal(sent[1].headers.get(PROXY_SECRET_HEADER), null);
  assert.equal(sent[1].headers.get(CLIENT_IP_HEADER), null);
});

test("메서드와 본문 바이트를 그대로 넘긴다(GET 은 본문 없음)", async () => {
  const bytes = new Uint8Array([0, 1, 2, 250, 255]);
  for (const [method, handler] of [
    ["POST", route.POST],
    ["PUT", route.PUT],
    ["PATCH", route.PATCH],
    ["DELETE", route.DELETE],
  ] as const) {
    await handler(request("/api/files/x", { method, body: bytes, headers: { "content-type": "application/octet-stream" } }));
    const last = sent[sent.length - 1];
    assert.equal(last.method, method);
    assert.deepEqual(new Uint8Array(last.body!), bytes);
  }
});

test("응답은 상태·본문을 유지하고 allowlist 헤더와 여러 Set-Cookie 만 돌려준다", async () => {
  respond = () => {
    const h = new Headers({
      "content-type": "application/json",
      "cache-control": "no-store",
      "x-powered-by": "Spring",
      "access-control-allow-origin": "*",
      server: "nginx",
    });
    h.append("set-cookie", "refreshToken=a; HttpOnly; Secure; Path=/");
    h.append("set-cookie", "other=b; Path=/");
    return new Response('{"success":false}', { status: 409, statusText: "Conflict", headers: h });
  };
  const res = await route.GET(request("/api/x"));
  assert.equal(res.status, 409);
  assert.equal(await res.text(), '{"success":false}');
  assert.equal(res.headers.get("content-type"), "application/json");
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.equal(res.headers.get("x-powered-by"), null);
  assert.equal(res.headers.get("access-control-allow-origin"), null);
  assert.equal(res.headers.get("server"), null);
  assert.deepEqual(res.headers.getSetCookie(), ["refreshToken=a; HttpOnly; Secure; Path=/", "other=b; Path=/"]);
});

test("백엔드 연결 실패는 502 JSON 으로 정규화한다", async () => {
  respond = () => {
    throw new TypeError("ECONNREFUSED");
  };
  const res = await route.GET(request("/api/x"));
  assert.equal(res.status, 502);
  assert.deepEqual(await res.json(), { success: false, message: "Failed to reach upstream server" });
});

test("15초 안에 답이 없으면 요청을 끊고 504 를 돌려준다", async () => {
  mock.timers.enable({ apis: ["setTimeout"] });
  respond = (s) =>
    new Promise<Response>((_, reject) => {
      s.signal.addEventListener("abort", () => reject(s.signal.reason));
    });
  const pending = route.GET(request("/api/slow"));
  // fetch 가 호출될 때까지 기다린 뒤 시간을 돌린다
  while (sent.length === 0) await new Promise((r) => setImmediate(r));
  mock.timers.tick(14_999);
  assert.equal(sent[0].signal.aborted, false);
  mock.timers.tick(1);
  const res = await pending;
  assert.equal(sent[0].signal.aborted, true);
  assert.equal(res.status, 504);
  assert.deepEqual(await res.json(), { success: false, message: "Upstream request timed out" });
});
