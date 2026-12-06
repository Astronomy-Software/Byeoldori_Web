import type { Metadata } from "next";

// 프로덕션 정식 도메인. 프리뷰 등에서만 NEXT_PUBLIC_SITE_URL로 오버라이드한다.
// 값이 비었거나 끝에 / 가 붙어 있어도 깨지지 않게 정규화한다(빈 문자열이면 new URL 이 예외, 끝 / 는 //sitemap.xml).
export const siteUrl =
  (process.env.NEXT_PUBLIC_SITE_URL ?? "").trim().replace(/\/+$/, "") || "https://byeoldori.com";

export const SITE_NAME = "별도리";

// 하위 레이아웃이 제목을 문자열로 정하면 그 아래 페이지에는 템플릿이 이어지지 않는다(Next 메타데이터 규칙).
// 하위 레이아웃도 { default, template: TITLE_TEMPLATE } 로 써서 상세 페이지 <title> 에도 " | 별도리" 가 붙게 한다.
export const TITLE_TEMPLATE = `%s | ${SITE_NAME}`;

export const SITE_DESCRIPTION =
  "천체 관측 초보자를 위한 교육 플랫폼. 별지도, 관측지 추천, 커뮤니티를 제공합니다.";

// 404 화면 메타. 404 응답에는 Next 가 robots noindex 를 직접 넣으므로, 레이아웃의 robots 를 비워 태그가 하나만 남게 한다.
export const NOT_FOUND_METADATA: Metadata = {
  title: "페이지를 찾을 수 없습니다",
  robots: null,
};

// 공유 미리보기용 1200x630 이미지(public/og-image.jpg).
export const OG_IMAGE = {
  url: "/og-image.jpg",
  width: 1200,
  height: 630,
  alt: SITE_NAME,
} as const;

// Next metadata는 openGraph를 통째로 덮어쓰므로(필드 병합 없음),
// 하위 페이지가 og:image·siteName을 잃지 않게 공통 값을 여기서 함께 만든다.
export function pageMetadata(opts: {
  title: string;
  description: string;
  path: `/${string}`;
}): Metadata {
  return {
    title: opts.title,
    description: opts.description,
    alternates: { canonical: opts.path },
    openGraph: {
      type: "website",
      siteName: SITE_NAME,
      locale: "ko_KR",
      title: `${opts.title} | ${SITE_NAME}`,
      description: opts.description,
      url: opts.path,
      images: [OG_IMAGE],
    },
  };
}
