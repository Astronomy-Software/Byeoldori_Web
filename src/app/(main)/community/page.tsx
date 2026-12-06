import type { Metadata } from "next";
import { listPublicPosts } from "@/lib/api/public-server";
import { parseCommunityQuery, tabToBoardKind } from "@/lib/community/board-query";
import { pageMetadata } from "@/lib/seo";
import CommunityListClient, { type InitialBoard } from "./community-list-client";

export const metadata: Metadata = {
  ...pageMetadata({
    title: "커뮤니티",
    description: "관측 리뷰, 교육 프로그램, 자유게시판에서 별 관측 이야기를 나눠 보세요.",
    path: "/community",
  }),
  robots: { index: true, follow: true },
};

type Props = { searchParams: Promise<Record<string, string | string[] | undefined>> };

// 첫 화면의 글 목록(검색어 없는 보드·쪽)을 서버에서 받아 HTML 에 링크가 들어가게 한다.
// 실패하거나 검색 중이면 초기 데이터 없이 렌더하고 클라이언트가 받는다.
export default async function CommunityPage({ searchParams }: Props) {
  const sp = await searchParams;
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;
  const query = parseCommunityQuery({ get: (name) => first(sp[name]) });
  let initialBoard: InitialBoard | undefined;
  if (query.keyword === "") {
    const kind = tabToBoardKind(query.tab);
    try {
      const r = await listPublicPosts(kind, query.page);
      if (r) initialBoard = { kind, page: query.page, ...r };
    } catch {
      initialBoard = undefined;
    }
  }
  return <CommunityListClient initialBoard={initialBoard} />;
}
