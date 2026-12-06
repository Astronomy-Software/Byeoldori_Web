import { Loader2 } from "lucide-react";

// 화면 데이터를 서버에서 받는 동안 보여 주는 공통 로딩 표시.
export function PageLoading() {
  return (
    <div className="flex min-h-[60vh] flex-1 items-center justify-center">
      <Loader2 className="h-8 w-8 animate-spin text-purple-400" />
      <span className="sr-only">불러오는 중...</span>
    </div>
  );
}
