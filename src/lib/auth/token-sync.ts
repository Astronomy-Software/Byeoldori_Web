// 다른 탭에서 액세스 토큰이 바뀌었을 때(storage 이벤트) 이 탭이 할 일을 정한다.
// - 토큰이 지워짐(다른 탭에서 로그아웃·세션 만료) → 이 탭도 로그아웃 상태로 내린다.
// - 다른 계정의 토큰으로 바뀜(다른 탭에서 다른 계정으로 로그인) → 사용자 정보를 다시 불러온다.
// - 같은 계정의 토큰 갱신(refresh) → 할 일 없음.

export type TokenChangeAction = "sign-out" | "reload-user" | "ignore";

export interface TokenChange {
  // StorageEvent.key — localStorage.clear() 때는 null
  key: string | null;
  oldValue: string | null;
  newValue: string | null;
}

// JWT payload 의 sub(서버는 이메일을 넣는다)를 꺼낸다. 형식이 다르면 null.
export function jwtSubject(token: string | null | undefined): string | null {
  if (!token) return null;
  const parts = token.trim().split(".");
  if (parts.length !== 3) return null;
  try {
    const b64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
    const bin = atob(padded);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const payload = JSON.parse(new TextDecoder().decode(bytes)) as { sub?: unknown };
    return typeof payload.sub === "string" && payload.sub ? payload.sub : null;
  } catch {
    return null;
  }
}

export function decideTokenChange(
  change: TokenChange,
  tokenKey: string,
  state: { isSignedIn: boolean; userEmail: string | null },
): TokenChangeAction {
  // 다른 키의 변경은 무시. key=null(clear)은 토큰도 지워진 것으로 본다.
  if (change.key !== null && change.key !== tokenKey) return "ignore";
  const newValue = change.key === null ? null : change.newValue;
  // 이 탭이 로그인 상태가 아니면 손대지 않는다(로그인 화면 등은 각자 흐름을 따른다).
  if (!state.isSignedIn) return "ignore";
  if (!newValue) return "sign-out";
  if (newValue === change.oldValue) return "ignore";
  // 같은 계정의 토큰 갱신이면 그대로 둔다. 계정을 알 수 없으면 안전하게 다시 불러온다.
  const sub = jwtSubject(newValue);
  if (sub && state.userEmail && sub === state.userEmail) return "ignore";
  return "reload-user";
}
