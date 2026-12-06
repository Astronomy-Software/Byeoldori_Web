import type { MetadataRoute } from "next";
import { getPublicSites, listPublicPostIds } from "@/lib/api/public-server";
import { buildSitemapEntries, type SitemapPosts } from "@/lib/seo/sitemap-entries";

// OpenNext 의 증분 캐시는 읽기 전용이라 revalidate 가 저장되지 않고, 빌드 시점에 API 가 닫혀 있으면 상세 주소 없는 사이트맵이 굳는다. 요청마다 새로 만든다.
export const dynamic = "force-dynamic";

const MAX_POST_PAGES = 20;
const FETCH_REVALIDATE = 0;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [sites, review, free, education] = await Promise.all([
    getPublicSites(FETCH_REVALIDATE).catch(() => []),
    listPublicPostIds("REVIEW", MAX_POST_PAGES, FETCH_REVALIDATE).catch(() => []),
    listPublicPostIds("FREE", MAX_POST_PAGES, FETCH_REVALIDATE).catch(() => []),
    listPublicPostIds("EDUCATION", MAX_POST_PAGES, FETCH_REVALIDATE).catch(() => []),
  ]);
  const posts: SitemapPosts = { REVIEW: review, FREE: free, EDUCATION: education };
  return buildSitemapEntries(sites, posts, new Date());
}
