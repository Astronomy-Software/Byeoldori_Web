import type { EduStep } from "@/types/education";

// 별지도 AI 도우미의 순수 함수 모음(화면·네트워크와 분리해 node:test 로 검사한다).
// - 서버가 돌려준 스텝은 신뢰하지 않는다: 허용한 종류·값만 골라 교육 실행기(EduStep) 모양으로 바꾼다.
// - 대화 기록·요청 본문·오류 문구도 여기서 만든다.

export const MAX_MESSAGE_LENGTH = 500;
export const MAX_HISTORY_TURNS = 6;
export const MAX_HISTORY_TEXT_LENGTH = 1000;
export const MAX_AI_STEPS = 12;
// 답변은 텍스트로만 그린다. 비정상적으로 긴 응답이 화면을 덮지 않도록 자른다.
export const MAX_ANSWER_LENGTH = 4000;

const MAX_NAME_LENGTH = 80;
const MAX_HIGHLIGHT_STARS = 20;
const MAX_STAR_ENTRIES_SCANNED = 50;
// 별지도에 보낼 수 있는 연도 범위
const MIN_YEAR = 1000;
const MAX_YEAR = 3000;
const ISO_WITH_OFFSET =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d{1,9})?)?(Z|[+-]\d{2}:\d{2})$/;
// 스텝 배열이 비정상적으로 길어도 앞부분만 살펴본다.
const MAX_RAW_STEPS = 50;
const MIN_CAMERA_SECONDS = 0.5;
const MAX_CAMERA_SECONDS = 5;

export type ChatRole = "user" | "assistant";

export interface ChatTurn {
  role: ChatRole;
  text: string;
}

export interface StarmapAiChatRequest {
  message: string;
  history: ChatTurn[];
}

export interface StarmapAiChatResponse {
  answer: string;
  steps: EduStep[];
  // 이번 질문을 반영한 오늘 남은 횟수. 서버가 주지 않으면 null.
  remainingToday: number | null;
}

export interface StarmapAiStatus {
  enabled: boolean;
  remainingToday: number | null;
}

// AI 가 쓸 수 있는 스텝 종류. 글·이미지·퀴즈 같은 화면 스텝은 받지 않는다(답변은 채팅창에만 보인다).
export const AI_STEP_TYPES = [
  "camera-move",
  "highlight-stars",
  "draw-line",
  "toggle-constellation",
  "set-time",
  "clear-overlays",
] as const;

type AiStepType = (typeof AI_STEP_TYPES)[number];
type Rgba = [number, number, number, number];

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function cleanName(v: unknown): string | null {
  if (typeof v !== "string") return null;
  const s = v.replace(/[\u0000-\u001f\u007f]/g, "").trim();
  if (!s || s.length > MAX_NAME_LENGTH) return null;
  return s;
}

function cleanColor(v: unknown): Rgba | undefined {
  if (!Array.isArray(v) || v.length !== 4) return undefined;
  if (!v.every((n) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1)) {
    return undefined;
  }
  return [v[0], v[1], v[2], v[3]];
}

function optionalBool(v: unknown): boolean | undefined {
  return typeof v === "boolean" ? v : undefined;
}

/** 시간대(Z 또는 ±hh:mm)가 붙은 ISO 시각이고 연도가 1000~3000 이며 실제 날짜인지. */
export function isSupportedIsoTime(v: unknown): v is string {
  if (typeof v !== "string") return false;
  const m = ISO_WITH_OFFSET.exec(v);
  if (!m) return false;
  const [year, month, day, hour, minute, second] = m.slice(1, 7).map((x) => Number(x ?? 0));
  if (year < MIN_YEAR || year > MAX_YEAR) return false;
  if (month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59) return false;
  // 2월 30일처럼 넘치는 날짜를 거른다(Date 는 다음 달로 넘겨 버린다).
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  if (day < 1 || day > daysInMonth) return false;
  return !Number.isNaN(new Date(v).getTime());
}

