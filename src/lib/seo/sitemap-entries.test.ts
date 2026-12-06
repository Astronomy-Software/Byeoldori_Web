import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSitemapEntries } from "./sitemap-entries.ts";
import { siteUrl } from "../seo.ts";

const sites = [{ id: 3 }, { id: 4 }] as never[];
const posts = {
  REVIEW: [{ id: 10, updatedAt: "2026-12-01T00:00:00Z" }],
  FREE: [{ id: 11 }],
  EDUCATION: [{ id: 12 }],
};

test("관측지·글 주소를 포함한다(교육은 program 경로)", () => {
  const urls = buildSitemapEntries(sites, posts).map((e) => e.url);
  for (const p of [
    "/observatory",
    "/observatory/3",
    "/observatory/4",
    "/community",
    "/community/review/10",
    "/community/free/11",
    "/community/program/12",
  ]) {
    assert.ok(urls.includes(`${siteUrl}${p}`), p);
  }
});

test("updatedAt 이 있으면 lastModified 로 쓰고 없으면 생략", () => {
  const entries = buildSitemapEntries(sites, posts);
  const review = entries.find((e) => e.url.endsWith("/community/review/10"))!;
  const free = entries.find((e) => e.url.endsWith("/community/free/11"))!;
  assert.equal(new Date(review.lastModified as Date).toISOString(), "2026-12-01T00:00:00.000Z");
  assert.ok(!("lastModified" in free));
});

test("시간대 없는 서버 시각은 KST 로 읽는다", () => {
  const e = buildSitemapEntries([], { REVIEW: [{ id: 1, updatedAt: "2026-07-19T20:48:48.035589" }], FREE: [], EDUCATION: [] })
    .find((x) => x.url.endsWith("/review/1"))!;
  assert.equal(new Date(e.lastModified as Date).toISOString(), "2026-07-19T11:48:48.035Z");
});

test("고정 페이지·관측지는 lastModified 를 싣지 않는다", () => {
  for (const e of buildSitemapEntries(sites, posts)) {
    if (e.url.includes("/community/")) continue;
    assert.ok(!("lastModified" in e), e.url);
  }
});

test("API 실패([])면 고정 경로만", () => {
  const urls = buildSitemapEntries([], { REVIEW: [], FREE: [], EDUCATION: [] }).map((e) => e.url);
  assert.deepEqual(urls, [
    siteUrl,
    `${siteUrl}/starmap`,
    `${siteUrl}/observatory`,
    `${siteUrl}/community`,
    `${siteUrl}/privacy`,
    `${siteUrl}/terms`,
  ]);
});

test("중복이 없다", () => {
  const dup = buildSitemapEntries([{ id: 3 }, { id: 3 }] as never[], { REVIEW: [{ id: 1 }, { id: 1 }], FREE: [], EDUCATION: [] });
  const urls = dup.map((e) => e.url);
  assert.equal(new Set(urls).size, urls.length);
});

test("잘못된 updatedAt 은 lastModified 를 생략", () => {
  const e = buildSitemapEntries([], { REVIEW: [{ id: 1, updatedAt: "bad" }], FREE: [], EDUCATION: [] })
    .find((x) => x.url.endsWith("/review/1"))!;
  assert.ok(!("lastModified" in e));
});

test("상세 noindex 와 같은 판정: 제목은 모든 유형, 본문 요약은 자유게시판만 본다", () => {
  const urls = buildSitemapEntries([], {
    REVIEW: [
      { id: 25, title: "ㅁㄹㅇㄴ" },
      { id: 26, title: "은하수 관측 후기" },
    ],
    FREE: [
      { id: 30, title: "은하수 관측 후기", summary: "ㅂㅈㄷㄱ" },
      { id: 31, title: "은하수 관측 후기", summary: "" },
      { id: 32, title: "은하수 관측 후기", summary: "맑은 밤하늘에서 은하수를 봤어요." },
    ],
    EDUCATION: [{ id: 24, title: "ㅁㄴㅇㄹㅈㅂㄷㄱ" }, { id: 9 }],
  }).map((e) => e.url);
  assert.ok(!urls.includes(`${siteUrl}/community/review/25`));
  assert.ok(urls.includes(`${siteUrl}/community/review/26`));
  assert.ok(!urls.includes(`${siteUrl}/community/free/30`));
  assert.ok(!urls.includes(`${siteUrl}/community/free/31`));
  assert.ok(urls.includes(`${siteUrl}/community/free/32`));
  assert.ok(!urls.includes(`${siteUrl}/community/program/24`));
  assert.ok(urls.includes(`${siteUrl}/community/program/9`));
});
