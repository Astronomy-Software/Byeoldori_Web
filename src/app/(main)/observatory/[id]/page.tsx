import { cache, Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { getPublicSiteResult, getPublicSites } from "@/lib/api/public-server";
import { pageMetadata, siteUrl } from "@/lib/seo";
import { jsonLdScript, siteJsonLd } from "@/lib/seo/jsonld";
import { parseSiteId } from "@/lib/observatory/site-load";
import { decideSiteRoute, type SiteRouteDecision } from "@/lib/observatory/site-route";
import { formatDistance, nearestSites, siteDescription, siteFacts } from "@/lib/observatory/site-summary";
import type { ObservationSiteDetail } from "@/types/api";
import ObservatoryDetailClient from "./observatory-detail-client";

type Props = { params: Promise<{ id: string }> };

// 메타데이터와 본문이 한 요청 안에서 같은 결과를 쓰게 한다(따로 받으면 한쪽만 404 가 될 수 있다).
// 예외는 일시 오류로 본다(unavailable → 5xx).
const decide = cache(async (raw: string): Promise<SiteRouteDecision> => {
  const id = parseSiteId(raw);
  if (id === null) return decideSiteRoute(raw, null);
  try {
    return decideSiteRoute(raw, await getPublicSiteResult(id));
  } catch {
    return decideSiteRoute(raw, null);
  }
});

const ROBOTS = { index: true, follow: true } as const;

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id: raw } = await params;
  const decision = await decide(raw);
  // 없는 관측지는 본문의 notFound() 가 404, 일시 오류는 본문이 던져 5xx 가 된다. Next 가 4xx·5xx 응답에 robots noindex 를 직접 넣으므로
  // 레이아웃의 robots 는 비워 태그가 하나만 남게 한다.
  if (decision.kind !== "render") return { title: "관측지", robots: null };
  const site = decision.site;
  return {
    ...pageMetadata({
      title: `${site.name} 별 관측 정보`,
      description: siteDescription(site),
      path: `/observatory/${raw}`,
    }),
    robots: ROBOTS,
  };
}

// 가까운 관측지 링크. 전체 목록을 받아야 해서 상세 화면을 먼저 보내고 뒤이어 흘려 보낸다. 목록을 못 받으면 비운다.
async function NearbySites({ site }: { site: ObservationSiteDetail }) {
  let nearby: ReturnType<typeof nearestSites> = [];
  try {
    nearby = nearestSites(site, await getPublicSites());
  } catch {
    nearby = [];
  }
  if (nearby.length === 0) return null;
  return (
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
  );
}

export default async function ObservatoryDetailPage({ params }: Props) {
  const { id: raw } = await params;
  const decision = await decide(raw);
  if (decision.kind === "not-found") notFound();
  // 공개 API 일시 오류: 404·빈 200 대신 오류 화면((main)/error.tsx, 다시 시도)과 5xx 로 응답한다.
  if (decision.kind === "unavailable") throw new Error("관측지 정보를 잠시 불러올 수 없습니다.");
  const site = decision.site;
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: jsonLdScript(
            siteJsonLd({ ...site, description: siteDescription(site) }, `${siteUrl}/observatory/${raw}`),
          ),
        }}
      />
      <ObservatoryDetailClient initialSite={site} />
      <section
        aria-label={`${site.name} 관측지 소개`}
        className="mx-auto max-w-2xl space-y-3 px-4 pb-8 text-sm text-text-secondary"
      >
        <h2 className="text-sm font-semibold text-text-primary">관측지 소개</h2>
        <p>{siteFacts(site).join(" ")}</p>
        <Suspense fallback={null}>
          <NearbySites site={site} />
        </Suspense>
        <p>
          <Link
            href="/observatory"
            className="text-interactive-link underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            전국 관측지 모두 보기
          </Link>
        </p>
      </section>
    </>
  );
}
