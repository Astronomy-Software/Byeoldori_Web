import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AI_NETWORK_ERROR,
  MAX_AI_STEPS,
  aiErrorMessage,
  buildChatRequest,
  clampMessage,
  completedTurns,
  isDailyLimitError,
  isSupportedIsoTime,
  STATUS_RECHECK_MS,
  shouldRecheckStatus,
  statusFailureKind,
  untilAborted,
  nextRemaining,
  remainingAfterAnswer,
  parseChatResponse,
  parseStatus,
  isUnauthorized,
  msUntilNextKstMidnight,
  runStepsInOrder,
  normalizeAzimuth,
  noteAiTimeSpeed,
  takeAiTimeSpeedChange,
  sanitizeAiSteps,
  speechRecognitionCtor,
  timeSpeedChangedAfter,
  trimHistory,
  type ChatTurn,
} from "./starmap-ai.ts";

test("sanitizeAiSteps: 서버 계약 모양을 교육 실행기 모양으로 바꾼다", () => {
  const steps = sanitizeAiSteps([
    { type: "clear-overlays" },
    { type: "camera-move", target: "Betelgeuse", duration: 2 },
    { type: "highlight-stars", stars: ["Betelgeuse", "Rigel"], color: [1, 0.5, 0, 1] },
    { type: "draw-line", from: "Betelgeuse", to: "Rigel", color: [0.2, 0.4, 1, 0.9] },
    { type: "toggle-constellation", lines: true, labels: false, art: true },
    { type: "set-time", datetime: "2026-12-24T21:00:00+09:00" },
  ]);
  assert.deepEqual(steps, [
    { type: "clear-overlays" },
    { type: "camera-move", target: "Betelgeuse", duration: 2 },
    { type: "highlight-stars", stars: ["Betelgeuse", "Rigel"], color: [1, 0.5, 0, 1] },
    { type: "draw-line", from: "Betelgeuse", to: "Rigel", lineColor: [0.2, 0.4, 1, 0.9] },
    {
      type: "toggle-constellation",
      constellationLines: true,
      constellationLabels: false,
      constellationImages: true,
    },
    { type: "set-time", time: "2026-12-24T21:00:00+09:00" },
  ]);
});

test("sanitizeAiSteps: 교육 실행기 필드 이름(lineColor·constellation*·time)도 받는다", () => {
  assert.deepEqual(
    sanitizeAiSteps([
      { type: "draw-line", from: "A", to: "B", lineColor: [1, 1, 1, 1] },
      { type: "toggle-constellation", constellationLabels: true },
      { type: "set-time", time: "2026-01-01T00:00:00Z" },
    ]),
    [
      { type: "draw-line", from: "A", to: "B", lineColor: [1, 1, 1, 1] },
      { type: "toggle-constellation", constellationLabels: true },
      { type: "set-time", time: "2026-01-01T00:00:00Z" },
    ],
  );
});

test("sanitizeAiSteps: 허용하지 않은 종류는 버린다", () => {
  const steps = sanitizeAiSteps([
    { type: "show-text", text: "<img src=x onerror=alert(1)>" },
    { type: "show-image", imageUrl: "https://evil.example/x.png" },
    { type: "sky-image", imageUrl: "https://evil.example/x.png", ra: 1, dec: 2 },
    { type: "composite", steps: [{ type: "camera-move", target: "Rigel" }] },
    { type: "quiz", question: "?" },
    { type: "wait", waitMs: 999999 },
    { type: "eval", code: "alert(1)" },
    { type: "camera-move", target: "Rigel" },
  ]);
  assert.deepEqual(steps, [{ type: "camera-move", target: "Rigel" }]);
});

test("sanitizeAiSteps: 값이 잘못된 스텝은 버리고 남는 값만 쓴다", () => {
  const steps = sanitizeAiSteps([
    null,
    "camera-move",
    [],
    { type: "camera-move" },
    { type: "camera-move", target: "" },
    { type: "camera-move", target: "x".repeat(200) },
    { type: "camera-move", target: 42 },
    { type: "highlight-stars", stars: [] },
    { type: "highlight-stars", stars: "Rigel" },
    { type: "highlight-stars", stars: [1, null, " Sirius "], color: [2, 0, 0, 1] },
    { type: "draw-line", from: "A" },
    { type: "toggle-constellation", lines: "yes" },
    { type: "set-time", datetime: "어젯밤" },
    { type: "set-time", datetime: 12345 },
  ]);
  assert.deepEqual(steps, [{ type: "highlight-stars", stars: ["Sirius"] }]);
});

