import { test } from "node:test";
import assert from "node:assert/strict";
import {
  authoringDraftKey,
  clearAuthoringDrafts,
  migrateLegacyAuthoringDraft,
  nextAuthoringOwner,
  type AuthoringOwner,
} from "./authoring-draft.ts";

function memoryStorage(init: Record<string, string>) {
  const map = new Map(Object.entries(init));
  return {
    get length() {
      return map.size;
    },
    key: (i: number) => [...map.keys()][i] ?? null,
    removeItem: (k: string) => void map.delete(k),
    keys: () => [...map.keys()].sort(),
  };
}

test("authoringDraftKey: 계정마다 다른 키", () => {
  assert.notEqual(authoringDraftKey(1), authoringDraftKey(2));
  assert.equal(authoringDraftKey(7), "byeoldori_authoring_draft:7");
});

test("clearAuthoringDrafts: 모든 계정 초안과 예전 공용 키를 지우고 다른 값은 남긴다", () => {
  const s = memoryStorage({
    byeoldori_authoring_draft: "legacy",
    [authoringDraftKey(1)]: "a",
    [authoringDraftKey(2)]: "b",
    byeoldori_authoring_draftX: "keep",
    byeoldori_access_token: "keep",
  });
  clearAuthoringDrafts(s);
  assert.deepEqual(s.keys(), ["byeoldori_access_token", "byeoldori_authoring_draftX"]);
});

function kvStorage(init: Record<string, string>) {
  const map = new Map(Object.entries(init));
  return {
    getItem: (k: string) => (map.has(k) ? map.get(k)! : null),
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
    entries: () => Object.fromEntries([...map.entries()].sort()),
  };
}

test("migrateLegacyAuthoringDraft: 공용 키 초안을 지금 계정으로 옮기고 공용 키를 지운다", () => {
  const s = kvStorage({ byeoldori_authoring_draft: "old" });
  migrateLegacyAuthoringDraft(s, 3);
  assert.deepEqual(s.entries(), { [authoringDraftKey(3)]: "old" });
});

test("migrateLegacyAuthoringDraft: 계정 초안이 이미 있으면 덮지 않고 공용 키만 지운다", () => {
  const s = kvStorage({ byeoldori_authoring_draft: "old", [authoringDraftKey(3)]: "mine" });
  migrateLegacyAuthoringDraft(s, 3);
  assert.deepEqual(s.entries(), { [authoringDraftKey(3)]: "mine" });
  migrateLegacyAuthoringDraft(s, 3); // 공용 키가 없으면 아무 일도 없다
  assert.deepEqual(s.entries(), { [authoringDraftKey(3)]: "mine" });
});

test("nextAuthoringOwner: 처음 계정은 주인이 되고, 다른 계정으로 바뀔 때만 epoch 가 오른다", () => {
  let s: AuthoringOwner = { ownerId: null, epoch: 0 };
  s = nextAuthoringOwner(s, null);
  assert.deepEqual(s, { ownerId: null, epoch: 0 });
  s = nextAuthoringOwner(s, 1);
  assert.deepEqual(s, { ownerId: 1, epoch: 0 });
  const same = nextAuthoringOwner(s, 1);
  assert.equal(same, s);
  // 계정 전환 중 사용자 정보가 잠시 비어도 주인은 그대로
  assert.equal(nextAuthoringOwner(s, null), s);
  s = nextAuthoringOwner(s, 2);
  assert.deepEqual(s, { ownerId: 2, epoch: 1 });
});
