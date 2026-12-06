import type { PublicPostResult } from "@/lib/api/public-server";
import type { PostDetailResponse } from "@/types/api";
import { parseSiteId } from "../observatory/site-load.ts";

export type PostRouteDecision =
  | { kind: "not-found" }
  | { kind: "render"; post: PostDetailResponse | null };

// URL 의 [type] 세그먼트 → 서버 글 유형. program 은 education 과 같은 유형이다.
const ROUTE_TYPE: Record<string, string> = {
  review: "REVIEW",
  program: "EDUCATION",
  education: "EDUCATION",
  free: "FREE",
};

// 알 수 없는 유형·잘못된 id·확정된 404·유형 불일치만 notFound. 일시 오류는 초기 데이터 없이 렌더해 클라이언트가 다시 받게 한다.
export function decidePostRoute(
  rawType: string,
  rawId: string,
  result: PublicPostResult | null,
): PostRouteDecision {
  const expected = Object.hasOwn(ROUTE_TYPE, rawType) ? ROUTE_TYPE[rawType] : undefined;
  if (!expected || parseSiteId(rawId) === null) return { kind: "not-found" };
  if (!result || result.kind === "error") return { kind: "render", post: null };
  if (result.kind === "not-found") return { kind: "not-found" };
  if (result.post.type !== expected) return { kind: "not-found" };
  return { kind: "render", post: result.post };
}