function sanitizeOne(raw: unknown): EduStep | null {
  if (!isRecord(raw)) return null;
  const type = raw.type;
  if (typeof type !== "string" || !(AI_STEP_TYPES as readonly string[]).includes(type)) {
    return null;
  }

  switch (type as AiStepType) {
    case "camera-move": {
      const target = cleanName(raw.target);
      if (!target) return null;
      const step: EduStep = { type: "camera-move", target };
      if (typeof raw.duration === "number" && Number.isFinite(raw.duration)) {
        step.duration = Math.min(MAX_CAMERA_SECONDS, Math.max(MIN_CAMERA_SECONDS, raw.duration));
      }
      return step;
    }

    case "highlight-stars": {
      if (!Array.isArray(raw.stars)) return null;
      // 앞에서부터 정해진 개수만 살피고, 유효한 이름 20개를 모으면 멈춘다.
      const stars: string[] = [];
      for (const item of raw.stars.slice(0, MAX_STAR_ENTRIES_SCANNED)) {
        const name = cleanName(item);
        if (name) stars.push(name);
        if (stars.length >= MAX_HIGHLIGHT_STARS) break;
      }
      if (stars.length === 0) return null;
      const step: EduStep = { type: "highlight-stars", stars };
      const color = cleanColor(raw.color);
      if (color) step.color = color;
      return step;
    }

    case "draw-line": {
      const from = cleanName(raw.from);
      const to = cleanName(raw.to);
      if (!from || !to) return null;
      const step: EduStep = { type: "draw-line", from, to };
      // 서버 계약은 color, 교육 실행기는 lineColor 를 쓴다. 둘 다 받는다.
      const color = cleanColor(raw.color) ?? cleanColor(raw.lineColor);
      if (color) step.lineColor = color;
      return step;
    }

    case "toggle-constellation": {
      const lines = optionalBool(raw.lines) ?? optionalBool(raw.constellationLines);
      const labels = optionalBool(raw.labels) ?? optionalBool(raw.constellationLabels);
      const images = optionalBool(raw.art) ?? optionalBool(raw.constellationImages);
      if (lines === undefined && labels === undefined && images === undefined) return null;
      const step: EduStep = { type: "toggle-constellation" };
      if (lines !== undefined) step.constellationLines = lines;
      if (labels !== undefined) step.constellationLabels = labels;
      if (images !== undefined) step.constellationImages = images;
      return step;
    }

    case "set-time": {
      // 서버 계약은 datetime, 교육 실행기는 time 을 쓴다. 시간대가 명시된 ISO 시각만 받는다.
      const value = typeof raw.datetime === "string" ? raw.datetime : raw.time;
      if (!isSupportedIsoTime(value)) return null;
      return { type: "set-time", time: value };
    }

    case "clear-overlays":
      return { type: "clear-overlays" };
  }
}

/** 서버가 준 스텝 중 허용한 종류·값만 골라 실행할 수 있는 모양으로 바꾼다(최대 12개). */
export function sanitizeAiSteps(raw: unknown): EduStep[] {
  if (!Array.isArray(raw)) return [];
  const out: EduStep[] = [];
  for (const item of raw.slice(0, MAX_RAW_STEPS)) {
    const step = sanitizeOne(item);
    if (step) out.push(step);
    if (out.length >= MAX_AI_STEPS) break;
  }
  return out;
}

/** 채팅 응답을 검사한다. 답변이 글자가 아니면 null(오류로 처리). */
export function parseChatResponse(raw: unknown): StarmapAiChatResponse | null {
  if (!isRecord(raw) || typeof raw.answer !== "string") return null;
  const answer = raw.answer.trim().slice(0, MAX_ANSWER_LENGTH);
  if (!answer) return null;
  return {
    answer,
    steps: sanitizeAiSteps(raw.steps),
    remainingToday: cleanRemaining(raw.remainingToday),
  };
}

function cleanRemaining(v: unknown): number | null {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : null;
}

/**
 * 상태 응답을 검사한다. enabled 가 참·거짓으로 오지 않으면(빈 응답·모양 오류) null —
 * 꺼진 것으로 보지 않고 다시 시도할 수 있는 오류로 다룬다.
 */
export function parseStatus(raw: unknown): StarmapAiStatus | null {
  if (!isRecord(raw) || typeof raw.enabled !== "boolean") return null;
  return { enabled: raw.enabled, remainingToday: cleanRemaining(raw.remainingToday) };
}

