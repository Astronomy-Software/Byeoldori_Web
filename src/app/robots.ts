import type { MetadataRoute } from "next";
import { siteUrl } from "@/lib/seo";


export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      allow: "/",
      // 인증·개인 영역은 크롤링 제외
      disallow: [
        "/login",
        "/signup",
        "/find-email",
        "/reset-password",
        "/onboarding",
        "/mypage",
        "/home",
        "/admin",
        "/community/*/new",
        "/community/*/*/edit",
        "/auth/",
        "/api/",
      ],
    },
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
