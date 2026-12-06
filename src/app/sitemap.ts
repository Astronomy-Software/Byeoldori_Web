import type { MetadataRoute } from "next";
import { getPublicSites, listPublicPostIds } from "@/lib/api/public-server";
import { buildSitemapEntries, type SitemapPosts } from "@/lib/seo/sitemap-entries";

export const revalidate = 3600;

const MAX_POST_PAGES = 20;
// 이 라우트의 revalidate 와 같게 맞춰 fetch 캐시가 더 짧게 재검증되지 않도록 한다.
const FETCH_REVALIDATE = 3600;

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
