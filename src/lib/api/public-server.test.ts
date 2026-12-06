import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import {
  publicApiOrigin,
  getPublicSite,
  getPublicSiteResult,
  getPublicSites,
  listPublicPosts,
  listPublicPostIds,
  publicFetchSettings,
} from "./public-server.ts";

const realFetch = globalThis.fetch;
const origEnv = process.env.API_ORIGIN;
afterEach(() => {
  globalThis.fetch = realFetch;
  if (origEnv === undefined) delete process.env.API_ORIGIN;
  else process.env.API_ORIGIN = origEnv;
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

function mockFetch(handler: (url: string, init?: RequestInit) => Response | Promise<Response>) {
  const calls: { url: string; init?: RequestInit }[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    return handler(url, init);
  }) as typeof fetch;
  return calls;
}

test("publicApiOrigin: 기본값과 환경변수 정규화", () => {
  delete process.env.API_ORIGIN;
  assert.equal(publicApiOrigin(), "https://api.byeoldori.com");
  process.env.API_ORIGIN = "https://example.test///";
  assert.equal(publicApiOrigin(), "https://example.test");
  process.env.API_ORIGIN = "  ";
  assert.equal(publicApiOrigin(), "https://api.byeoldori.com");
});

test("getPublicSite: 200은 ApiResponse.data를 풀고, 베어 객체도 받는다", async () => {
  delete process.env.API_ORIGIN;
  const calls = mockFetch(() => json({ success: true, message: "", data: { id: 3, name: "a" } }));
  assert.deepEqual(await getPublicSite(3), { id: 3, name: "a" });
  assert.equal(calls[0].url, "https://api.byeoldori.com/observationsites/3");
  assert.deepEqual((calls[0].init as { next?: unknown }).next, { revalidate: 600 });
  assert.ok(calls[0].init?.signal);
  assert.equal(calls[0].init?.credentials, undefined);

  mockFetch(() => json({ id: 4, name: "b" }));
  assert.deepEqual(await getPublicSite(4), { id: 4, name: "b" });
});

test("getPublicSite: 404/500/네트워크 오류는 null", async () => {
  mockFetch(() => json({}, 404));
  assert.equal(await getPublicSite(1), null);
  mockFetch(() => json({}, 500));
  assert.equal(await getPublicSite(1), null);
  mockFetch(() => {
    throw new Error("down");
  });
  assert.equal(await getPublicSite(1), null);
});

test("타임아웃 기본값은 8초", () => {
  assert.equal(publicFetchSettings.timeoutMs, 8000);
});

test("타임아웃이면 abort되어 null (단건)과 [] (목록)", async () => {
  publicFetchSettings.timeoutMs = 30;
  try {
  mockFetch(
    (_u, init) =>
      new Promise<Response>((_res, rej) => {
        init?.signal?.addEventListener("abort", () => rej(new Error("aborted")));
      }),
  );
  assert.equal(await getPublicSite(1), null);
  assert.deepEqual(await getPublicSites(), []);
  assert.deepEqual(await listPublicPostIds("FREE", 3), []);
  } finally {
    publicFetchSettings.timeoutMs = 8000;
  }
});

test("getPublicSites: 마지막 페이지까지 모으고 두 응답 형식을 푼다", async () => {
  const calls = mockFetch((url) => {
    const page = Number(new URL(url).searchParams.get("page"));
    const body = { content: [{ id: page * 2 + 1 }, { id: page * 2 + 2 }], page, size: 2, totalElements: 6, totalPages: 3 };
    return page === 1 ? json({ success: true, message: "", data: body }) : json(body);
  });
  const sites = await getPublicSites();
  assert.deepEqual(sites.map((s) => s.id), [1, 2, 3, 4, 5, 6]);
  assert.equal(calls.length, 3);
});

test("getPublicSites: 실패하면 빈 배열", async () => {
  mockFetch(() => json({}, 500));
  assert.deepEqual(await getPublicSites(), []);
});

test("listPublicPosts: 최신순 한 쪽을 받고 실패하면 null", async () => {
  const calls = mockFetch(() => json({ success: true, data: { content: [{ id: 1 }], totalPages: 3 } }));
  assert.deepEqual(await listPublicPosts("REVIEW", 2), { posts: [{ id: 1 }], totalPages: 3 });
  assert.equal(calls[0].url, "https://api.byeoldori.com/community/REVIEW/posts?page=2&size=20&sortBy=LATEST");
  mockFetch(() => json({}, 500));
  assert.equal(await listPublicPosts("FREE", 0), null);
});

test("listPublicPostIds: maxPages까지, updatedAt 없으면 createdAt, 제목·요약 포함", async () => {
  const calls = mockFetch((url) => {
    const page = Number(new URL(url).searchParams.get("page"));
    return json({
      success: true,
      message: "",
      data: {
        content: [
          { id: page * 10 + 1, title: "t1", contentSummary: "s1", createdAt: "c1", updatedAt: "u1" },
          { id: page * 10 + 2, title: "t2", contentSummary: "", createdAt: "c2" },
        ],
        page,
        size: 2,
        totalElements: 8,
        totalPages: 4,
      },
    });
  });
  const out = await listPublicPostIds("REVIEW", 2);
  assert.deepEqual(out, [
    { id: 1, updatedAt: "u1", title: "t1", summary: "s1" },
    { id: 2, updatedAt: "c2", title: "t2", summary: "" },
    { id: 11, updatedAt: "u1", title: "t1", summary: "s1" },
    { id: 12, updatedAt: "c2", title: "t2", summary: "" },
  ]);
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /\/community\/REVIEW\/posts\?/);
});

