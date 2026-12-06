import { test } from "node:test";
import assert from "node:assert/strict";
import { contentPlainText, contentParagraphs, descriptionFromContent } from "./plain-text.ts";

const t = (text: string) => ({ type: "text", text });
const p = (...children: unknown[]) => ({ type: "paragraph", children });
const doc = (...blocks: unknown[]) => JSON.stringify({ root: { type: "root", children: blocks } });

test("contentPlainText: 문단 사이는 공백, 같은 문단의 텍스트는 이어 붙인다", () => {
  assert.equal(contentPlainText(doc(p(t("안녕"), t("하세요")), p(t("두번째")))), "안녕하세요 두번째");
});

test("contentPlainText: 인라인 링크는 앞뒤 글자와 붙고 뒤 문장부호 앞에 공백이 생기지 않는다", () => {
  const link = { type: "link", url: "https://x", children: [t("링크")] };
  assert.equal(contentPlainText(doc(p(t("자세히는 "), link, t(".")))), "자세히는 링크.");
});

test("contentPlainText: 줄바꿈 노드 양쪽 글자는 붙지 않는다", () => {
  assert.equal(contentPlainText(doc(p(t("가"), { type: "linebreak" }, t("나")))), "가 나");
});

test("contentPlainText: 목록 항목은 따로 나누고 이미지·평문·빈 문서도 처리한다", () => {
  const list = { type: "list", children: [{ type: "listitem", children: [t("하나")] }, { type: "listitem", children: [t("둘")] }] };
  assert.equal(contentPlainText(doc(list)), "하나 둘");
  assert.equal(contentPlainText(doc({ type: "image", src: "x" }, p(t("본문")))), "본문");
  assert.equal(contentPlainText("  그냥   평문\n입니다 "), "그냥 평문 입니다");
  assert.equal(contentPlainText(""), "");
  assert.equal(contentPlainText('{"root":{"type":"root","children":[]}}'), "");
});

test("contentParagraphs: 문단 배열(문단 안 줄바꿈은 \n), 평문은 줄 단위", () => {
  assert.deepEqual(contentParagraphs(doc(p(t("가"), { type: "linebreak" }, t("나")), p(t("다")))), ["가\n나", "다"]);
  assert.deepEqual(contentParagraphs("첫 줄\n\n둘째 줄"), ["첫 줄", "둘째 줄"]);
  assert.deepEqual(contentParagraphs(""), []);
});

test("descriptionFromContent: 160자로 자르고 비면 대체 문구", () => {
  assert.equal(descriptionFromContent(doc(p(t("가".repeat(200)))), "대체").length, 160);
  assert.equal(descriptionFromContent("", "대체"), "대체");
});
