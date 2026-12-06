import { test } from "node:test";
import assert from "node:assert/strict";
import { contentPlainText, contentParagraphs, descriptionFromContent, truncateDescription } from "./plain-text.ts";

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

test("descriptionFromContent: 꾸밈 기호·소제목·글머리 번호를 빼고 공백을 합친다", () => {
  const program = [
    "■ 이런 걸 배워요",
    "망원경 없이 맨눈으로   여름철 대삼각형을 찾는 방법을 배워요.",
    "",
    "■ 따라하기",
    "1. 동쪽 하늘에서 가장 밝은 별을 찾아요.",
    "2) ★ 베가에서 남쪽으로 시선을 옮겨요!",
    "- ※ 앱이 있으면 더 편해요.",
    "① 세 별을 이어요.",
  ].join("\n");
  assert.equal(
    descriptionFromContent(program, "대체"),
    "망원경 없이 맨눈으로 여름철 대삼각형을 찾는 방법을 배워요. 동쪽 하늘에서 가장 밝은 별을 찾아요. 베가에서 남쪽으로 시선을 옮겨요! 앱이 있으면 더 편해요. 세 별을 이어요.",
  );
  assert.ok(!/[■□●◆▶※★☆]/.test(descriptionFromContent("● 별 ◆ 달 ▶ 해 □ 구름 ☆ 바람.", "대체")));
  assert.equal(descriptionFromContent("■ 준비물", "대체"), "준비물");
});

test("descriptionFromContent: 160자 안의 마지막 문장 경계에서 자른다", () => {
  const s1 = "첫 문장은 여기서 끝나요.";
  const s2 = "두 번째 문장도 충분히 길게 써서 검색 결과에 보일 설명의 길이를 넉넉하게 채워 봐요?";
  const long = "마지막 문장은 아주 길어서 백육십 자를 넘기게 만들어요 ".repeat(5) + "끝.";
  const d = descriptionFromContent(`${s1} ${s2} ${long}`, "대체");
  assert.equal(d, `${s1} ${s2}`);
  // 소수점(1.5배)이나 약어 뒤처럼 공백 없는 마침표는 경계가 아니다
  const n = "배율 1.5배 쌍안경이면 충분해요 ".repeat(10);
  assert.ok(!descriptionFromContent(n, "대체").endsWith("1."));
});

test("descriptionFromContent: 문장 경계가 없으면 낱말 경계에서 자르고 … 을 붙인다", () => {
  const text = "은하수 관측 포인트 ".repeat(30);
  const d = descriptionFromContent(text, "대체");
  assert.ok(d.length <= 160, String(d.length));
  assert.ok(d.endsWith("…"));
  assert.ok(text.startsWith(d.slice(0, -1)));
  assert.ok(/(은하수|관측|포인트)…$/.test(d), d);
});

test("truncateDescription: 짧으면 그대로, 첫 문장이 너무 짧으면 문장 경계 대신 낱말 경계", () => {
  assert.equal(truncateDescription("짧은 글.", 160), "짧은 글.");
  const d = truncateDescription("안녕. " + "아주 긴 문장이 이어집니다 ".repeat(20), 160);
  assert.ok(d.endsWith("…") && d.length <= 160 && d.length > 80, d);
});
