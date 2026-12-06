import type { PublicPostResult } from "@/lib/api/public-server";
import type { PostDetailResponse } from "@/types/api";
import { parseSiteId } from "../observatory/site-load.ts";

export type PostRouteDecision =
  // 알 수 없는 유형·잘못된 id·유형 불일치·서버가 확정한 404. 작성자 본인의 임시저장 글은 not-found 화면이 로그인 토큰으로 다시 받는다.
  | { kind: "not-found" }
  // 공개 API 가 5xx·타임아웃·네트워크 오류로 답하지 못함. 404 도 200 도 아닌 5xx(오류 화면·다시 시도)로 응답한다.
  | { kind: "unavailable" }
  | { kind: "render"; post: PostDetailResponse };

// URL 의 [type] 세그먼트 → 서버 글 유형. program 은 education 과 같은 유형이다.
const ROUTE_TYPE: Record<string, string> = {
  review: "REVIEW",
  program: "EDUCATION",
  education: "EDUCATION",
  free: "FREE",
};

export function decidePostRoute(
  rawType: string,
  rawId: string,
  result: PublicPostResult | null,
): PostRouteDecision {
  const expected = Object.hasOwn(ROUTE_TYPE, rawType) ? ROUTE_TYPE[rawType] : undefined;
  if (!expected || parseSiteId(rawId) === null) return { kind: "not-found" };
  if (!result || result.kind === "error") return { kind: "unavailable" };
  if (result.kind === "not-found") return { kind: "not-found" };
  if (result.post.type !== expected) return { kind: "not-found" };
  return { kind: "render", post: result.post };
}

// 교육 글은 /community/education/{id} 와 /community/program/{id} 양쪽에서 열리므로 대표 주소는 program 으로 통일한다.
export function canonicalPostPath(rawType: string, rawId: string): `/${string}` {
  return `/community/${rawType === "education" ? "program" : rawType}/${rawId}`;
}