test("sanitizeAiSteps: 카메라 이동 시간은 0.5~5초로 묶는다", () => {
  assert.deepEqual(
    sanitizeAiSteps([
      { type: "camera-move", target: "A", duration: 600 },
      { type: "camera-move", target: "B", duration: 0 },
      { type: "camera-move", target: "C", duration: Number.NaN },
    ]),
    [
      { type: "camera-move", target: "A", duration: 5 },
      { type: "camera-move", target: "B", duration: 0.5 },
      { type: "camera-move", target: "C" },
    ],
  );
});

test("sanitizeAiSteps: camera-move 의 fov 는 1~120도로 묶고 숫자가 아니면 뺀다", () => {
  assert.deepEqual(
    sanitizeAiSteps([
      { type: "camera-move", target: "Jupiter", fov: 2.5 },
      { type: "camera-move", target: "Jupiter", fov: 0 },
      { type: "camera-move", target: "Jupiter", fov: 999, duration: 3 },
      { type: "camera-move", target: "Jupiter", fov: "10" },
      { type: "camera-move", target: "Jupiter", fov: Number.POSITIVE_INFINITY },
    ]),
    [
      { type: "camera-move", target: "Jupiter", fov: 2.5 },
      { type: "camera-move", target: "Jupiter", fov: 1 },
      { type: "camera-move", target: "Jupiter", duration: 3, fov: 120 },
      { type: "camera-move", target: "Jupiter" },
      { type: "camera-move", target: "Jupiter" },
    ],
  );
});

test("sanitizeAiSteps: look-at 은 방위각을 돌려 맞추고 고도·시야를 묶는다", () => {
  assert.deepEqual(
    sanitizeAiSteps([
      { type: "look-at", az: 180, alt: 30, fov: 90 },
      { type: "look-at", az: -90, alt: 120 },
      { type: "look-at", az: 720, alt: -100, fov: 0.1 },
      { type: "look-at", az: 360.5, alt: 0, fov: 1000, duration: 60 },
    ]),
    [
      { type: "look-at", az: 180, alt: 30, fov: 90 },
      { type: "look-at", az: 270, alt: 90 },
      { type: "look-at", az: 0, alt: -90, fov: 1 },
      // duration 은 받지 않는다(실행기가 그만큼 기다리므로)
      { type: "look-at", az: 0.5, alt: 0, fov: 120 },
    ],
  );
});

test("sanitizeAiSteps: look-at 은 방위각·고도가 숫자로 없으면 버린다", () => {
  assert.deepEqual(
    sanitizeAiSteps([
      { type: "look-at", alt: 30 },
      { type: "look-at", az: 180 },
      { type: "look-at", az: "남", alt: 30 },
      { type: "look-at", az: 180, alt: Number.NaN },
      { type: "look-at", target: "Vega" },
    ]),
    [],
  );
});

test("normalizeAzimuth: 늘 0 이상 360 미만, -0 은 0", () => {
  for (const v of [-1e-20, -0, 0, 359.999, 360, -360, 1e12, -1e12]) {
    const r = normalizeAzimuth(v);
    assert.ok(r >= 0 && r < 360, `${v} → ${r}`);
  }
  assert.ok(Object.is(normalizeAzimuth(-0), 0));
  assert.equal(normalizeAzimuth(-90), 270);
});

test("sanitizeAiSteps: set-time 은 now 프리셋과 배속(±3600)을 받는다", () => {
  assert.deepEqual(
    sanitizeAiSteps([
      { type: "set-time", time: "now" },
      { type: "set-time", time: "now", timeSpeed: 1 },
      { type: "set-time", timeSpeed: 600 },
      { type: "set-time", timeSpeed: 99999 },
      { type: "set-time", timeSpeed: -99999 },
      { type: "set-time", timeSpeed: 0 },
      { type: "set-time", time: "2026-12-24T12:00:00Z", timeSpeed: 60 },
    ]),
    [
      { type: "set-time", time: "now" },
      { type: "set-time", time: "now", timeSpeed: 1 },
      { type: "set-time", timeSpeed: 600 },
      { type: "set-time", timeSpeed: 3600 },
      { type: "set-time", timeSpeed: -3600 },
      { type: "set-time", timeSpeed: 0 },
      { type: "set-time", time: "2026-12-24T12:00:00Z", timeSpeed: 60 },
    ],
  );
});

