// 로그인 없이 볼 수 있는 경로(검색 노출용). 작성·수정 화면과 운영 화면은 제외한다.
// 커뮤니티 상세는 실제 게시글 유형(review|program|free, 서버 enum 이름 education)과 숫자 id만 공개한다.
const COMMUNITY_TYPES = new Set(["review", "program", "free", "education"]);

export function isPublicPath(pathname: string): boolean {
  const path = pathname.split(/[?#]/)[0].replace(/\/+$/, "");
  const segs = path.split("/").filter(Boolean);
  if (segs[0] === "observatory") return segs.length <= 2;
  if (segs[0] === "community") {
    if (segs.length === 1) return true;
    if (segs.length === 3) {
      return COMMUNITY_TYPES.has(segs[1].toLowerCase()) && /^\d+$/.test(segs[2]);
    }
  }
  return false;
}
