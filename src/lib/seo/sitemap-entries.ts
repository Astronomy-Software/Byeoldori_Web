import type { MetadataRoute } from "next";
import type { ObservationSite } from "../../types/api.ts";
import { siteUrl } from "../seo.ts";

export interface SitemapPostRef {
  id: number;
  updatedAt?: string;
}

export interface SitemapPosts {
  REVIEW: SitemapPostRef[];
  FREE: SitemapPostRef[];
  EDUCATION: SitemapPostRef[];
}

type Entry = MetadataRoute.Sitemap[number];

const FIXED: { path: string; changeFrequency: Entry["changeFrequency"]; priority: number }[] = [
  { path: "/", changeFrequency: "weekly", priority: 1 },
  { path: "/starmap", changeFrequency: "weekly", priority: 0.8 },
  { path: "/observatory", changeFrequency: "weekly", priority: 0.8 },
  { path: "/community", changeFrequency: "weekly", priority: 0.8 },
  { path: "/privacy", changeFrequency: "yearly", priority: 0.3 },
  { path: "/terms", changeFrequency: "yearly", priority: 0.3 },
];

// 웹 주소의 [type] 세그먼트. 서버 enum EDUCATION 은 program 으로 서비스한다.
const POST_SEGMENT: Record<keyof SitemapPosts, string> = {
  REVIEW: "review",
  FREE: "free",
  EDUCATION: "program",
};

function modified(updatedAt: string | undefined, now: Date): Date {
  if (!updatedAt) return now;
  const d = new Date(updatedAt);
  return Number.isNaN(d.getTime()) ? now : d;
}

export function buildSitemapEntries(
  sites: Pick<ObservationSite, "id">[],
  posts: SitemapPosts,
  now: Date,
): MetadataRoute.Sitemap {
  const seen = new Set<string>();
  const entries: MetadataRoute.Sitemap = [];
  const add = (path: string, e: Omit<Entry, "url">) => {
    const url = `${siteUrl}${path === "/" ? "" : path}`;
    if (seen.has(url)) return;
    seen.add(url);
    entries.push({ url, ...e });
  };

  for (const r of FIXED) {
    add(r.path, { lastModified: now, changeFrequency: r.changeFrequency, priority: r.priority });
  }
  for (const s of sites) {
    add(`/observatory/${s.id}`, { lastModified: now, changeFrequency: "weekly", priority: 0.6 });
  }
  for (const type of Object.keys(POST_SEGMENT) as (keyof SitemapPosts)[]) {
    for (const p of posts[type]) {
      add(`/community/${POST_SEGMENT[type]}/${p.id}`, {
        lastModified: modified(p.updatedAt, now),
        changeFrequency: "weekly",
        priority: 0.5,
      });
    }
  }
  return entries;
}
