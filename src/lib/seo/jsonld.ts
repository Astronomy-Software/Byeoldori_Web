import type { ObservationSiteDetail, PostDetailResponse } from "@/types/api";
import { withKstOffset } from "../kst.ts";

// 주소(시·도, 도로명 등)는 서버가 줄 때만 싣는다(현재 응답에는 없어 선택).
export type SiteJsonLdInput = ObservationSiteDetail & {
  region?: string | null;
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
  if (site.region || site.address) {
    obj.address = {
      "@type": "PostalAddress",
      addressCountry: "KR",
      ...(site.region && { addressRegion: site.region }),
      ...(site.address && { streetAddress: site.address }),
    };
  }
  if (site.description) obj.description = site.description;
  return obj;
}

// 작성자는 닉네임만 쓴다(이메일·회원 번호 등 개인 정보는 싣지 않는다).
// 서버 시각은 시간대 없는 KST 라 +09:00 을 붙여 검색엔진이 UTC 로 오해하지 않게 한다.
export function postJsonLd(post: PostDetailResponse, url: string): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "Article",
    headline: post.title,
    url,
    author: { "@type": "Person", name: post.authorNickname ?? "별도리 회원" },
    datePublished: post.createdAt ? withKstOffset(post.createdAt) : post.createdAt,
    dateModified: post.updatedAt ? withKstOffset(post.updatedAt) : post.updatedAt,
  };
}

// 홈(/)의 사이트·운영 주체 정보.
export function siteGraphJsonLd(opts: { siteUrl: string; name: string; description: string; logoPath: string }): Record<string, unknown> {
  const home = `${opts.siteUrl}/`;
  const orgId = `${home}#organization`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": orgId,
        name: opts.name,
        url: home,
        logo: `${opts.siteUrl}${opts.logoPath}`,
      },
      {
        "@type": "WebSite",
        "@id": `${home}#website`,
        name: opts.name,
        url: home,
        description: opts.description,
        inLanguage: "ko-KR",
        publisher: { "@id": orgId },
      },
    ],
  };
}

// <script type="application/ld+json"> 안에 넣을 문자열. 사용자 글의 < 가 script 를 닫지 못하게 이스케이프한다.
export function jsonLdScript(obj: unknown): string {
  return JSON.stringify(obj).replace(/</g, "\\u003c");
}
