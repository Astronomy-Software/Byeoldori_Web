import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getPublicSite } from "@/lib/api/public-server";
import { pageMetadata, siteUrl } from "@/lib/seo";
import { jsonLdScript, siteJsonLd } from "@/lib/seo/jsonld";
import type { ObservationSiteDetail } from "@/types/api";
import ObservatoryDetailClient from "./observatory-detail-client";

type Props = { params: Promise<{ id: string }> };

function parseId(raw: string): number | null {
  return /^\d+$/.test(raw) ? Number(raw) : null;
}

// 서버 호출이 예외로 끝나도 렌더를 깨지 않는다(클라이언트가 마운트 후 다시 받는다).
async function loadSite(id: number): Promise<{ site: ObservationSiteDetail | null; failed: boolean }> {
  try {
    return { site: await getPublicSite(id), failed: false };
  } catch {
    return { site: null, failed: true };
  }
}

const ROBOTS = { index: true, follow: true } as const;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id: raw } = await params;
  const id = parseId(raw);
  const path = `/observatory/${raw}` as const;
  if (id === null) return { robots: ROBOTS };
  const { site } = await loadSite(id);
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
  const id = parseId(raw);
  if (id === null) notFound();
  const { site, failed } = await loadSite(id);
  if (!site && !failed) notFound();
  return (
    <>
      {site && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: jsonLdScript(siteJsonLd(site, `${siteUrl}/observatory/${id}`)),
          }}
        />
      )}
      <ObservatoryDetailClient initialSite={site ?? undefined} />
    </>
  );
}