test("sanitizeAiSteps: set-time 은 엔진에 없는 프리셋·잘못된 시각·빈 스텝을 버린다", () => {
  assert.deepEqual(
    sanitizeAiSteps([
      { type: "set-time" },
      { type: "set-time", time: null },
      { type: "set-time", timeSpeed: "600" },
      { type: "set-time", timeSpeed: Number.NaN },
      { type: "set-time", time: "sunset" },
      { type: "set-time", time: "night", timeSpeed: 60 },
      { type: "set-time", time: "NOW" },
      { type: "set-time", time: 123, timeSpeed: 60 },
    ]),
    [],
  );
});

test("timeSpeedChangedAfter: 실시간이 아닌 배속을 남겼는지 따라간다", () => {
  assert.equal(timeSpeedChangedAfter(false, { type: "set-time", timeSpeed: 600 }), true);
  assert.equal(timeSpeedChangedAfter(true, { type: "set-time", timeSpeed: 1 }), false);
  assert.equal(timeSpeedChangedAfter(false, { type: "set-time", timeSpeed: 0 }), true);
  // 배속을 건드리지 않는 스텝은 앞 상태를 그대로 둔다
  assert.equal(timeSpeedChangedAfter(true, { type: "set-time", time: "now" }), true);
  assert.equal(timeSpeedChangedAfter(true, { type: "camera-move", target: "Vega" }), true);
  assert.equal(timeSpeedChangedAfter(false, { type: "look-at", az: 0, alt: 0 }), false);
});

test("noteAiTimeSpeed/takeAiTimeSpeedChange: 바뀐 배속을 한 번만 알려 준다", () => {
  takeAiTimeSpeedChange(); // 다른 시험이 남긴 상태를 비운다
  assert.equal(takeAiTimeSpeedChange(), false);
  noteAiTimeSpeed({ type: "set-time", timeSpeed: 600 });
  noteAiTimeSpeed({ type: "camera-move", target: "Vega" });
  assert.equal(takeAiTimeSpeedChange(), true);
  // 한 번 꺼내면 지워진다(패널과 교육 시작이 두 번 되돌리지 않게)
  assert.equal(takeAiTimeSpeedChange(), false);
  noteAiTimeSpeed({ type: "set-time", timeSpeed: 600 });
  noteAiTimeSpeed({ type: "set-time", time: "now", timeSpeed: 1 });
  assert.equal(takeAiTimeSpeedChange(), false);
});

test("sanitizeAiSteps: 최대 12개, 배열이 아니면 빈 배열", () => {
  const many = Array.from({ length: 30 }, (_, i) => ({ type: "camera-move", target: `S${i}` }));
  const steps = sanitizeAiSteps(many);
  assert.equal(steps.length, MAX_AI_STEPS);
  assert.equal(steps[11].target, "S11");
  assert.deepEqual(sanitizeAiSteps(undefined), []);
  assert.deepEqual(sanitizeAiSteps({ type: "clear-overlays" }), []);
});

test("parseChatResponse: 답변이 글자가 아니면 null, 스텝은 걸러 준다", () => {
  assert.equal(parseChatResponse(null), null);
  assert.equal(parseChatResponse({ answer: 3, steps: [] }), null);
  assert.equal(parseChatResponse({ answer: "   ", steps: [] }), null);
  assert.deepEqual(
    parseChatResponse({
      answer: " 오리온자리는 겨울철 별자리예요. ",
      steps: [{ type: "camera-move", target: "Betelgeuse" }, { type: "show-text", text: "x" }],
    }),
    {
      answer: "오리온자리는 겨울철 별자리예요.",
      steps: [{ type: "camera-move", target: "Betelgeuse" }],
      remainingToday: null,
    },
  );
  assert.deepEqual(parseChatResponse({ answer: "답" }), { answer: "답", steps: [], remainingToday: null });
  assert.equal(parseChatResponse({ answer: "답", remainingToday: 4 })?.remainingToday, 4);
  assert.equal(parseChatResponse({ answer: "답", remainingToday: -1 })?.remainingToday, null);
  assert.equal(parseChatResponse({ answer: "답", remainingToday: "4" })?.remainingToday, null);
  assert.equal(parseChatResponse({ answer: "가".repeat(5000) })?.answer.length, 4000);
});

