import { test } from "node:test";
import assert from "node:assert/strict";
import { authoringDraftKey, clearAuthoringDrafts } from "./authoring-draft.ts";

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
