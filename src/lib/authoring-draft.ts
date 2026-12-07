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

// 계정별 키를 쓰기 전의 공용 키(byeoldori_authoring_draft)에 남은 초안을, 로그인한 계정으로 한 번 옮긴다.
// 이 계정의 초안이 이미 있으면 그쪽을 두고 공용 키만 지운다. 어느 경우든 공용 키는 남기지 않는다.
export function migrateLegacyAuthoringDraft(
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem">,
  userId: number | string,
): void {
  const legacy = storage.getItem(AUTHORING_DRAFT_PREFIX);
  if (legacy === null) return;
  const key = authoringDraftKey(userId);
  if (storage.getItem(key) === null) storage.setItem(key, legacy);
  storage.removeItem(AUTHORING_DRAFT_PREFIX);
}

// 저작 화면이 묶이는 계정. 처음 확인된 계정이 주인이 되고, 다른 계정으로 바뀌면 epoch 를 올려
// 편집 화면을 새로 띄운다(앞 계정의 내용이 뒤 계정 이름으로 저장되지 않게). 계정 정보가 잠시 비는 동안은 그대로 둔다.
export interface AuthoringOwner {
  ownerId: number | null;
  epoch: number;
}

export function nextAuthoringOwner(
  state: AuthoringOwner,
  userId: number | null,
): AuthoringOwner {
  if (userId == null || userId === state.ownerId) return state;
  return {
    ownerId: userId,
    epoch: state.ownerId == null ? state.epoch : state.epoch + 1,
  };
}
