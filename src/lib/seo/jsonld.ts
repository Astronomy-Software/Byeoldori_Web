import type { ObservationSiteDetail, PostDetailResponse } from "@/types/api";

// 서버가 주소·설명을 주면 함께 싣는다(현재 응답에는 없을 수 있어 선택).
export type SiteJsonLdInput = ObservationSiteDetail & {
  address?: string | null;
  description?: string | null;
};

export function siteJsonLd(site: SiteJsonLdInput, url: string): Record<string, unknown> {
  const obj: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "TouristAttraction",
    name: site.name,
    url,
    geo: {
      "@type": "GeoCoordinates",
      latitude: site.latitude,
      longitude: site.longitude,
    },
  };
  if (site.address) obj.address = site.address;
  if (site.description) obj.description = site.description;
  return obj;
}

// 작성자는 닉네임만 쓴다(이메일·회원 번호 등 개인 정보는 싣지 않는다).
export function postJsonLd(post: PostDetailResponse, url: string): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: post.title,
    url,
    author: { "@type": "Person", name: post.authorNickname ?? "별도리 회원" },
    datePublished: post.createdAt,
    dateModified: post.updatedAt,
  };
}

// <script type="application/ld+json"> 안에 넣을 문자열. 사용자 글의 < 가 script 를 닫지 못하게 이스케이프한다.
export function jsonLdScript(obj: unknown): string {
  return JSON.stringify(obj).replace(/</g, "\\u003c");
}
