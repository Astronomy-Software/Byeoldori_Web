import { test } from "node:test";
import assert from "node:assert/strict";
import { contentPlainText, descriptionFromContent } from "./plain-text.ts";

const lexical = (...paras: string[][]) =>
  JSON.stringify({
    root: {
      type: "root",
      children: paras.map((texts) => ({
        type: "paragraph",
        children: texts.map((t) => ({ type: "text", text: t })),
      })),
    },
  });

test("contentPlainText: Lexical JSON 의 텍스트 노드를 이어 붙이고 문단은 공백으로 나눈다", () => {
  assert.equal(contentPlainText(lexical(["안녕", "하세요"], ["두번째"])), "안녕하세요 두번째");
});

test("contentPlainText: 이미지·첨부 노드는 건너뛰고, 평문은 공백만 정리한다", () => {
  const json = JSON.stringify({
    root: { type: "root", children: [{ type: "image", src: "x" }, { type: "paragraph", children: [{ type: "text", text: "본문" }] }] },
  });
  assert.equal(contentPlainText(json), "본문");
  assert.equal(contentPlainText("  그냥   평문\n입니다 "), "그냥 평문 입니다");
  assert.equal(contentPlainText(""), "");
  assert.equal(contentPlainText('{"root":{"type":"root","children":[]}}'), "");
});

test("descriptionFromContent: 160자로 자르고 비면 대체 문구", () => {
  assert.equal(descriptionFromContent(lexical(["가".repeat(200)]), "대체").length, 160);
  assert.equal(descriptionFromContent("", "대체"), "대체");
});
