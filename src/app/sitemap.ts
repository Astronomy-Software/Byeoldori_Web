import type { MetadataRoute } from "next";
import { getPublicSites, listPublicPostIds } from "@/lib/api/public-server";
import { buildSitemapEntries, type SitemapPosts } from "@/lib/seo/sitemap-entries";

export const revalidate = 3600;

const MAX_POST_PAGES = 20;

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const [sites, review, free, education] = await Promise.all([
    getPublicSites().catch(() => []),
    listPublicPostIds("REVIEW", MAX_POST_PAGES).catch(() => []),
    listPublicPostIds("FREE", MAX_POST_PAGES).catch(() => []),
    listPublicPostIds("EDUCATION", MAX_POST_PAGES).catch(() => []),
  ]);
  const posts: SitemapPosts = { REVIEW: review, FREE: free, EDUCATION: education };
  return buildSitemapEntries(sites, posts, new Date());
}
