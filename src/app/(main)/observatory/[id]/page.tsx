import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getPublicSiteResult, type PublicSiteResult } from "@/lib/api/public-server";
import { pageMetadata, siteUrl } from "@/lib/seo";
import { jsonLdScript, siteJsonLd } from "@/lib/seo/jsonld";
import { parseSiteId } from "@/lib/observatory/site-load";
import { decideSiteRoute } from "@/lib/observatory/site-route";
import ObservatoryDetailClient from "./observatory-detail-client";

type Props = { params: Promise<{ id: string }> };

// 서버 호출이 예외로 끝나도 렌더를 깨지 않는다(클라이언트가 마운트 후 다시 받는다).
async function load(raw: string): Promise<PublicSiteResult | null> {
  const id = parseSiteId(raw);
  if (id === null) return null;
  try {
    return await getPublicSiteResult(id);
  } catch {
    return null;
  }
}

const ROBOTS = { index: true, follow: true } as const;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id: raw } = await params;
  const decision = decideSiteRoute(raw, await load(raw));
  const path = `/observatory/${raw}` as const;
  if (decision.kind === "not-found") return { robots: ROBOTS };
  const site = decision.site;
  if (!site) {
    return {
      ...pageMetadata({
        title: "관측지",
        description: "별 관측지의 위치와 관측 적합도를 확인하세요.",
        path,
      }),
      robots: ROBOTS,
    };
  }
  const description = `${site.name} 관측지의 위치, 날씨와 별 관측 적합도 안내입니다.`.slice(0, 160);
  return {
    ...pageMetadata({ title: `${site.name} 별 관측 정보`, description, path }),
    robots: ROBOTS,
  };
}

export default async function ObservatoryDetailPage({ params }: Props) {
  const { id: raw } = await params;
  const decision = decideSiteRoute(raw, await load(raw));
  if (decision.kind === "not-found") notFound();
  const site = decision.site;
  return (
    <>
      {site && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: jsonLdScript(siteJsonLd(site, `${siteUrl}/observatory/${raw}`)),
          }}
        />
      )}
      <ObservatoryDetailClient initialSite={site ?? undefined} />
    </>
  );
}
