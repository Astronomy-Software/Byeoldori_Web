// 서버 공개 목록 상한(PublicListLimits)과 맞춘다: 쪽 번호 0..1000(0-based), 검색어(앞뒤 공백 제외) 50자.
// 넘으면 서버가 400을 돌려 "불러오지 못함"만 반복되므로 URL·입력 단계에서 잘라 둔다.
export const MAX_PAGE_INDEX = 1000;
export const MAX_KEYWORD_LENGTH = 50;
