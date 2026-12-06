// 로그인 없이 볼 수 있는 경로(검색 노출용). 작성·수정 화면과 운영 화면은 제외한다.
const RESERVED_COMMUNITY_IDS = new Set(["author", "stats", "new"]);

export function isPublicPath(pathname: string): boolean {
  const path = pathname.split(/[?#]/)[0].replace(/\/+$/, "");
  const segs = path.split("/").filter(Boolean);
  if (segs[0] === "observatory") return segs.length <= 2;
  if (segs[0] === "community") {
    if (segs.length === 1) return true;
    if (segs.length === 3) return !RESERVED_COMMUNITY_IDS.has(segs[2]);
  }
  return false;
}
