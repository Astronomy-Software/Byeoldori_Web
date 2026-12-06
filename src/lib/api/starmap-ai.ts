import { apiFetch } from "./client";
import {
  parseChatResponse,
  parseStatus,
  type StarmapAiChatRequest,
  type StarmapAiChatResponse,
  type StarmapAiStatus,
} from "@/lib/starmap-ai";

// 별지도 AI 도우미 API(로그인 필요). 서버 봉투 {success,message,data}는 apiFetch 가 벗긴다.
// 응답 모양은 믿지 않고 starmap-ai 의 검사 함수를 거친다.

export class StarmapAiResponseError extends Error {
  constructor() {
    super("Invalid starmap AI response");
    this.name = "StarmapAiResponseError";
  }
}

// GET /ai/starmap/status → { enabled, remainingToday }
export async function getStarmapAiStatus(signal?: AbortSignal): Promise<StarmapAiStatus> {
  return parseStatus(await apiFetch<unknown>("/ai/starmap/status", { signal }));
}

// POST /ai/starmap/chat → { answer, steps }
export async function sendStarmapAiChat(
  body: StarmapAiChatRequest,
  signal?: AbortSignal,
): Promise<StarmapAiChatResponse> {
  const raw = await apiFetch<unknown>("/ai/starmap/chat", {
    method: "POST",
    body: JSON.stringify(body),
    signal,
  });
  const parsed = parseChatResponse(raw);
  if (!parsed) throw new StarmapAiResponseError();
  return parsed;
}