test("parseStatus: 명시적인 enabled 만 받고, 모양이 다르면 null(다시 시도할 오류)", () => {
  assert.deepEqual(parseStatus({ enabled: true, remainingToday: 7 }), {
    enabled: true,
    remainingToday: 7,
  });
  assert.deepEqual(parseStatus({ enabled: false }), { enabled: false, remainingToday: null });
  assert.deepEqual(parseStatus({ enabled: true, remainingToday: -1 }), {
    enabled: true,
    remainingToday: null,
  });
  assert.equal(parseStatus({ enabled: "true", remainingToday: 3 }), null);
  assert.equal(parseStatus({}), null);
  assert.equal(parseStatus(undefined), null);
  assert.equal(parseStatus(""), null);
  assert.equal(parseStatus("<html>"), null);
});

test("isUnauthorized: 401만 참", () => {
  assert.equal(isUnauthorized({ status: 401, body: "Session expired" }), true);
  assert.equal(isUnauthorized({ status: 403 }), false);
  assert.equal(isUnauthorized(new TypeError("Failed to fetch")), false);
  assert.equal(isUnauthorized(null), false);
});

test("msUntilNextKstMidnight: 다음 한국 자정 + 여유까지 남은 시간", () => {
  const H = 3_600_000;
  // 2026-12-06T14:59:00Z = 한국 23:59 → 1분 뒤 자정, 여유 1분 → 2분
  assert.equal(msUntilNextKstMidnight(Date.parse("2026-12-06T14:59:00Z")), 2 * 60_000);
  // 한국 자정 정각(UTC 15:00)이면 하루 뒤 자정
  assert.equal(msUntilNextKstMidnight(Date.parse("2026-12-06T15:00:00Z"), 0), 24 * H);
  // UTC 날짜가 다른 한국 오전(UTC 전날 23:30 = 한국 08:30) → 15.5시간
  assert.equal(msUntilNextKstMidnight(Date.parse("2026-12-06T23:30:00Z"), 0), 15.5 * H);
});

test("trimHistory: 마지막 6개만, 각 1000자 이내, 빈 글·이상한 역할 제외", () => {
  const turns: ChatTurn[] = Array.from({ length: 9 }, (_, i) => ({
    role: i % 2 === 0 ? "user" : "assistant",
    text: `t${i}`,
  }));
  const out = trimHistory([
    ...turns,
    { role: "user", text: "   " },
    { role: "system" as "user", text: "무시" },
  ]);
  assert.deepEqual(
    out.map((t) => t.text),
    ["t3", "t4", "t5", "t6", "t7", "t8"],
  );
  const long = trimHistory([{ role: "assistant", text: "가".repeat(1500) }]);
  assert.equal(long[0].text.length, 1000);
});

test("completedTurns: 오류 안내와 답을 못 받은 질문은 기록에서 뺀다", () => {
  assert.deepEqual(
    completedTurns([
      { role: "user", text: "q1" },
      { role: "assistant", text: "a1" },
      { role: "user", text: "q2" },
      { role: "error", text: "답변을 받지 못했어요." },
      { role: "user", text: "q3" },
      { role: "assistant", text: "a3" },
      { role: "user", text: "q4" },
    ]),
    [
      { role: "user", text: "q1" },
      { role: "assistant", text: "a1" },
      { role: "user", text: "q3" },
      { role: "assistant", text: "a3" },
    ],
  );
  assert.deepEqual(completedTurns([]), []);
});

test("buildChatRequest:빈 질문은 null, 500자로 자르고 기록을 다듬는다", () => {
  assert.equal(buildChatRequest("   ", []), null);
  assert.deepEqual(buildChatRequest(" 오리온자리 설명해줘 ", [{ role: "user", text: " 안녕 " }]), {
    message: "오리온자리 설명해줘",
    history: [{ role: "user", text: "안녕" }],
  });
  assert.equal(buildChatRequest("a".repeat(800), [])?.message.length, 500);
  assert.equal(clampMessage("b".repeat(501)).length, 500);
});

