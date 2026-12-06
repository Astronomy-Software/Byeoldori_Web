import { test } from "node:test";
import assert from "node:assert/strict";
import { distanceKm, formatCoords, formatDistance, nearestSites, siteDescription, siteFacts } from "./site-summary.ts";

const here = { id: 1, name: "우암산 전망대", latitude: 36.65, longitude: 127.505, reviewCount: 0, totalLikes: 0, averageScore: 0 };
const all = [
  { id: 1, name: "우암산 전망대", latitude: 36.65, longitude: 127.505 },
  { id: 2, name: "매봉산", latitude: 36.623, longitude: 127.475 },
  { id: 9, name: "영월 별마로 천문대", latitude: 37.198, longitude: 128.487 },
  { id: 4, name: "장구봉 공원", latitude: 36.623, longitude: 127.446 },
  { id: 14, name: "서귀포 천문 과학문화관", latitude: 33.289, longitude: 126.46 },
];

test("distanceKm: 하버사인 거리(서울-부산 약 325km)", () => {
  const d = distanceKm({ latitude: 37.5665, longitude: 126.978 }, { latitude: 35.1796, longitude: 129.0756 });
  assert.ok(d > 320 && d < 330, String(d));
  assert.equal(distanceKm(here, here), 0);
});

test("nearestSites: 자기 자신을 빼고 가까운 순으로 limit 개", () => {
  const n = nearestSites(here, all, 3);
  assert.deepEqual(n.map((s) => s.id), [2, 4, 9]);
  assert.ok(n[0].distanceKm < n[1].distanceKm);
  assert.equal(nearestSites(here, [all[0]]).length, 0);
});

test("formatDistance·formatCoords", () => {
  assert.equal(formatDistance(3.24), "3.2km");
  assert.equal(formatDistance(123.6), "124km");
  assert.equal(formatCoords(36.65003, 127.50494), "북위 36.650°, 동경 127.505°");
  assert.equal(formatCoords(-33.9, -70.1), "남위 33.900°, 서경 70.100°");
});

test("siteFacts: 리뷰가 없으면 리뷰 문장을 빼고, 있으면 평점과 함께 싣는다", () => {
  const nearby = nearestSites(here, all);
  const none = siteFacts(here, nearby).join(" ");
  assert.ok(none.startsWith("우암산 전망대 관측지는 북위 36.650°, 동경 127.505°에 있습니다."));
  assert.ok(!none.includes("리뷰"));
  assert.ok(none.includes("가까운 관측지는 매봉산(4.0km), 장구봉 공원("), none);
  const rated = siteFacts({ ...here, reviewCount: 3, averageScore: 4.25 }, []).join(" ");
  assert.ok(rated.includes("관측 리뷰 3개, 평균 평점 4.3점입니다."), rated);
  assert.ok(!rated.includes("가까운 관측지"));
});

test("siteDescription: 160자 이내, 관측지마다 다르다", () => {
  const a = siteDescription(here, nearestSites(here, all));
  const other = { ...here, id: 9, name: "영월 별마로 천문대", latitude: 37.198, longitude: 128.487 };
  const b = siteDescription(other, nearestSites(other, all));
  assert.ok(a.length <= 160 && b.length <= 160);
  assert.notEqual(a.replace("우암산 전망대", ""), b.replace("영월 별마로 천문대", ""));
});
