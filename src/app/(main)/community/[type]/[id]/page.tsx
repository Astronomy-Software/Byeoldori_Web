import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getPublicPostResult, type PublicPostResult } from "@/lib/api/public-server";
import { pageMetadata, siteUrl } from "@/lib/seo";
import { jsonLdScript, postJsonLd } from "@/lib/seo/jsonld";
import { parseSiteId } from "@/lib/observatory/site-load";
import { canonicalPostPath, decidePostRoute, isMissingPost } from "@/lib/community/post-route";
import { contentPlainText, descriptionFromContent } from "@/lib/community/plain-text";
import { isLowQualityPost } from "@/lib/community/post-quality";
import PostDetailClient from "./post-detail-client";

type Props = { params: Promise<{ type: string; id: string }> };

// 서버 호출이 예외로 끝나도 렌더를 깨지 않는다(클라이언트가 마운트 후 다시 받는다).
async function load(raw: string): Promise<PublicPostResult | null> {
  const id = parseSiteId(raw);
  if (id === null) return null;
  try {
    return await getPublicPostResult(id);
  } catch {
    return null;
  }
}

const ROBOTS = { index: true, follow: true } as const;
const NO_INDEX = { index: false, follow: false } as const;
// 자모만 친 제목·몇 글자뿐인 본문은 보여 주되 검색에는 내보내지 않는다(링크는 따라가게 둔다).
const LOW_QUALITY = { index: false, follow: true } as const;
const GENERIC_DESCRIPTION = "별도리 커뮤니티의 별 관측 이야기를 확인하세요.";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { type, id: raw } = await params;
  const decision = decidePostRoute(type, raw, await load(raw));
  // 없는 글은 본문에서 notFound() 로 404 를 낸다. 메타는 색인 제외 하나로 통일한다.
  if (decision.kind === "not-found" || isMissingPost(decision)) {
    return { title: "글을 찾을 수 없습니다", robots: NO_INDEX };
  }
  const path = canonicalPostPath(type, raw);
  const post = decision.post;
  if (!post) {
    return {
      ...pageMetadata({ title: "커뮤니티 글", description: GENERIC_DESCRIPTION, path }),
      robots: ROBOTS,
    };
  }
  return {
    ...pageMetadata({
      title: post.title,
      description: descriptionFromContent(post.content, GENERIC_DESCRIPTION),
      path,
    }),
    robots: isLowQualityPost(post.title, contentPlainText(post.content)) ? LOW_QUALITY : ROBOTS,
  };
}

export default async function PostDetailPage({ params }: Props) {
  const { type, id: raw } = await params;
  const decision = decidePostRoute(type, raw, await load(raw));
  // 서버가 404 를 확정한 글도 HTTP 404 로 응답한다. 작성자 본인의 임시저장 글은 같은 폴더의 not-found.tsx 가 로그인 토큰으로 다시 받아 보여 준다.
  if (decision.kind === "not-found" || isMissingPost(decision)) notFound();
  const post = decision.post;
  return (
    <>
      {post && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: jsonLdScript(postJsonLd(post, `${siteUrl}${canonicalPostPath(type, raw)}`)),
          }}
        />
      )}
      <PostDetailClient initialPost={post ?? undefined} />
    </>
  );
}
