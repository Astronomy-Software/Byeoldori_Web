import type { PublicSiteResult } from "@/lib/api/public-server";
import type { ObservationSiteDetail } from "@/types/api";
import { parseSiteId } from "./site-load.ts";

export type SiteRouteDecision =
  | { kind: "not-found" }
  // 공개 API 가 5xx·타임아웃·네트워크 오류로 답하지 못함. 404 도 200 도 아닌 5xx(오류 화면·다시 시도)로 응답한다.
  | { kind: "unavailable" }
  | { kind: "render"; site: ObservationSiteDetail };

// 잘못된 id 와 확정된 404 만 notFound.
export function decideSiteRoute(rawId: string, result: PublicSiteResult | null): SiteRouteDecision {
  if (parseSiteId(rawId) === null) return { kind: "not-found" };
  if (!result || result.kind === "error") return { kind: "unavailable" };
  if (result.kind === "not-found") return { kind: "not-found" };
  return { kind: "render", site: result.site };
}
