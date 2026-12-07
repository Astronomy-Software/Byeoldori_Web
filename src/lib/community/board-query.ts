// 커뮤니티 목록의 탭·페이지·검색어를 URL 쿼리(?tab=free&page=2&q=...)와 맞춘다.
// URL에 두면 홈의 '더보기'가 원하는 탭을 열 수 있고, 글에서 뒤로 와도 위치가 유지된다.

export const COMMUNITY_TABS = ["review", "program", "free"] as const;
export type CommunityTab = (typeof COMMUNITY_TABS)[number];

export const DEFAULT_COMMUNITY_TAB: CommunityTab = "review";

import { MAX_KEYWORD_LENGTH, MAX_PAGE_INDEX } from "../public-list-limits.ts";

export { MAX_KEYWORD_LENGTH, MAX_PAGE_INDEX };

export interface CommunityQuery {
  tab: CommunityTab;
  page: number; // 0-based (URL에는 1-based로 쓴다)
  keyword: string;
}

interface ParamsLike {
  get(name: string): string | null;
}

export function isCommunityTab(v: unknown): v is CommunityTab {
  return (
    typeof v === "string" && (COMMUNITY_TABS as readonly string[]).includes(v)
  );
}

export function parseCommunityQuery(params: ParamsLike): CommunityQuery {
  const rawTab = params.get("tab");
  const tab = isCommunityTab(rawTab) ? rawTab : DEFAULT_COMMUNITY_TAB;
  const rawPage = Number(params.get("page"));
  const page =
    Number.isInteger(rawPage) && rawPage >= 1
      ? Math.min(rawPage - 1, MAX_PAGE_INDEX)
      : 0;
  const keyword = (params.get("q") ?? "").trim().slice(0, MAX_KEYWORD_LENGTH).trim();
  return { tab, page, keyword };
}

export function buildCommunityQuery(q: CommunityQuery): string {
  const params = new URLSearchParams();
  if (q.tab !== DEFAULT_COMMUNITY_TAB) params.set("tab", q.tab);
  if (q.page > 0) params.set("page", String(q.page + 1));
  const keyword = q.keyword.trim();
  if (keyword) params.set("q", keyword);
  return params.toString();
}

export function communityHref(tab: CommunityTab): string {
  const qs = buildCommunityQuery({ tab, page: 0, keyword: "" });
  return qs ? `/community?${qs}` : "/community";
}

export const COMMUNITY_TAB_LABELS: Record<CommunityTab, string> = {
  review: "관측 리뷰",
  program: "교육 프로그램",
  free: "자유게시판",
};

// 상세·수정 화면의 [type] 세그먼트(review|program|free)를 목록 탭으로 바꾼다.
// 서버 enum 이름(EDUCATION)으로 들어와도 교육 프로그램으로 본다. 모르는 값은 자유게시판.
export function routeTypeToTab(routeType: string): CommunityTab {
  const t = routeType.toLowerCase();
  if (t === "education") return "program";
  return isCommunityTab(t) ? t : "free";
}

// 목록 탭 → 서버 게시판 유형.
export function tabToBoardKind(tab: CommunityTab): "FREE" | "REVIEW" | "EDUCATION" {
  return tab === "program" ? "EDUCATION" : tab === "review" ? "REVIEW" : "FREE";
}
