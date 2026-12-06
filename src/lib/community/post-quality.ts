// 검색에 내보내기엔 내용이 없는 글(자모만 친 제목, 몇 글자뿐인 본문 등)을 가린다.
// 글은 지우지 않고 그대로 보여 주되, 색인 제외(noindex)와 사이트맵 제외에만 쓴다.

// 한글 호환 자모(ㄱ-ㆎ)·문장부호·기호·공백뿐인 문자열.
const NO_WORDS = /^[\u3131-\u318E\s\p{P}\p{S}]*$/u;
const MIN_TITLE = 2;
const MIN_CONTENT = 10;

// plainContent 가 null/undefined 면 본문은 모르는 것으로 보고 제목만 본다(목록 응답처럼 본문이 없을 때).
export function isLowQualityPost(title: string, plainContent?: string | null): boolean {
  const t = title.trim();
  if ([...t].length < MIN_TITLE || NO_WORDS.test(t)) return true;
  if (plainContent == null) return false;
  return [...plainContent.replace(/\s+/g, " ").trim()].length < MIN_CONTENT;
}

// 상세 메타(noindex)·사이트맵·목록 링크가 함께 쓰는 하나의 판정.
// 목록 응답은 자유게시판 글에만 본문 요약(contentSummary, 본문 평문 앞부분)을 주고, 상세 조회는 조회수를 올리므로
// 사이트맵에서 글마다 상세를 받을 수 없다. 그래서 세 곳 모두 같은 입력(제목 + 자유게시판만 본문)으로 판정해 결과가 어긋나지 않게 한다.
export function isSearchEligiblePost(post: { type: string; title: string; plainContent?: string | null }): boolean {
  const content = post.type === "FREE" ? (post.plainContent ?? "") : null;
  return !isLowQualityPost(post.title, content);
}
