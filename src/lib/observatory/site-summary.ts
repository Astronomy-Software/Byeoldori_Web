// 관측지 상세(/observatory/[id])의 서버 렌더 설명문과 '가까운 관측지' 목록을 만든다.
// 공개 API 가 주는 사실(이름·좌표·리뷰 수·평점)과 다른 관측지까지의 거리만 쓴다.
import type { ObservationSite, ObservationSiteDetail } from "../../types/api.ts";
import { truncateDescription } from "../community/plain-text.ts";

export interface NearbySite {
  id: number;
  name: string;
  distanceKm: number;
}

const EARTH_RADIUS_KM = 6371;

export function distanceKm(a: { latitude: number; longitude: number }, b: { latitude: number; longitude: number }): number {
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(b.latitude - a.latitude);
  const dLon = rad(b.longitude - a.longitude);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

// 자기 자신과 좌표가 잘못된 항목을 빼고 가까운 순으로 limit 개.
export function nearestSites(
  site: Pick<ObservationSite, "id" | "latitude" | "longitude">,
  all: Pick<ObservationSite, "id" | "name" | "latitude" | "longitude">[],
  limit = 4,
): NearbySite[] {
  return all
    .filter((s) => s.id !== site.id && Number.isFinite(s.latitude) && Number.isFinite(s.longitude))
    .map((s) => ({ id: s.id, name: s.name, distanceKm: distanceKm(site, s) }))
    .sort((a, b) => a.distanceKm - b.distanceKm || a.id - b.id)
    .slice(0, limit);
}

export function formatDistance(km: number): string {
  return km < 10 ? `${km.toFixed(1)}km` : `${Math.round(km)}km`;
}

// 북위 36.650°, 동경 127.505° (남위·서경도 처리)
export function formatCoords(lat: number, lon: number): string {
  const ns = lat >= 0 ? "북위" : "남위";
  const ew = lon >= 0 ? "동경" : "서경";
  return `${ns} ${Math.abs(lat).toFixed(3)}°, ${ew} ${Math.abs(lon).toFixed(3)}°`;
}

// 사실 문장 목록. 페이지 본문과 meta description 이 같은 내용을 쓴다.
export function siteFacts(site: ObservationSiteDetail, nearby: NearbySite[]): string[] {
  const facts = [
    `${site.name} 관측지는 ${formatCoords(site.latitude, site.longitude)}에 있습니다.`,
  ];
  if (site.reviewCount > 0) {
    const score = site.averageScore > 0 ? `, 평균 평점 ${site.averageScore.toFixed(1)}점` : "";
    facts.push(`관측 리뷰 ${site.reviewCount}개${score}입니다.`);
  }
  if (nearby.length > 0) {
    const list = nearby.slice(0, 2).map((n) => `${n.name}(${formatDistance(n.distanceKm)})`).join(", ");
    facts.push(`가까운 관측지는 ${list}입니다.`);
  }
  facts.push("실시간 날씨와 시간별 예보로 별 관측 적합도를 확인하세요.");
  return facts;
}

export function siteDescription(site: ObservationSiteDetail, nearby: NearbySite[], max = 160): string {
  return truncateDescription(siteFacts(site, nearby).join(" "), max);
}
