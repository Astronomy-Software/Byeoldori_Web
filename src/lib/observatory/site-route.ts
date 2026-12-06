import type { PublicSiteResult } from "@/lib/api/public-server";
import type { ObservationSiteDetail } from "@/types/api";
import { parseSiteId } from "./site-load.ts";

export type SiteRouteDecision =
  | { kind: "not-found" }
  | { kind: "render"; site: ObservationSiteDetail | null };

// 잘못된 id 와 확정된 404 만 notFound, 일시 오류는 초기 데이터 없이 렌더해 클라이언트가 다시 받게 한다.
export function decideSiteRoute(rawId: string, result: PublicSiteResult | null): SiteRouteDecision {
  if (parseSiteId(rawId) === null) return { kind: "not-found" };
  if (!result || result.kind === "error") return { kind: "render", site: null };
  if (result.kind === "not-found") return { kind: "not-found" };
  return { kind: "render", site: result.site };
}