/** 로그인이 풀렸다는 응답(401)인지. 다른 탭에서 로그아웃한 경우도 여기로 온다. */
export function isUnauthorized(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { status?: unknown }).status === 401;
}

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
export const QUOTA_RESET_SLACK_MS = 60_000;

/**
 * 다음 한국 시각 자정(일일 한도가 다시 채워지는 때) + 여유 시간까지 남은 밀리초.
 * 한국은 서머타임이 없어 UTC+9 고정으로 계산한다.
 */
export function msUntilNextKstMidnight(
  now: number,
  slackMs: number = QUOTA_RESET_SLACK_MS,
): number {
  const kstNow = now + KST_OFFSET_MS;
  const nextKstMidnight = Math.floor(kstNow / DAY_MS) * DAY_MS + DAY_MS;
  return nextKstMidnight - kstNow + slackMs;
}

/** 마지막 6개 대화만 남기고 각 글을 1000자 이내로 자른다. 빈 글·잘못된 역할은 뺀다. */
export function trimHistory(turns: readonly ChatTurn[]): ChatTurn[] {
  return turns
    .filter(
      (t) =>
        (t.role === "user" || t.role === "assistant") &&
        typeof t.text === "string" &&
        t.text.trim() !== "",
    )
    .slice(-MAX_HISTORY_TURNS)
    .map((t) => ({ role: t.role, text: t.text.trim().slice(0, MAX_HISTORY_TEXT_LENGTH) }));
}

/**
 * 채팅창 메시지에서 답을 받은 대화만 기록으로 고른다.
 * 오류 안내는 빼고, 답을 못 받은 질문(바로 뒤가 답변이 아닌 질문)도 뺀다.
 */
export function completedTurns(
  messages: readonly { role: ChatRole | "error"; text: string }[],
): ChatTurn[] {
  const out: ChatTurn[] = [];
  messages.forEach((m, i) => {
    if (m.role === "assistant") out.push({ role: "assistant", text: m.text });
    else if (m.role === "user" && messages[i + 1]?.role === "assistant") {
      out.push({ role: "user", text: m.text });
    }
  });
  return out;
}

/** 입력창 글자 수 제한. */
export function clampMessage(text: string): string {
  return text.slice(0, MAX_MESSAGE_LENGTH);
}

/** 보낼 질문과 지난 대화로 요청 본문을 만든다. 질문이 비었으면 null. */
export function buildChatRequest(
  message: string,
  history: readonly ChatTurn[],
): StarmapAiChatRequest | null {
  const text = message.trim();
  if (!text) return null;
  return { message: clampMessage(text), history: trimHistory(history) };
}

export const AI_NETWORK_ERROR = "답변을 받지 못했어요. 잠시 후 다시 시도해 주세요.";
const AI_LIMIT_FALLBACK = "오늘 질문할 수 있는 횟수를 모두 썼어요. 내일 다시 물어봐 주세요.";
const AI_UNAVAILABLE_FALLBACK = "지금은 AI 도우미를 쓸 수 없어요. 잠시 후 다시 시도해 주세요.";
const AI_BAD_REQUEST_FALLBACK = "질문을 처리하지 못했어요. 내용을 바꿔 다시 물어봐 주세요.";
const AI_SIGNED_OUT = "로그인이 끝났어요. 다시 로그인한 뒤 물어봐 주세요.";
const MAX_SERVER_MESSAGE_LENGTH = 200;

function serverMessage(body: unknown): string | null {
  if (typeof body !== "string") return null;
  const msg = body.trim();
  if (!msg || msg.length > MAX_SERVER_MESSAGE_LENGTH) return null;
  if (msg.startsWith("{") || msg.startsWith("<")) return null;
  // 서버 안내는 한국어다. 영어 내부 오류 문구(예: "Too Many Requests")는 보여 주지 않는다.
  if (!/[가-힣]/.test(msg)) return null;
  return msg;
}

