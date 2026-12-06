import Link from "next/link";
import type { Metadata } from "next";
import { getPublicSites } from "@/lib/api/public-server";
import { pageMetadata } from "@/lib/seo";
import ObservatoryListClient from "./observatory-list-client";

export const metadata: Metadata = {
  ...pageMetadata({
    title: "관측지",
    description: "전국 별 관측지의 위치와 관측 적합도를 지도에서 확인하세요.",
    path: "/observatory",
  }),
  robots: { index: true, follow: true },
};

export default async function ObservatoryPage() {
  let sites: Awaited<ReturnType<typeof getPublicSites>> = [];
  try {
    sites = await getPublicSites();
  } catch {
    sites = [];
  }
  return (
    <>
      <ObservatoryListClient />
      {sites.length > 0 && (
        <nav aria-label="관측지 목록" className="sr-only">
          <ul>
            {sites.map((s) => (
              <li key={s.id}>
                <Link href={`/observatory/${s.id}`}>{s.name}</Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </>
  );
}
