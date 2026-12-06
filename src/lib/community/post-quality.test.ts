import { test } from "node:test";
import assert from "node:assert/strict";
import { isLowQualityPost, isSearchEligiblePost } from "./post-quality.ts";

const BODY = "오늘 밤 은하수가 아주 잘 보였어요.";

test("isLowQualityPost: 자모만·기호만·한 글자 제목은 낮은 품질", () => {
  assert.equal(isLowQualityPost("ㅁㄹㅇㄴ", BODY), true);
  assert.equal(isLowQualityPost("ㅁㄴㅇㄹ ㅈㅂㄷㄱ!!", BODY), true);
  assert.equal(isLowQualityPost("...", BODY), true);
  assert.equal(isLowQualityPost("  별 ", BODY), true);
  assert.equal(isLowQualityPost("", BODY), true);
});

test("isLowQualityPost: 본문이 10자 미만이면 낮은 품질", () => {
  assert.equal(isLowQualityPost("은하수 관측 후기", "ㅂㅈㄷㄱ"), true);
  assert.equal(isLowQualityPost("은하수 관측 후기", "   좋았어요   "), true);
  assert.equal(isLowQualityPost("은하수 관측 후기", ""), true);
});

test("isLowQualityPost: 정상 글과 본문을 모를 때는 제목만 본다", () => {
  assert.equal(isLowQualityPost("은하수 관측 후기", BODY), false);
  assert.equal(isLowQualityPost("M31", BODY), false);
  assert.equal(isLowQualityPost("GoTo 없이 밤하늘 항해", BODY), false);
  assert.equal(isLowQualityPost("은하수 관측 후기"), false);
  assert.equal(isLowQualityPost("은하수 관측 후기", null), false);
  assert.equal(isLowQualityPost("ㅁㄹㅇㄴ", null), true);
});

test("isSearchEligiblePost: 제목은 모든 유형, 본문은 요약을 주는 자유게시판만 본다", () => {
  assert.equal(isSearchEligiblePost({ type: "REVIEW", title: "ㅁㄹㅇㄴ", plainContent: BODY }), false);
  assert.equal(isSearchEligiblePost({ type: "REVIEW", title: "은하수 관측 후기", plainContent: "ㅂㅈ" }), true);
  assert.equal(isSearchEligiblePost({ type: "EDUCATION", title: "달 관측 첫걸음" }), true);
  assert.equal(isSearchEligiblePost({ type: "FREE", title: "은하수 관측 후기", plainContent: "ㅂㅈ" }), false);
  assert.equal(isSearchEligiblePost({ type: "FREE", title: "은하수 관측 후기", plainContent: "" }), false);
  assert.equal(isSearchEligiblePost({ type: "FREE", title: "은하수 관측 후기", plainContent: BODY }), true);
});
