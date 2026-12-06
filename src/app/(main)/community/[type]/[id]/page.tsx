import { cache } from "react";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getPublicPostResult } from "@/lib/api/public-server";
import { pageMetadata, siteUrl } from "@/lib/seo";
import { jsonLdScript, postJsonLd } from "@/lib/seo/jsonld";
import { parseSiteId } from "@/lib/observatory/site-load";
import { canonicalPostPath, decidePostRoute, type PostRouteDecision } from "@/lib/community/post-route";
import { contentPlainText, descriptionFromContent } from "@/lib/community/plain-text";
import { isSearchEligiblePost } from "@/lib/community/post-quality";
import PostDetailClient from "./post-detail-client";

type Props = { params: Promise<{ type: string; id: string }> };

// 메타데이터와 본문이 한 요청 안에서 같은 결과를 쓰게 한다(따로 받으면 한쪽만 404 가 될 수 있다).
// 예외는 일시 오류로 본다(unavailable → 5xx).
const decide = cache(async (type: string, raw: string): Promise<PostRouteDecision> => {
  const id = parseSiteId(raw);
  if (id === null) return decidePostRoute(type, raw, null);
  try {
    return decidePostRoute(type, raw, await getPublicPostResult(id));
  } catch {
    return decidePostRoute(type, raw, null);
  }
});

const ROBOTS = { index: true, follow: true } as const;
// 자모만 친 제목·몇 글자뿐인 본문은 보여 주되 검색에는 내보내지 않는다(링크는 따라가게 둔다).
const LOW_QUALITY = { index: false, follow: true } as const;
const GENERIC_DESCRIPTION = "별도리 커뮤니티의 별 관측 이야기를 확인하세요.";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { type, id: raw } = await params;
  const decision = await decide(type, raw);
  // 없는 글은 본문의 notFound() 가 404, 일시 오류는 본문이 던져 5xx 가 된다. Next 가 4xx·5xx 응답에 robots noindex 를 직접 넣으므로
  // 레이아웃의 robots 는 비워 태그가 하나만 남게 한다.
  if (decision.kind !== "render") return { title: "커뮤니티 글", robots: null };
  const post = decision.post;
  const eligible = isSearchEligiblePost({
    type: post.type,
    title: post.title,
    plainContent: contentPlainText(post.content),
  });
  return {
    ...pageMetadata({
      title: post.title,
      description: descriptionFromContent(post.content, GENERIC_DESCRIPTION),
      path: canonicalPostPath(type, raw),
    }),
    robots: eligible ? ROBOTS : LOW_QUALITY,
  };
}

export default async function PostDetailPage({ params }: Props) {
  const { type, id: raw } = await params;
  const decision = await decide(type, raw);
  // 서버가 404 를 확정한 글도 HTTP 404. 작성자 본인의 임시저장 글은 같은 폴더의 not-found.tsx 가 로그인 토큰으로 다시 받아 보여 준다.
  if (decision.kind === "not-found") notFound();
  // 공개 API 일시 오류: 404·빈 200 대신 오류 화면((main)/error.tsx, 다시 시도)과 5xx 로 응답한다.
  if (decision.kind === "unavailable") throw new Error("글을 잠시 불러올 수 없습니다.");
  const post = decision.post;
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLdScript(postJsonLd(post, `${siteUrl}${canonicalPostPath(type, raw)}`)),
        }}
      />
      <PostDetailClient initialPost={post} />
    </>
  );
}
