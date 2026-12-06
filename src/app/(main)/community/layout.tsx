import type { Metadata } from "next";
import { TITLE_TEMPLATE } from "@/lib/seo";

// 커뮤니티 아래 화면(작성·수정 등 클라이언트 화면 포함)의 기본 탭 제목. 템플릿을 다시 지정해야 글 상세 제목에도 " | 별도리" 가 붙는다.
export const metadata: Metadata = { title: { default: "커뮤니티", template: TITLE_TEMPLATE } };

export default function CommunityLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
