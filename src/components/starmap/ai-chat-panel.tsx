"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Mic, MicOff, SendHorizontal, Volume2, VolumeX, X } from "lucide-react";
import { executeStep } from "@/lib/education-engine";
import type { StellariumControl } from "@/lib/stellarium-control";
import { getStarmapAiStatus, sendStarmapAiChat } from "@/lib/api/starmap-ai";
import { rememberReturnPath } from "@/lib/auth/post-login";
import { cancelNarration, speakText, warmupVoices } from "@/lib/narration";
import { useAuthStore } from "@/stores/auth-store";
import {
  MAX_MESSAGE_LENGTH,
  aiErrorMessage,
  buildChatRequest,
  clampMessage,
  completedTurns,
  isDailyLimitError,
  remainingAfterAnswer,
  runStepsInOrder,
  speechRecognitionCtor,
} from "@/lib/starmap-ai";
import type { EduStep } from "@/types/education";

// 별지도 AI 도우미 — 질문을 보내면 한국어 답변을 보여 주고, 답변에 딸린 별지도 스텝을
// 교육 실행기(executeStep)로 순서대로 실행한다. 답변은 항상 일반 텍스트로만 그린다.

export type AiAvailability = "unknown" | "signed-out" | "loading" | "enabled" | "disabled";

const STARMAP_PATH = "/starmap";
const READ_ALOUD_KEY = "byeoldori_starmap_ai_read_aloud";
const SUGGESTIONS = ["오리온자리 설명해줘", "북두칠성은 어디에 있어?", "카시오페이아자리 보여줘"];

/**
 * 로그인 상태에 따라 AI 도우미를 보여 줄지 정한다. 로그인했으면 상태 API를 한 번 부른다.
 * 꺼져 있거나(enabled=false) 상태를 못 읽으면 "disabled" — 화면에서 도우미를 숨긴다.
 */
export function useStarmapAiAvailability() {
  const isSignedIn = useAuthStore((s) => s.isSignedIn);
  const [authChecked, setAuthChecked] = useState(false);
  const [status, setStatus] = useState<{
    enabled: boolean | null; // null = 불러오는 중
    remainingToday: number | null;
  }>({ enabled: null, remainingToday: null });

  // 공개 페이지라 AuthGuard 가 없다. 저장된 토큰으로 로그인 상태를 직접 올린다.
  // 확인을 마치기 전에는 아무것도 띄우지 않는다(로그인 안내가 잠깐 깜빡이지 않게).
  useEffect(() => {
    useAuthStore.getState().initAuth();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 저장소(localStorage)를 읽은 뒤 한 번만 바뀐다
    setAuthChecked(true);
  }, []);

  useEffect(() => {
    if (!authChecked || !isSignedIn) return;
    let cancelled = false;
    getStarmapAiStatus()
      .then((s) => {
        if (!cancelled) setStatus(s);
      })
      .catch((e) => {
        // 도우미를 못 쓰더라도 별지도는 그대로 쓸 수 있어야 한다 — 숨기기만 한다.
        console.warn("[StarMap AI] 상태 조회 실패:", e);
        if (!cancelled) setStatus({ enabled: false, remainingToday: null });
      });
    return () => {
      cancelled = true;
      // 로그아웃 뒤 다시 로그인하면 상태를 새로 불러온다.
      setStatus({ enabled: null, remainingToday: null });
    };
  }, [authChecked, isSignedIn]);

  const availability: AiAvailability = !authChecked
    ? "unknown"
    : !isSignedIn
      ? "signed-out"
      : status.enabled === null
        ? "loading"
        : status.enabled
          ? "enabled"
          : "disabled";

  const setRemainingToday = useCallback((remainingToday: number | null) => {
    setStatus((s) => ({ ...s, remainingToday }));
  }, []);

  return { availability, remainingToday: status.remainingToday, setRemainingToday };
}

// Web Speech API 음성 인식(브라우저마다 이름이 달라 필요한 만큼만 타입을 둔다)
interface RecognitionResultEvent {
  results: ArrayLike<ArrayLike<{ transcript: string }>>;
}
interface RecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: RecognitionResultEvent) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type RecognitionCtor = new () => RecognitionLike;

function voiceErrorMessage(code: string | undefined): string | null {
  if (code === "aborted") return null;
  if (code === "not-allowed" || code === "service-not-allowed") {
    return "마이크 사용이 허용되지 않았어요. 브라우저 설정에서 마이크를 허용해 주세요.";
  }
  if (code === "no-speech") return "말소리가 들리지 않았어요. 다시 눌러 말해 주세요.";
  return "음성을 알아듣지 못했어요. 글자로 입력해 주세요.";
}