test("aiErrorMessage: 429·503은 서버의 한국어 안내를 그대로 보여 준다", () => {
  assert.equal(
    aiErrorMessage({ status: 429, body: "오늘 질문 횟수를 모두 사용했어요." }),
    "오늘 질문 횟수를 모두 사용했어요.",
  );
  assert.equal(
    aiErrorMessage({ status: 503, body: "AI 도우미가 잠시 쉬고 있어요." }),
    "AI 도우미가 잠시 쉬고 있어요.",
  );
});

test("aiErrorMessage: 안내가 없거나 이상하면 기본 문구, 네트워크 오류는 다시 시도 안내", () => {
  assert.match(aiErrorMessage({ status: 429, body: "Too Many Requests" }), /내일/);
  assert.match(aiErrorMessage({ status: 503, body: "<html>bad gateway</html>" }), /잠시 후/);
  assert.match(aiErrorMessage({ status: 503, body: "가".repeat(300) }), /AI 도우미/);
  assert.match(aiErrorMessage({ status: 401, body: "Session expired" }), /로그인/);
  assert.equal(aiErrorMessage({ status: 400, body: "질문은 500자 이하로 입력해 주세요." }), "질문은 500자 이하로 입력해 주세요.");
  assert.equal(aiErrorMessage({ status: 500, body: "NullPointerException 발생" }), AI_NETWORK_ERROR);
  assert.equal(aiErrorMessage(new TypeError("Failed to fetch")), AI_NETWORK_ERROR);
  assert.equal(aiErrorMessage(null), AI_NETWORK_ERROR);
  assert.equal(aiErrorMessage("x"), AI_NETWORK_ERROR);
});

test("runStepsInOrder: 순서대로 실행하고, 실패해도 계속하고, 취소되면 멈춘다", async () => {
  const seen: string[] = [];
  const errors: unknown[] = [];
  const steps = sanitizeAiSteps([
    { type: "camera-move", target: "A" },
    { type: "camera-move", target: "B" },
    { type: "camera-move", target: "C" },
    { type: "camera-move", target: "D" },
  ]);
  const run = new AbortController();
  const ran = await runStepsInOrder(
    steps,
    async (s) => {
      seen.push(s.target!);
      if (s.target === "B") throw new Error("boom");
      if (s.target === "C") run.abort();
    },
    run.signal,
    (e) => errors.push(e),
  );
  assert.deepEqual(seen, ["A", "B", "C"]);
  assert.equal(ran, 2);
  assert.equal(errors.length, 1);
});

test("runStepsInOrder: 취소하면 진행 중인 스텝의 대기를 기다리지 않고 바로 끝난다", async () => {
  const run = new AbortController();
  const seen: string[] = [];
  const steps = sanitizeAiSteps([
    { type: "camera-move", target: "A" },
    { type: "camera-move", target: "B" },
  ]);
  const started = Date.now();
  const done = runStepsInOrder(
    steps,
    (s) => {
      seen.push(s.target!);
      return new Promise<void>((r) => setTimeout(r, 5000).unref());
    },
    run.signal,
  );
  setTimeout(() => run.abort(), 10);
  assert.equal(await done, 0);
  assert.deepEqual(seen, ["A"]);
  assert.ok(Date.now() - started < 1000);
});

test("runStepsInOrder: 이미 취소된 실행은 아무 스텝도 실행하지 않는다", async () => {
  const run = new AbortController();
  run.abort();
  let calls = 0;
  const ran = await runStepsInOrder(
    sanitizeAiSteps([{ type: "clear-overlays" }]),
    async () => {
      calls++;
    },
    run.signal,
  );
  assert.equal(ran, 0);
  assert.equal(calls, 0);
});

test("untilAborted: 작업 오류는 그대로 던지고, 취소되면 바로 끝난다", async () => {
  const live = new AbortController();
  await assert.rejects(untilAborted(Promise.reject(new Error("x")), live.signal), /x/);
  await untilAborted(Promise.resolve(), live.signal);
  const stopped = new AbortController();
  stopped.abort();
  await untilAborted(new Promise<void>(() => {}), stopped.signal);
});