test("listPublicPostIds: 실패 시 빈 배열, 끝 페이지에서 멈춤", async () => {
  mockFetch(() => json({}, 500));
  assert.deepEqual(await listPublicPostIds("FREE", 3), []);
  const calls = mockFetch(() => json({ content: [{ id: 1, createdAt: "c" }], totalPages: 1 }));
  assert.equal((await listPublicPostIds("FREE", 5)).length, 1);
  assert.equal(calls.length, 1);
});

test("getPublicSites: 50쪽을 넘어도 totalPages까지 모두 모은다", async () => {
  const calls = mockFetch((url) => {
    const page = Number(new URL(url).searchParams.get("page"));
    return json({ content: [{ id: page }], page, size: 1, totalElements: 120, totalPages: 120 });
  });
  const sites = await getPublicSites();
  assert.equal(sites.length, 120);
  assert.equal(sites[119].id, 119);
  assert.equal(calls.length, 120);
});

test("getPublicSites: 두 번째 쪽이 실패하면 부분 결과 없이 []", async () => {
  mockFetch((url) => {
    const page = Number(new URL(url).searchParams.get("page"));
    if (page === 1) return json({}, 500);
    return json({ content: [{ id: 1 }], totalPages: 3 });
  });
  assert.deepEqual(await getPublicSites(), []);
});

test("listPublicPostIds: totalPages가 커도 호출자의 maxPages에서 멈춘다", async () => {
  const calls = mockFetch((url) => {
    const page = Number(new URL(url).searchParams.get("page"));
    return json({ content: [{ id: page, createdAt: "c" }], totalPages: 100 });
  });
  const out = await listPublicPostIds("EDUCATION", 3);
  assert.equal(out.length, 3);
  assert.equal(calls.length, 3);
});

test("listPublicPostIds: 호출자 상한이 1000쪽을 넘어도 잘리지 않는다", async () => {
  const calls = mockFetch((url) => {
    const page = Number(new URL(url).searchParams.get("page"));
    return json({ content: [{ id: page, createdAt: "c" }], totalPages: 1005 });
  });
  const out = await listPublicPostIds("FREE", 1005);
  assert.equal(out.length, 1005);
  assert.equal(calls.length, 1005);
});

