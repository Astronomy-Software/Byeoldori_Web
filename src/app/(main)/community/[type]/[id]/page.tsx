import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getPublicPostResult, type PublicPostResult } from "@/lib/api/public-server";
import { pageMetadata, siteUrl } from "@/lib/seo";
import { jsonLdScript, postJsonLd } from "@/lib/seo/jsonld";
import { parseSiteId } from "@/lib/observatory/site-load";
import { canonicalPostPath, decidePostRoute } from "@/lib/community/post-route";
import { descriptionFromContent } from "@/lib/community/plain-text";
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
const GENERIC_DESCRIPTION = "별도리 커뮤니티의 별 관측 이야기를 확인하세요.";

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { type, id: raw } = await params;
  const decision = decidePostRoute(type, raw, await load(raw));
  if (decision.kind === "not-found") return { robots: NO_INDEX };
  const path = canonicalPostPath(type, raw);
  const post = decision.post;
  if (!post) {
    return {
      ...pageMetadata({ title: "커뮤니티 글", description: GENERIC_DESCRIPTION, path }),
      robots: decision.indexable ? ROBOTS : NO_INDEX,
    };
  }
  return {
    ...pageMetadata({
      title: post.title,
      description: descriptionFromContent(post.content, GENERIC_DESCRIPTION),
      path,
    }),
    robots: ROBOTS,
  };
}

export default async function PostDetailPage({ params }: Props) {
  const { type, id: raw } = await params;
  const decision = decidePostRoute(type, raw, await load(raw));
  if (decision.kind === "not-found") notFound();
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
