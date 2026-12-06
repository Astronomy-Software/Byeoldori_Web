import type { Metadata } from "next";
import { TITLE_TEMPLATE } from "@/lib/seo";

// 관측지 아래 화면의 기본 탭 제목. 템플릿을 다시 지정해야 상세 페이지 제목에도 " | 별도리" 가 붙는다.
export const metadata: Metadata = { title: { default: "관측지", template: TITLE_TEMPLATE } };

export default function ObservatoryLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return children;
}
