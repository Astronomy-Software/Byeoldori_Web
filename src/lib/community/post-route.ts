import type { PublicPostResult } from "@/lib/api/public-server";
import type { PostDetailResponse } from "@/types/api";
import { parseSiteId } from "../observatory/site-load.ts";

export type PostRouteDecision =
  | { kind: "not-found" }
  // indexable=false: 서버가 404 를 확정했지만 작성자 본인의 임시저장일 수 있어 클라이언트가 로그인 토큰으로 다시 받는다.
  | { kind: "render"; post: PostDetailResponse | null; indexable: boolean };

// URL 의 [type] 세그먼트 → 서버 글 유형. program 은 education 과 같은 유형이다.
const ROUTE_TYPE: Record<string, string> = {
  review: "REVIEW",
  program: "EDUCATION",
  education: "EDUCATION",
  free: "FREE",
};

// 알 수 없는 유형·잘못된 id·유형 불일치만 notFound. 형식이 올바른 URL 의 확정된 404 는 색인 제외로 렌더해 작성자의 임시저장 글을 클라이언트가 받게 한다. 일시 오류는 초기 데이터 없이 렌더해 클라이언트가 다시 받게 한다.
export function decidePostRoute(
  rawType: string,
  rawId: string,
  result: PublicPostResult | null,
): PostRouteDecision {
  const expected = Object.hasOwn(ROUTE_TYPE, rawType) ? ROUTE_TYPE[rawType] : undefined;
  if (!expected || parseSiteId(rawId) === null) return { kind: "not-found" };
  if (!result || result.kind === "error") return { kind: "render", post: null, indexable: true };
  if (result.kind === "not-found") return { kind: "render", post: null, indexable: false };
  if (result.post.type !== expected) return { kind: "not-found" };
  return { kind: "render", post: result.post, indexable: true };
}

// HTTP 404 로 응답할지. 서버가 404 를 확정한 글(작성자의 임시저장일 수 있음)도 404 로 내고, 임시저장은 not-found 화면이 로그인 토큰으로 다시 받는다.
export function isMissingPost(d: PostRouteDecision): boolean {
  return d.kind === "not-found" || (!d.post && !d.indexable);
}

// 교육 글은 /community/education/{id} 와 /community/program/{id} 양쪽에서 열리므로 대표 주소는 program 으로 통일한다.
export function canonicalPostPath(rawType: string, rawId: string): `/${string}` {
  return `/community/${rawType === "education" ? "program" : rawType}/${rawId}`;
}
