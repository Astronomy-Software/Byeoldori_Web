// 교육 프로그램 저작 화면의 로컬 초안(서버에 아직 저장 안 된 새 프로그램) 저장 키.
// 계정마다 키를 나눠, 같은 브라우저에서 다른 사람이 로그인해도 앞사람의 초안이 보이지 않게 한다.
export const AUTHORING_DRAFT_PREFIX = "byeoldori_authoring_draft";

export function authoringDraftKey(userId: number | string): string {
  return `${AUTHORING_DRAFT_PREFIX}:${userId}`;
}

type DraftStorage = Pick<Storage, "length" | "key" | "removeItem">;

// 모든 계정의 초안(예전 공용 키 포함)을 지운다 — 로그아웃 때 부른다.
export function clearAuthoringDrafts(storage: DraftStorage): void {
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (
      k &&
      (k === AUTHORING_DRAFT_PREFIX || k.startsWith(`${AUTHORING_DRAFT_PREFIX}:`))
    ) {
      keys.push(k);
    }
  }
  for (const k of keys) storage.removeItem(k);
}