test("shouldRecheckStatus·statusFailureKind", () => {
  assert.equal(shouldRecheckStatus(0, STATUS_RECHECK_MS), true);
  assert.equal(shouldRecheckStatus(1000, 1000 + STATUS_RECHECK_MS - 1), false);
  assert.equal(shouldRecheckStatus(1000, 2000, 500), true);
  assert.equal(statusFailureKind({ status: 404 }), "disabled");
  assert.equal(statusFailureKind({ status: 503 }), "error");
  assert.equal(statusFailureKind({ status: 500 }), "error");
  assert.equal(statusFailureKind(new TypeError("Failed to fetch")), "error");
  assert.equal(statusFailureKind(null), "error");
});

test("isSupportedIsoTime: 시간대가 명시된 1000~3000년 ISO 시각만 받는다", () => {
  for (const ok of [
    "2026-12-24T21:00:00+09:00",
    "2026-01-01T00:00:00Z",
    "2026-01-01T00:00Z",
    "1000-01-01T00:00:00.123Z",
    "3000-12-31T23:59:59-05:00",
    "2028-02-29T12:00:00Z",
  ]) {
    assert.equal(isSupportedIsoTime(ok), true, ok);
  }
  for (const bad of [
    "2026-12-24T21:00:00",
    "2026-12-24",
    "+275760-09-13T00:00:00Z",
    "0999-12-31T23:59:59Z",
    "3001-01-01T00:00:00Z",
    "2026-02-30T00:00:00Z",
    "2026-13-01T00:00:00Z",
    "2026-01-01T24:00:00Z",
    "Dec 24 2026 21:00 GMT+0900",
    "어젯밤",
    12345,
    null,
  ]) {
    assert.equal(isSupportedIsoTime(bad), false, String(bad));
  }
  assert.deepEqual(sanitizeAiSteps([{ type: "set-time", datetime: "2026-12-24T21:00:00" }]), []);
  assert.deepEqual(sanitizeAiSteps([{ type: "set-time", time: "9999-01-01T00:00:00Z" }]), []);
});

test("sanitizeAiSteps: 별 목록은 앞쪽만 살피고 20개를 모으면 멈춘다", () => {
  const many = Array.from({ length: 1000 }, (_, i) => `S${i}`);
  const [step] = sanitizeAiSteps([{ type: "highlight-stars", stars: many }]);
  assert.equal(step.stars!.length, 20);
  assert.equal(step.stars![19], "S19");
  // 앞 50개가 모두 잘못된 값이면 그 뒤는 보지 않는다
  const junkFirst = [...Array.from({ length: 50 }, () => 0), "Rigel"];
  assert.deepEqual(sanitizeAiSteps([{ type: "highlight-stars", stars: junkFirst }]), []);
});

test("speechRecognitionCtor: 표준·webkit 생성자를 찾고, 없으면 null", () => {
  class Std {}
  class Webkit {}
  assert.equal(speechRecognitionCtor({ SpeechRecognition: Std, webkitSpeechRecognition: Webkit }), Std);
  assert.equal(speechRecognitionCtor({ webkitSpeechRecognition: Webkit }), Webkit);
  assert.equal(speechRecognitionCtor({}), null);
  assert.equal(speechRecognitionCtor({ SpeechRecognition: "nope" }), null);
  assert.equal(speechRecognitionCtor(undefined), null);
});

test("isDailyLimitError·nextRemaining", () => {
  assert.equal(isDailyLimitError({ status: 429 }), true);
  assert.equal(isDailyLimitError({ status: 503 }), false);
  assert.equal(isDailyLimitError(null), false);
  assert.equal(nextRemaining(3), 2);
  assert.equal(nextRemaining(0), 0);
  assert.equal(nextRemaining(null), null);
});

test("remainingAfterAnswer: 서버가 준 남은 횟수를 우선, 없으면 웹에서 1 줄인다", () => {
  assert.equal(remainingAfterAnswer(4, 9), 4);
  assert.equal(remainingAfterAnswer(0, null), 0);
  assert.equal(remainingAfterAnswer(null, 3), 2);
  assert.equal(remainingAfterAnswer(null, null), null);
});