function readStoredFlag(key: string): boolean {
  try {
    return window.localStorage.getItem(key) === "on";
  } catch {
    return false;
  }
}

function storeFlag(key: string, on: boolean): void {
  try {
    window.localStorage.setItem(key, on ? "on" : "off");
  } catch {
    // 저장이 막힌 환경 — 이번 방문 동안만 유지된다.
  }
}

type ChatMessage = {
  id: number;
  role: "user" | "assistant" | "error";
  text: string;
  note?: string;
};

interface StarmapAiChatPanelProps {
  open: boolean;
  onClose: () => void;
  availability: AiAvailability;
  remainingToday: number | null;
  onRemainingChange: (remaining: number | null) => void;
  stelReady: boolean;
  // 교육 프로그램이 진행 중이면 별지도를 움직이지 않는다(프로그램 화면이 깨지지 않게).
  programActive: boolean;
  getControl: () => StellariumControl | null;
  onClearOverlays: () => void;
}

export function StarmapAiChatPanel({
  open,
  onClose,
  availability,
  remainingToday,
  onRemainingChange,
  stelReady,
  programActive,
  getControl,
  onClearOverlays,
}: StarmapAiChatPanelProps) {
  const router = useRouter();
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [readAloud, setReadAloud] = useState(false);
  const [voiceSupported, setVoiceSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const nextIdRef = useRef(1);
  const runSeqRef = useRef(0); // 스텝 실행 순번 — 바뀌면 진행 중인 실행이 멈춘다
  const abortRef = useRef<AbortController | null>(null);
  const recognitionRef = useRef<RecognitionLike | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const programActiveRef = useRef(programActive);
  const stelReadyRef = useRef(stelReady);

  useEffect(() => {
    setReadAloud(readStoredFlag(READ_ALOUD_KEY));
    setVoiceSupported(speechRecognitionCtor<RecognitionCtor>(window) !== null);
  }, []);

  useEffect(() => {
    stelReadyRef.current = stelReady;
  }, [stelReady]);

  // 교육 프로그램이 시작되면 진행 중인 AI 스텝 실행을 멈춘다.
  useEffect(() => {
    programActiveRef.current = programActive;
    if (programActive) runSeqRef.current++;
  }, [programActive]);

  // 패널을 닫으면 듣기를 멈춘다.
  useEffect(() => {
    if (!open) recognitionRef.current?.abort();
  }, [open]);

  // 화면을 떠나면 요청·실행·음성 인식을 모두 정리한다(읽기 음성은 페이지가 정리한다).
  useEffect(
    () => () => {
      runSeqRef.current++;
      abortRef.current?.abort();
      recognitionRef.current?.abort();
    },
    [],
  );

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, sending]);

  const addMessage = useCallback((m: Omit<ChatMessage, "id">): number => {
    const id = nextIdRef.current++;
    setMessages((prev) => [...prev, { ...m, id }]);
    return id;
  }, []);

  const setNote = useCallback((id: number, note: string) => {
    setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, note } : m)));
  }, []);

  const runSteps = useCallback(
    async (steps: EduStep[], messageId: number) => {
      if (steps.length === 0) return;
      const control = getControl();
      if (programActiveRef.current) {
        setNote(messageId, "교육 프로그램이 진행 중이라 별지도는 그대로 두었어요.");
        return;
      }
      if (!control || !stelReadyRef.current) {
        setNote(messageId, "별지도가 준비되지 않아 화면은 움직이지 않았어요.");
        return;
      }
      const seq = ++runSeqRef.current;
      const cancelled = () => seq !== runSeqRef.current;
      let warnings = 0;

      onClearOverlays();
      await control.waitForCatalog();
      await runStepsInOrder(
        steps,
        (step) =>
          executeStep(step, control, {
            // 허용한 스텝에는 글·이미지가 없다. 답변은 채팅창에만 보인다.
            onText: () => {},
            onImage: () => {},
            onClearOverlays: () => {
              if (!cancelled()) onClearOverlays();
            },
            onDrawLine: (from, to, color) =>
              cancelled() ? true : control.drawLine(from, to, color),
            onStepWarning: (message) => {
              warnings++;
              console.warn("[StarMap AI]", message);
            },
          }),
        cancelled,
        (e) => console.error("[StarMap AI] 스텝 실행 실패:", e),
      );
      if (warnings > 0 && !cancelled()) {
        setNote(messageId, "일부 천체는 별지도에서 찾지 못했어요.");
      }
    },
    [getControl, onClearOverlays, setNote],
  );

  const send = useCallback(
    async (text: string) => {
      if (sending) return;
      const body = buildChatRequest(text, completedTurns(messages));
      if (!body) return;

      // 듣던 중이면 버린다(stop 은 늦게 도착한 결과로 비운 입력창을 다시 채운다).
      recognitionRef.current?.abort();
      runSeqRef.current++; // 이전 답변의 스텝이 아직 돌고 있으면 멈춘다
      setVoiceError(null);
      addMessage({ role: "user", text: body.message });
      setInput("");
      setSending(true);

      const controller = new AbortController();
      abortRef.current = controller;
      let answer;
      try {
        answer = await sendStarmapAiChat(body, controller.signal);
      } catch (e) {
        if (controller.signal.aborted) return;
        if (isDailyLimitError(e)) onRemainingChange(0);
        else console.warn("[StarMap AI] 질문 실패:", e);
        addMessage({ role: "error", text: aiErrorMessage(e) });
        return;
      } finally {
        if (abortRef.current === controller) abortRef.current = null;
        if (!controller.signal.aborted) setSending(false);
      }

      const id = addMessage({ role: "assistant", text: answer.answer });
      onRemainingChange(remainingAfterAnswer(answer.remainingToday, remainingToday));
      if (readAloud) speakText(answer.answer);
      await runSteps(answer.steps, id);
    },
    [sending, messages, addMessage, onRemainingChange, remainingToday, readAloud, runSteps],
  );

  const toggleReadAloud = useCallback(() => {
    setReadAloud((on) => {
      const next = !on;
      storeFlag(READ_ALOUD_KEY, next);
      if (next) warmupVoices();
      else cancelNarration();
      return next;
    });
  }, []);

  const toggleListening = useCallback(() => {
    if (recognitionRef.current) {
      recognitionRef.current.stop();
      return;
    }
    const Ctor = speechRecognitionCtor<RecognitionCtor>(window);
    if (!Ctor) return;
    setVoiceError(null);
    const base = input.trim() ? `${input.trim()} ` : "";
    try {
      const rec = new Ctor();
      rec.lang = "ko-KR";
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      rec.onresult = (e) => {
        let heard = "";
        for (let i = 0; i < e.results.length; i++) heard += e.results[i][0]?.transcript ?? "";
        setInput(clampMessage(base + heard));
      };
      rec.onerror = (e) => {
        const msg = voiceErrorMessage(e.error);
        if (msg) setVoiceError(msg);
      };
      rec.onend = () => {
        if (recognitionRef.current === rec) recognitionRef.current = null;
        setListening(false);
      };
      recognitionRef.current = rec;
      rec.start();
      setListening(true);
    } catch (e) {
      console.warn("[StarMap AI] 음성 인식 시작 실패:", e);
      recognitionRef.current = null;
      setListening(false);
      setVoiceError(voiceErrorMessage(undefined));
    }
  }, [input]);

  const goLogin = useCallback(() => {
    rememberReturnPath(STARMAP_PATH);
    router.push("/login");
  }, [router]);

  const limitReached = remainingToday === 0;
  const canSend = !sending && !limitReached && input.trim() !== "";

  return (
    <section
      aria-label="별지도 AI 도우미"
      className={`fixed z-40 flex-col overflow-hidden bg-gray-950/95 backdrop-blur-sm inset-x-0 bottom-16 h-[50vh] border-t border-white/10 md:inset-x-auto md:right-0 md:top-0 md:bottom-0 md:h-full md:w-80 md:border-l md:border-t-0 ${
        open ? "flex" : "hidden"
      }`}
    >
      <div className="flex items-start justify-between gap-2 border-b border-white/10 p-4">
        <div className="min-w-0">
          <h2 className="text-base font-semibold text-white">별지도 AI 도우미</h2>
          <p className="mt-0.5 text-xs text-white/40">
            {availability !== "enabled"
              ? "궁금한 별자리를 물어보세요"
              : remainingToday !== null
                ? `오늘 ${remainingToday}번 더 물어볼 수 있어요`
                : "궁금한 별자리를 물어보세요"}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {availability === "enabled" && (
            <button
              type="button"
              onClick={toggleReadAloud}
              aria-pressed={readAloud}
              title="답변 읽어 주기"
              className={`flex h-8 items-center gap-1 rounded-full px-2 text-xs transition-colors hover:bg-white/10 ${
                readAloud ? "text-indigo-300" : "text-white/50"
              }`}
            >
              {readAloud ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              읽어 주기
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="AI 도우미 닫기"
            className="flex h-8 w-8 items-center justify-center rounded-full text-white/50 transition-colors hover:bg-white/10 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {availability !== "enabled" ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
          <p className="text-sm text-white/70">로그인하면 별지도에 바로 물어볼 수 있어요</p>
          <button
            type="button"
            onClick={goLogin}
            className="rounded-lg bg-indigo-600 px-4 py-2 text-sm text-white transition-colors hover:bg-indigo-500"
          >
            로그인
          </button>
        </div>
      ) : (
        <>
          <div
            ref={listRef}
            role="log"
            aria-live="polite"
            className="flex-1 space-y-2 overflow-y-auto p-3"
          >
            {messages.length === 0 && (
              <div className="space-y-2 pt-2">
                <p className="text-xs leading-relaxed text-white/50">
                  별자리나 별 이름을 물어보면 설명하고 별지도에서 바로 보여 드려요.
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => send(s)}
                      disabled={sending || limitReached}
                      className="rounded-full border border-white/15 bg-white/5 px-3 py-1 text-xs text-white/70 transition-colors hover:bg-white/10 disabled:opacity-40"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            )}
            {messages.map((m) =>
              m.role === "user" ? (
                <div key={m.id} className="flex justify-end">
                  <p className="max-w-[85%] whitespace-pre-wrap break-words rounded-2xl rounded-br-sm bg-indigo-600/80 px-3 py-2 text-sm text-white">
                    {m.text}
                  </p>
                </div>
              ) : m.role === "assistant" ? (
                <div key={m.id} className="max-w-[92%]">
                  <p className="whitespace-pre-wrap break-words rounded-2xl rounded-bl-sm border border-white/10 bg-white/5 px-3 py-2 text-sm leading-relaxed text-white/90">
                    {m.text}
                  </p>
                  {m.note && <p className="mt-1 px-1 text-[11px] text-white/40">{m.note}</p>}
                </div>
              ) : (
                <div
                  key={m.id}
                  role="alert"
                  className="rounded-xl border border-red-400/40 bg-red-500/10 px-3 py-2 text-xs leading-relaxed text-red-300"
                >
                  {m.text}
                </div>
              ),
            )}
            {sending && <p className="px-1 text-xs text-white/40">별도리가 답을 찾는 중...</p>}
          </div>

          <form
            className="border-t border-white/10 p-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (canSend) send(input);
            }}
          >
            {voiceError && (
              <p role="alert" className="mb-2 text-[11px] text-red-300">
                {voiceError}
              </p>
            )}
            {limitReached && (
              <p className="mb-2 text-[11px] text-white/50">오늘 질문할 수 있는 횟수를 모두 썼어요.</p>
            )}
            <div className="flex items-end gap-2">
              <textarea
                value={input}
                onChange={(e) => setInput(clampMessage(e.target.value))}
                onKeyDown={(e) => {
                  // 한글 조합 중 Enter 는 글자 확정이다 — 보내지 않는다.
                  if (e.key !== "Enter" || e.shiftKey) return;
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  e.preventDefault();
                  if (canSend) send(input);
                }}
                maxLength={MAX_MESSAGE_LENGTH}
                rows={2}
                placeholder={listening ? "듣고 있어요..." : "예) 오리온자리 설명해줘"}
                aria-label="AI 도우미에게 할 질문"
                disabled={limitReached}
                className="min-h-[2.75rem] flex-1 resize-none rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-white/30 focus:border-indigo-400/60 focus:outline-none disabled:opacity-40"
              />
              <div className="flex flex-col gap-1">
                {voiceSupported && (
                  <button
                    type="button"
                    onClick={toggleListening}
                    disabled={sending || limitReached}
                    aria-pressed={listening}
                    aria-label={listening ? "음성 입력 멈추기" : "음성으로 질문하기"}
                    title={listening ? "음성 입력 멈추기" : "음성으로 질문하기"}
                    className={`flex h-9 w-9 items-center justify-center rounded-lg transition-colors disabled:opacity-30 ${
                      listening
                        ? "bg-red-500/80 text-white hover:bg-red-500"
                        : "bg-white/10 text-white/70 hover:bg-white/20 hover:text-white"
                    }`}
                  >
                    {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
                  </button>
                )}
                <button
                  type="submit"
                  disabled={!canSend}
                  aria-label="질문 보내기"
                  title="질문 보내기"
                  className="flex h-9 w-9 items-center justify-center rounded-lg bg-indigo-600 text-white transition-colors hover:bg-indigo-500 disabled:opacity-30"
                >
                  <SendHorizontal className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="mt-1 flex justify-between text-[10px] text-white/30">
              <span>AI 답변은 틀릴 수 있어요.</span>
              <span aria-live="off">
                {input.length}/{MAX_MESSAGE_LENGTH}
              </span>
            </div>
          </form>
        </>
      )}
    </section>
  );
}
