import { test } from "node:test";
import assert from "node:assert/strict";
import { buildSitemapEntries } from "./sitemap-entries.ts";
import { siteUrl } from "../seo.ts";

const now = new Date("2026-12-07T00:00:00Z");
const sites = [{ id: 3 }, { id: 4 }] as never[];
const posts = {
  REVIEW: [{ id: 10, updatedAt: "2026-12-01T00:00:00Z" }],
  FREE: [{ id: 11 }],
  EDUCATION: [{ id: 12 }],
};

test("관측지·글 주소를 포함한다(교육은 program 경로)", () => {
  const urls = buildSitemapEntries(sites, posts, now).map((e) => e.url);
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

test("updatedAt 이 있으면 lastModified 로 쓰고 없으면 now", () => {
  const entries = buildSitemapEntries(sites, posts, now);
  const review = entries.find((e) => e.url.endsWith("/community/review/10"))!;
  const free = entries.find((e) => e.url.endsWith("/community/free/11"))!;
  assert.equal(new Date(review.lastModified as Date).toISOString(), "2026-12-01T00:00:00.000Z");
  assert.equal(free.lastModified, now);
});

test("API 실패([])면 고정 경로만", () => {
  const urls = buildSitemapEntries([], { REVIEW: [], FREE: [], EDUCATION: [] }, now).map((e) => e.url);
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
  const dup = buildSitemapEntries([{ id: 3 }, { id: 3 }] as never[], { REVIEW: [{ id: 1 }, { id: 1 }], FREE: [], EDUCATION: [] }, now);
  const urls = dup.map((e) => e.url);
  assert.equal(new Set(urls).size, urls.length);
});

test("잘못된 updatedAt 은 now 로 대체", () => {
  const e = buildSitemapEntries([], { REVIEW: [{ id: 1, updatedAt: "bad" }], FREE: [], EDUCATION: [] }, now)
    .find((x) => x.url.endsWith("/review/1"))!;
  assert.equal(e.lastModified, now);
});
