import type { MetadataRoute } from "next";
import type { ObservationSite } from "../../types/api.ts";
import { siteUrl } from "../seo.ts";
import { withKstOffset } from "../kst.ts";
import { isSearchEligiblePost } from "../community/post-quality.ts";

export interface SitemapPostRef {
  id: number;
  updatedAt?: string;
  // 목록 응답의 제목·요약. 제목이 있으면 상세 noindex 와 같은 판정(isSearchEligiblePost)으로 거른다.
  title?: string;
  summary?: string;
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

// 서버 시각은 시간대 없는 KST 다. 모르거나 잘못된 값이면 lastmod 를 생략한다(요청 시각을 넣으면 의미가 없다).
function modified(updatedAt: string | undefined): Date | undefined {
  if (!updatedAt) return undefined;
  const d = new Date(withKstOffset(updatedAt));
  return Number.isNaN(d.getTime()) ? undefined : d;
}

function ineligible(type: keyof SitemapPosts, p: SitemapPostRef): boolean {
  return p.title !== undefined && !isSearchEligiblePost({ type, title: p.title, plainContent: p.summary });
}

// 고정 페이지·관측지는 실제 수정 시각을 알 수 없어 lastmod 를 싣지 않는다.
export function buildSitemapEntries(
  sites: Pick<ObservationSite, "id">[],
  posts: SitemapPosts,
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
    add(r.path, { changeFrequency: r.changeFrequency, priority: r.priority });
  }
  for (const s of sites) {
    add(`/observatory/${s.id}`, { changeFrequency: "weekly", priority: 0.6 });
  }
  for (const type of Object.keys(POST_SEGMENT) as (keyof SitemapPosts)[]) {
    for (const p of posts[type]) {
      if (ineligible(type, p)) continue;
      const lastModified = modified(p.updatedAt);
      add(`/community/${POST_SEGMENT[type]}/${p.id}`, {
        ...(lastModified && { lastModified }),
        changeFrequency: "weekly",
        priority: 0.5,
      });
    }
  }
  return entries;
}
