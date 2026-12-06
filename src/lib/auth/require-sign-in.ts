import { rememberReturnPath } from "./post-login.ts";

// 비로그인 사용자가 좋아요·댓글·글쓰기 같은 행동을 누르면 복귀 경로를 기억해 두고 로그인 화면으로 보낸다.
// 로그인 상태면 true(계속 진행), 아니면 false(호출한 쪽은 행동을 멈춘다).
export function requireSignIn(
  isSignedIn: boolean,
  path: string,
  go: (url: string) => void,
  storage?: Parameters<typeof rememberReturnPath>[1],
): boolean {
  if (isSignedIn) return true;
  rememberReturnPath(path, storage);
  go("/login");
  return false;
}
