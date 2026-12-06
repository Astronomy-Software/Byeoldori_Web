import { Suspense } from "react";
import Link from "next/link";
import type { Metadata } from "next";
import { getPublicSites } from "@/lib/api/public-server";
import { pageMetadata } from "@/lib/seo";
import ObservatoryListClient from "./observatory-list-client";

export const metadata: Metadata = {
  ...pageMetadata({
    title: "관측지",
    description:
      "전국 별 관측지와 천문대의 위치를 지도에서 찾고, 관측지마다 실시간 날씨와 시간별 예보, 별 관측 적합도, 관측 리뷰를 확인하세요.",
    path: "/observatory",
  }),
  robots: { index: true, follow: true },
};

// 관측지 이름·링크 목록(크롤러용). 지도 화면은 먼저 보여 주고 목록은 받아지는 대로 흘려 보낸다.
async function SiteLinks() {
  let sites: Awaited<ReturnType<typeof getPublicSites>> = [];
  try {
    sites = await getPublicSites();
  } catch {
    sites = [];
  }
  if (sites.length === 0) return null;
  return (
    <nav aria-label="관측지 목록" className="mx-auto max-w-5xl px-4 py-6 text-sm">
      <h2 className="mb-2 font-semibold">관측지 목록</h2>
      <ul className="flex flex-wrap gap-x-4 gap-y-1">
        {sites.map((s) => (
          <li key={s.id}>
            <Link href={`/observatory/${s.id}`} className="underline-offset-2 hover:underline focus-visible:underline focus-visible:outline-2 focus-visible:outline-offset-2">{s.name}</Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export default function ObservatoryPage() {
  return (
    <>
      {/* 지도 화면에는 보이는 제목이 없어 화면 낭독기·검색엔진용 제목만 둔다 */}
      <h1 className="sr-only">전국 별 관측지</h1>
      <ObservatoryListClient />
      <Suspense fallback={null}>
        <SiteLinks />
      </Suspense>
    </>
  );
}
