import type { Metadata } from "next";
import { SITE_DESCRIPTION, SITE_NAME, siteUrl } from "@/lib/seo";
import { jsonLdScript, siteGraphJsonLd } from "@/lib/seo/jsonld";
import LandingClient from "./landing-client";

// 제목·설명·공유 정보는 루트 레이아웃 기본값을 그대로 쓰고 대표 주소만 정한다.
export const metadata: Metadata = {
  alternates: { canonical: "/" },
};

export default function LandingPage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLdScript(
            siteGraphJsonLd({ siteUrl, name: SITE_NAME, description: SITE_DESCRIPTION, logoPath: "/byeoldori.png" }),
          ),
        }}
      />
      <LandingClient />
    </>
  );
}
