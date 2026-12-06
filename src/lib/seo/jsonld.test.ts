import { test } from "node:test";
import assert from "node:assert/strict";
import type { PostDetailResponse } from "../../types/api.ts";
import { siteJsonLd, postJsonLd, jsonLdScript, siteGraphJsonLd } from "./jsonld.ts";

const site = { id: 3, name: "별마로 천문대", latitude: 37.1, longitude: 128.9, reviewCount: 2, totalLikes: 1, averageScore: 4.5 };

test("siteJsonLd: TouristAttraction 필드와 좌표", () => {
  const o = siteJsonLd({ ...site, region: "강원특별자치도", address: "영월군 김삿갓면", description: "맑은 하늘" }, "https://x.test/observatory/3") as Record<string, unknown>;
  assert.equal(o["@context"], "https://schema.org");
  assert.equal(o["@type"], "TouristAttraction");
  assert.equal(o.name, "별마로 천문대");
  assert.equal(o.url, "https://x.test/observatory/3");
  assert.deepEqual(o.geo, { "@type": "GeoCoordinates", latitude: 37.1, longitude: 128.9 });
  assert.deepEqual(o.address, {
    "@type": "PostalAddress",
    addressCountry: "KR",
    addressRegion: "강원특별자치도",
    streetAddress: "영월군 김삿갓면",
  });
  assert.equal(o.description, "맑은 하늘");
});

test("siteJsonLd: 시·도만 있으면 addressRegion 만 싣는다", () => {
  const o = siteJsonLd({ ...site, region: "충청북도" }, "https://x.test/observatory/3");
  assert.deepEqual(o.address, { "@type": "PostalAddress", addressCountry: "KR", addressRegion: "충청북도" });
});

test("siteJsonLd: 설명·주소가 없으면 키를 생략한다", () => {
  const o = siteJsonLd(site, "https://x.test/observatory/3");
  assert.ok(!("description" in o));
  assert.ok(!("address" in o));
});

test("postJsonLd: 닉네임만 작성자로 쓰고 이메일 등은 싣지 않는다", () => {
  const post = {
    id: 1, type: "FREE", title: "제목", content: "본문", authorId: 9, authorNickname: "별지기",
    createdAt: "2026-01-01T00:00:00", updatedAt: "2026-01-02T00:00:00",
    viewCount: 0, likeCount: 0, commentCount: 0, liked: false, images: [],
    email: "a@b.c",
  } as unknown as PostDetailResponse;
  const o = postJsonLd(post, "https://x.test/community/1") as Record<string, unknown>;
  assert.equal(o["@type"], "Article");
  assert.equal(o.headline, "제목");
  assert.deepEqual(o.author, { "@type": "Person", name: "별지기" });
  // 서버의 시간대 없는 KST 시각에 +09:00 을 붙인다
  assert.equal(o.datePublished, "2026-01-01T00:00:00+09:00");
  assert.equal(o.dateModified, "2026-01-02T00:00:00+09:00");
  const s = JSON.stringify(o);
  assert.ok(!s.includes("a@b.c"));
  assert.ok(!s.includes("authorId"));
});

test("jsonLdScript: < 를 이스케이프해 script 를 닫지 못하게 한다", () => {
  const s = jsonLdScript({ name: "</script><b>" });
  assert.ok(!s.includes("<"));
  assert.deepEqual(JSON.parse(s), { name: "</script><b>" });
});

test("siteGraphJsonLd: Organization·WebSite 를 한 그래프로 잇는다", () => {
  const o = siteGraphJsonLd({ siteUrl: "https://x.test", name: "별도리", description: "설명", logoPath: "/logo.png" });
  const graph = o["@graph"] as Record<string, unknown>[];
  assert.equal(o["@context"], "https://schema.org");
  const org = graph.find((g) => g["@type"] === "Organization")!;
  const web = graph.find((g) => g["@type"] === "WebSite")!;
  assert.equal(org.url, "https://x.test/");
  assert.equal(org.logo, "https://x.test/logo.png");
  assert.equal(web.name, "별도리");
  assert.equal(web.inLanguage, "ko-KR");
  assert.deepEqual(web.publisher, { "@id": org["@id"] });
});