test("getPublicSiteResult: 200 found, 404 not-found, 500·네트워크 오류·타임아웃 error", async () => {
  const site = { id: 1, name: "a", latitude: 37, longitude: 127 };
  mockFetch(() => json({ success: true, data: site }));
  assert.deepEqual(await getPublicSiteResult(1), { kind: "found", site });
  mockFetch(() => json({ message: "x" }, 404));
  assert.deepEqual(await getPublicSiteResult(1), { kind: "not-found" });
  mockFetch(() => json({}, 500));
  assert.deepEqual(await getPublicSiteResult(1), { kind: "error" });
  mockFetch(() => { throw new TypeError("network"); });
  assert.deepEqual(await getPublicSiteResult(1), { kind: "error" });
  const old = publicFetchSettings.timeoutMs;
  publicFetchSettings.timeoutMs = 20;
  try {
    mockFetch((_u, init) => new Promise<Response>((_res, rej) => {
      init?.signal?.addEventListener("abort", () => rej(new Error("aborted")));
    }));
    assert.deepEqual(await getPublicSiteResult(1), { kind: "error" });
  } finally {
    publicFetchSettings.timeoutMs = old;
  }
});

test("getPublicSiteResult: 200 이어도 본문·data 가 null 이거나 객체가 아니면 error(404 만 not-found)", async () => {
  mockFetch(() => json(null));
  assert.deepEqual(await getPublicSiteResult(1), { kind: "error" });
  mockFetch(() => json({ success: true, data: null }));
  assert.deepEqual(await getPublicSiteResult(1), { kind: "error" });
  mockFetch(() => json("oops"));
  assert.deepEqual(await getPublicSiteResult(1), { kind: "error" });
});

test("getPublicSiteResult: data 가 없거나 관측지 모양이 아닌 200 은 error", async () => {
  for (const body of [{ success: true }, { data: {} }, { data: { id: 1, name: "" , latitude: 1, longitude: 2 } }, { data: { id: "1", name: "a", latitude: 1, longitude: 2 } }]) {
    mockFetch(() => json(body));
    assert.deepEqual(await getPublicSiteResult(1), { kind: "error" });
  }
});

test("getPublicPostResult: found / 404 not-found / 오류·글 모양이 아닌 200 은 error", async () => {
  const { getPublicPostResult } = await import("./public-server.ts");
  const post = { id: 3, type: "FREE", title: "제목", content: "x" };
  mockFetch(() => json({ success: true, data: post }));
  assert.deepEqual(await getPublicPostResult(3), { kind: "found", post });
  mockFetch(() => json({}, 404));
  assert.deepEqual(await getPublicPostResult(3), { kind: "not-found" });
  mockFetch(() => json({}, 500));
  assert.deepEqual(await getPublicPostResult(3), { kind: "error" });
  mockFetch(() => { throw new TypeError("network"); });
  assert.deepEqual(await getPublicPostResult(3), { kind: "error" });
  for (const body of [{ data: {} }, { data: { id: "3", type: "FREE", title: "t" } }, { data: { id: 3, type: "FREE" } }, { data: { id: 3, title: "t" } }]) {
    mockFetch(() => json(body));
    assert.deepEqual(await getPublicPostResult(3), { kind: "error" });
  }
});

test("fetch 재검증 주기: 기본 600초, 요청하면 3600초", async () => {
  const rev = (init?: RequestInit) => (init as { next?: { revalidate?: number } }).next?.revalidate;
  const empty = () => json({ content: [], totalPages: 0 });
  let calls = mockFetch(empty);
  await getPublicSites();
  await listPublicPostIds("FREE", 2);
  assert.deepEqual(calls.map((c) => rev(c.init)), [600, 600]);
  calls = mockFetch(empty);
  await getPublicSites(3600);
  await listPublicPostIds("FREE", 2, 3600);
  assert.deepEqual(calls.map((c) => rev(c.init)), [3600, 3600]);
});