/** 오류를 채팅창에 보여 줄 문구로 바꾼다. 429·503(·400)은 서버의 한국어 안내를 그대로 쓴다. */
export function aiErrorMessage(e: unknown): string {
  if (typeof e !== "object" || e === null) return AI_NETWORK_ERROR;
  const { status, body } = e as { status?: unknown; body?: unknown };
  if (typeof status !== "number") return AI_NETWORK_ERROR;
  if (status === 429) return serverMessage(body) ?? AI_LIMIT_FALLBACK;
  if (status === 503) return serverMessage(body) ?? AI_UNAVAILABLE_FALLBACK;
  if (status === 401) return AI_SIGNED_OUT;
  if (status === 400) return serverMessage(body) ?? AI_BAD_REQUEST_FALLBACK;
  return AI_NETWORK_ERROR;
}

/** 일일 한도 초과(429)인지. 남은 횟수를 0으로 표시하는 데 쓴다. */
export function isDailyLimitError(e: unknown): boolean {
  return typeof e === "object" && e !== null && (e as { status?: unknown }).status === 429;
}

/** 작업이 끝나거나 signal 이 취소되면(먼저 오는 쪽) 끝나는 약속. 작업의 오류는 그대로 던진다. */
export function untilAborted(work: Promise<void>, signal: AbortSignal): Promise<void> {
  if (signal.aborted) return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => resolve();
    signal.addEventListener("abort", onAbort, { once: true });
    work.then(
      () => {
        signal.removeEventListener("abort", onAbort);
        resolve();
      },
      (e) => {
        signal.removeEventListener("abort", onAbort);
        reject(e);
      },
    );
  });
}

/**
 * 스텝을 순서대로 실행한다. 새 질문·교육 프로그램 시작·화면 이탈로 signal 이 취소되면
 * 진행 중인 스텝의 대기도 바로 끝내고 다음 스텝부터 멈춘다.
 * 스텝 하나가 실패해도 나머지는 계속한다(별지도는 계속 쓸 수 있어야 한다). 끝까지 실행한 스텝 수를 돌려준다.
 */
export async function runStepsInOrder(
  steps: readonly EduStep[],
  exec: (step: EduStep) => Promise<void>,
  signal: AbortSignal,
  onError?: (e: unknown) => void,
): Promise<number> {
  let ran = 0;
  for (const step of steps) {
    if (signal.aborted) break;
    try {
      await untilAborted(exec(step), signal);
    } catch (e) {
      if (!signal.aborted) onError?.(e);
    }
    if (signal.aborted) break;
    ran++;
  }
  return ran;
}

export const STATUS_RECHECK_MS = 15_000;

/** 패널을 다시 열거나 탭으로 돌아왔을 때 상태를 다시 물을지(너무 잦은 호출은 막는다). */
export function shouldRecheckStatus(
  lastCheckedAt: number,
  now: number,
  minGapMs: number = STATUS_RECHECK_MS,
): boolean {
  return now - lastCheckedAt >= minGapMs;
}

/**
 * 상태 조회 실패를 분류한다. 404(기능이 없는 서버)만 꺼진 것으로 보고,
 * 네트워크 오류·5xx·503 등은 다시 시도할 수 있는 오류로 본다.
 */
export function statusFailureKind(e: unknown): "disabled" | "error" {
  const status =
    typeof e === "object" && e !== null ? (e as { status?: unknown }).status : undefined;
  return status === 404 ? "disabled" : "error";
}

/** 브라우저 음성 인식 생성자(표준 또는 webkit 접두사). 없으면 null — 마이크 버튼을 숨긴다. */
export function speechRecognitionCtor<T>(win: unknown): T | null {
  if (typeof win !== "object" || win === null) return null;
  const w = win as { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };
  const ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return typeof ctor === "function" ? (ctor as T) : null;
}

/** 대화 한 번을 마친 뒤 남은 횟수. 모르면(null) 그대로 둔다. */
export function nextRemaining(remaining: number | null): number | null {
  return remaining === null ? null : Math.max(0, remaining - 1);
}

/** 답변을 받은 뒤 남은 횟수 — 서버가 준 값을 우선 쓰고, 없으면 웹에서 1 줄인다. */
export function remainingAfterAnswer(
  fromServer: number | null,
  current: number | null,
): number | null {
  return fromServer ?? nextRemaining(current);
}
