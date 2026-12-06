import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import {
  getPublicSiteResult,
  getPublicSites,
  type PublicSiteResult,
} from "@/lib/api/public-server";
import { pageMetadata, siteUrl } from "@/lib/seo";
import { jsonLdScript, siteJsonLd } from "@/lib/seo/jsonld";
import { parseSiteId } from "@/lib/observatory/site-load";
import { decideSiteRoute } from "@/lib/observatory/site-route";
import {
  formatDistance,
  nearestSites,
  siteDescription,
  siteFacts,
  type NearbySite,
} from "@/lib/observatory/site-summary";
import type { ObservationSiteDetail } from "@/types/api";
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

// 가까운 관측지 링크·설명용. 목록을 못 받으면 빈 배열(가까운 관측지 없이 렌더).
async function loadNearby(site: ObservationSiteDetail): Promise<NearbySite[]> {
  try {
    return nearestSites(site, await getPublicSites());
  } catch {
    return [];
  }
}

const ROBOTS = { index: true, follow: true } as const;
const NO_INDEX = { index: false, follow: false } as const;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id: raw } = await params;
  const decision = decideSiteRoute(raw, await load(raw));
  const path = `/observatory/${raw}` as const;
  // 없는 관측지는 본문에서 notFound() 로 404 를 낸다. 메타는 색인 제외 하나로 통일한다.
  if (decision.kind === "not-found") return { title: "관측지를 찾을 수 없습니다", robots: NO_INDEX };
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
  const description = siteDescription(site, await loadNearby(site));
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
  const nearby = site ? await loadNearby(site) : [];
  return (
    <>
      {site && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: jsonLdScript(
              siteJsonLd(
                { ...site, description: siteDescription(site, nearby) },
                `${siteUrl}/observatory/${raw}`,
              ),
            ),
          }}
        />
      )}
      <ObservatoryDetailClient initialSite={site ?? undefined} />
      {site && (
        <section
          aria-label={`${site.name} 관측지 소개`}
          className="mx-auto max-w-2xl space-y-3 px-4 pb-8 text-sm text-text-secondary"
        >
          <h2 className="text-sm font-semibold text-text-primary">관측지 소개</h2>
          <p>{siteFacts(site, nearby).join(" ")}</p>
          {nearby.length > 0 && (
            <nav aria-label="가까운 관측지">
              <h2 className="mb-2 text-sm font-semibold text-text-primary">가까운 관측지</h2>
              <ul className="flex flex-wrap gap-x-4 gap-y-1">
                {nearby.map((n) => (
                  <li key={n.id}>
                    <Link
                      href={`/observatory/${n.id}`}
                      className="underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-2 focus-visible:outline-offset-2"
                    >
                      {n.name}
                    </Link>{" "}
                    <span className="font-mono text-xs text-text-tertiary">{formatDistance(n.distanceKm)}</span>
                  </li>
                ))}
              </ul>
            </nav>
          )}
          <p>
            <Link
              href="/observatory"
              className="text-interactive-link underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              전국 관측지 모두 보기
            </Link>
          </p>
        </section>
      )}
    </>
  );
}
