import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { listPublicPosts, type BoardKind } from "@/lib/api/public-server";
import { parseCommunityQuery, tabToBoardKind } from "@/lib/community/board-query";
import { isSearchEligiblePost } from "@/lib/community/post-quality";
import { pageMetadata } from "@/lib/seo";
import { PageLoading } from "@/components/page-loading";
import type { PostSummary } from "@/types/api";
import CommunityListClient, { type InitialBoard } from "./community-list-client";

export const metadata: Metadata = {
  ...pageMetadata({
    title: "커뮤니티",
    description: "관측 리뷰, 교육 프로그램, 자유게시판에서 별 관측 이야기를 나눠 보세요.",
    path: "/community",
  }),
  robots: { index: true, follow: true },
};

type SearchParams = Record<string, string | string[] | undefined>;
type Props = { searchParams: Promise<SearchParams> };

// 탭과 상관없이 HTML 에 들어가는 게시판별 최근 글 링크(크롤러가 JS 없이 글을 찾게).
const LINK_BOARDS: { kind: BoardKind; label: string; segment: string }[] = [
  { kind: "EDUCATION", label: "교육 프로그램", segment: "program" },
  { kind: "REVIEW", label: "관측 리뷰", segment: "review" },
  { kind: "FREE", label: "자유게시판", segment: "free" },
];

async function firstPage(kind: BoardKind, page = 0) {
  try {
    return await listPublicPosts(kind, page);
  } catch {
    return null;
  }
}

function BoardLinks({ boards }: { boards: { label: string; segment: string; posts: PostSummary[] }[] }) {
  const shown = boards
    .map((b) => ({ ...b, posts: b.posts.filter((p) => isSearchEligiblePost({ type: p.type, title: p.title, plainContent: p.contentSummary })) }))
    .filter((b) => b.posts.length > 0);
  if (shown.length === 0) return null;
  return (
    <nav aria-label="게시판별 최근 글" className="mx-auto max-w-5xl space-y-4 px-4 py-6 text-sm md:px-6">
      {shown.map((b) => (
        <section key={b.segment}>
          <h2 className="mb-2 font-semibold">{b.label} 최근 글</h2>
          <ul className="flex flex-wrap gap-x-4 gap-y-1">
            {b.posts.map((p) => (
              <li key={p.id}>
                <Link
                  href={`/community/${b.segment}/${p.id}`}
                  className="underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-2 focus-visible:outline-offset-2"
                >
                  {p.title}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </nav>
  );
}

// 첫 화면의 글 목록(검색어 없는 보드·쪽)을 서버에서 받아 HTML 에 링크가 들어가게 한다.
// 실패하거나 검색 중이면 초기 데이터 없이 렌더하고 클라이언트가 받는다.
async function CommunityContent({ searchParams }: Props) {
  const sp = await searchParams;
  const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) ?? null;
  const query = parseCommunityQuery({ get: (name) => first(sp[name]) });
  const latest = await Promise.all(LINK_BOARDS.map((b) => firstPage(b.kind)));
  let initialBoard: InitialBoard | undefined;
  if (query.keyword === "") {
    const kind = tabToBoardKind(query.tab);
    const r =
      query.page === 0 ? latest[LINK_BOARDS.findIndex((b) => b.kind === kind)] : await firstPage(kind, query.page);
    if (r) initialBoard = { kind, page: query.page, ...r };
  }
  return (
    <>
      <CommunityListClient initialBoard={initialBoard} />
      <BoardLinks
        boards={LINK_BOARDS.map((b, i) => ({ label: b.label, segment: b.segment, posts: latest[i]?.posts ?? [] }))}
      />
    </>
  );
}

export default function CommunityPage({ searchParams }: Props) {
  return (
    <Suspense fallback={<PageLoading />}>
      <CommunityContent searchParams={searchParams} />
    </Suspense>
  );
}
