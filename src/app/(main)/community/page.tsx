import type { Metadata } from "next";
import { pageMetadata } from "@/lib/seo";
import CommunityListClient from "./community-list-client";

export const metadata: Metadata = {
  ...pageMetadata({
    title: "커뮤니티",
    description: "관측 리뷰, 교육 프로그램, 자유게시판에서 별 관측 이야기를 나눠 보세요.",
    path: "/community",
  }),
  robots: { index: true, follow: true },
};

// 글 목록은 로그인 없이 클라이언트가 불러온다. 개별 글 발견은 사이트맵이 맡는다.
export default function CommunityPage() {
  return <CommunityListClient />;
}
