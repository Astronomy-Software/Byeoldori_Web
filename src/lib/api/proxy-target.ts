// /api/<경로> 요청을 백엔드 주소로 바꾼다(app/api/[...path]/route.ts).
// 앞의 "/api/" 만 떼고, 설정된 백엔드 origin 과 기본 경로(예: http://localhost:8080/api) 안에 머무는 주소만 돌려준다.
// "/api/" 로 시작하지 않거나 다른 origin·기본 경로 밖으로 풀리는 경로는 null.
export function buildUpstreamUrl(
  backendUrl: string,
  pathname: string,
  search: string,
): URL | null {
  if (!pathname.startsWith("/api/")) return null;

  let base: URL;
  try {
    base = new URL(backendUrl);
  } catch {
    return null;
  }
  const basePath = base.pathname.replace(/\/+$/, "");

  let url: URL;
  try {
    url = new URL(`${basePath}${pathname.slice("/api".length)}${search}`, base.origin);
  } catch {
    return null;
  }

  if (url.origin !== base.origin) return null;
  if (basePath && url.pathname !== basePath && !url.pathname.startsWith(`${basePath}/`)) {
    return null;
  }
  return url;
}
