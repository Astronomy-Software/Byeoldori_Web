import { AuthGuard } from "@/components/auth-guard";
import { NavBar } from "@/components/nav-bar";
import { GlobalMascot } from "@/components/global-mascot";
import { InAppHistoryTracker } from "@/components/in-app-history-tracker";
import type { Metadata } from "next";

// 로그인해야 쓰는 화면들이다. 공개 /starmap의 NavBar 링크로 크롤러가 들어와도
// 로그인으로 넘어가는 빈 셸이 랜딩과 같은 메타로 색인되지 않게 막는다.
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default function MainLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <AuthGuard>
      <InAppHistoryTracker />
      {/* 키보드·스크린리더 사용자가 내비게이션을 건너뛰고 본문으로 갈 수 있게 한다(포커스될 때만 보임). */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-surface-1 focus:px-4 focus:py-2 focus:text-sm focus:text-text-primary focus:shadow-lg"
      >
        본문 바로가기
      </a>
      <div className="flex min-h-screen flex-col md:flex-row">
        {/* Desktop: 사이드 네비게이션 */}
        <aside className="hidden md:flex md:w-20 md:flex-shrink-0 md:bg-bg-section">
          <NavBar />
        </aside>

        {/* 메인 콘텐츠 */}
        <main id="main-content" tabIndex={-1} className="flex-1 overflow-y-auto pb-16 outline-none md:pb-0">
          {children}
        </main>

        {/* Mobile: 하단 네비게이션 */}
        <div className="md:hidden">
          <NavBar />
        </div>
      </div>

      {/* Live2D 마스코트 오버레이 (자체 캐릭터를 두는 화면에서는 렌더 안 함) */}
      <GlobalMascot />
    </AuthGuard>
  );
}
