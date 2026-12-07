"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Mic, MicOff, SendHorizontal, Volume2, VolumeX, X } from "lucide-react";
import { executeStep } from "@/lib/education-engine";
import type { StellariumControl } from "@/lib/stellarium-control";
import { getStarmapAiStatus, sendStarmapAiChat } from "@/lib/api/starmap-ai";
import { rememberReturnPath } from "@/lib/auth/post-login";
import { getAccessToken, notifySessionExpired } from "@/lib/auth/token";
import { cancelNarration, speakText, warmupVoices } from "@/lib/narration";
import { useAuthStore } from "@/stores/auth-store";
import {
  MAX_MESSAGE_LENGTH,
  aiErrorMessage,
  buildChatRequest,
  clampMessage,
  completedTurns,
  isDailyLimitError,
  isUnauthorized,
  msUntilNextKstMidnight,
  remainingAfterAnswer,
  runStepsInOrder,
  shouldRecheckStatus,
  speechRecognitionCtor,
  statusFailureKind,
  noteAiTimeSpeed,
  takeAiTimeSpeedChange,
  untilAborted,
  REAL_TIME_SPEED,
  type StarmapAiChatResponse,
} from "@/lib/starmap-ai";
import type { EduStep } from "@/types/education";

// 별지도 AI 도우미 — 질문을 보내면 한국어 답변을 보여 주고, 답변에 딸린 별지도 스텝을
// 교육 실행기(executeStep)로 순서대로 실행한다. 답변은 항상 일반 텍스트로만 그린다.

export type AiAvailability =
  | "unknown" // 로그인 상태 확인 전
  | "signed-out"
  | "loading" // 로그인했고 상태를 처음 불러오는 중
  | "error" // 상태를 못 불러옴(다시 시도 가능)
  | "enabled"
  | "disabled"; // 서버가 꺼 둠

const STARMAP_PATH = "/starmap";
// 교육 프로그램이 별지도를 넘겨받아 질문 요청을 끊을 때의 abort 사유
const EDUCATION_TAKEOVER = "education-takeover";
const READ_ALOUD_KEY = "byeoldori_starmap_ai_read_aloud";
const SUGGESTIONS = ["오리온자리 설명해줘", "북두칠성은 어디에 있어?", "카시오페이아자리 보여줘"];

type StatusState =
  | { kind: "loading" }
  | { kind: "error" }
  | { kind: "ready"; enabled: boolean; remainingToday: number | null };

/**
 * 로그인 상태에 따라 AI 도우미를 보여 줄지 정한다. 로그인하면 상태 API를 부르고,
 * 패널을 다시 열거나(열려 있는 동안) 탭으로 돌아오면 다시 확인한다(남은 횟수·켜짐 여부 갱신).
 * 서버가 명시적으로 끈 경우(enabled=false, 404)만 숨기고, 일시적인 실패는 다시 시도할 수 있게 둔다.
 */
export function useStarmapAiAvailability(panelOpen: boolean) {
  const isSignedIn = useAuthStore((s) => s.isSignedIn);
  const [authChecked, setAuthChecked] = useState(false);
  const [status, setStatus] = useState<StatusState>({ kind: "loading" });
  const [checking, setChecking] = useState(false);
  const statusAbortRef = useRef<AbortController | null>(null);
  const lastCheckedRef = useRef(0);

  // 공개 페이지라 AuthGuard 가 없다. 저장된 토큰으로 로그인 상태를 직접 올린다.
  // 확인을 마치기 전에는 아무것도 띄우지 않는다(로그인 안내가 잠깐 깜빡이지 않게).
  useEffect(() => {
    useAuthStore.getState().initAuth();
    // eslint-disable-next-line react-hooks/set-state-in-effect -- 저장소(localStorage)를 읽은 뒤 한 번만 바뀐다
    setAuthChecked(true);
  }, []);

  const signedIn = authChecked && isSignedIn;

  const checkStatus = useCallback(() => {
    statusAbortRef.current?.abort();
    const controller = new AbortController();
    statusAbortRef.current = controller;
    lastCheckedRef.current = Date.now();
    getStarmapAiStatus(controller.signal)
      .then((s) => {
        if (!controller.signal.aborted) setStatus({ kind: "ready", ...s });
      })
      .catch((e) => {
        if (controller.signal.aborted) return;
        // 다른 탭에서 로그아웃했거나 세션이 끝났다 — 이 탭도 로그아웃 상태로 내린다.
        if (isUnauthorized(e)) {
          notifySessionExpired();
          return;
        }
        console.warn("[StarMap AI] 상태 조회 실패:", e);
        const kind = statusFailureKind(e);
        setStatus((prev) =>
          kind === "disabled"
            ? { kind: "ready", enabled: false, remainingToday: null }
            : // 이미 쓰고 있었다면 한 번의 실패로 대화를 닫지 않는다
              prev.kind === "ready" && prev.enabled
              ? prev
              : { kind: "error" },
        );
      })
      .finally(() => {
        if (statusAbortRef.current !== controller) return;
        statusAbortRef.current = null;
        setChecking(false);
      });
  }, []);

  // 로그인하면 확인하고, 로그아웃하면 요청을 끊고 처음 상태로 되돌린다.
  useEffect(() => {
    if (!signedIn) return;
    checkStatus();
    return () => {
      statusAbortRef.current?.abort();
      statusAbortRef.current = null;
      setStatus({ kind: "loading" });
      setChecking(false);
    };
  }, [signedIn, checkStatus]);

  // 패널을 다시 열면, 그리고 열려 있는 동안 탭으로 돌아오면 다시 확인한다.
  useEffect(() => {
    if (!signedIn || !panelOpen) return;
    const recheck = () => {
      if (document.visibilityState === "hidden") return;
      if (shouldRecheckStatus(lastCheckedRef.current, Date.now())) checkStatus();
    };
    recheck();
    window.addEventListener("focus", recheck);
    document.addEventListener("visibilitychange", recheck);
    return () => {
      window.removeEventListener("focus", recheck);
      document.removeEventListener("visibilitychange", recheck);
    };
  }, [signedIn, panelOpen, checkStatus]);

  // 다른 탭에서 로그아웃해 공유 토큰이 지워지면 이 탭도 바로 로그인 안내로 바꾼다(대화도 지워진다).
  useEffect(() => {
    if (!signedIn) return;
    const onStorage = () => {
      if (!getAccessToken()) notifySessionExpired();
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [signedIn]);

  // 오늘 횟수를 다 썼으면 다음 한국 자정 직후에 한 번 다시 확인한다(창을 켜 둔 채 날이 바뀌는 경우).
  const quotaExhausted = status.kind === "ready" && status.enabled && status.remainingToday === 0;
  useEffect(() => {
    if (!signedIn || !quotaExhausted) return;
    const timer = setTimeout(checkStatus, msUntilNextKstMidnight(Date.now()));
    return () => clearTimeout(timer);
  }, [signedIn, quotaExhausted, checkStatus]);

  const retry = useCallback(() => {
    setChecking(true);
    checkStatus();
  }, [checkStatus]);

  const availability: AiAvailability = !authChecked
    ? "unknown"
    : !isSignedIn
      ? "signed-out"
      : status.kind === "ready"
        ? status.enabled
          ? "enabled"
          : "disabled"
        : status.kind;

  const setRemainingToday = useCallback((remainingToday: number | null) => {
    setStatus((s) => (s.kind === "ready" ? { ...s, remainingToday } : s));
  }, []);

  return {
    availability,
    remainingToday: status.kind === "ready" ? status.remainingToday : null,
    setRemainingToday,
    retry,
    checking,
  };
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
  onRetryStatus: () => void;
  checkingStatus: boolean;
  stelReady: boolean;
  // 교육 프로그램이 별지도를 쓰는 중인지(시작 준비 중 포함). 그동안은 별지도를 움직이지 않는다.
  isEducationActive: () => boolean;
  // 교육 프로그램이 시작될 때 페이지가 부를 '즉시 멈춤' 함수를 등록한다(null = 해제).
  registerCancel: (cancel: (() => void) | null) => void;
  getControl: () => StellariumControl | null;
  onClearOverlays: () => void;
}

function PanelHeader({
  subtitle,
  onClose,
  children,
}: {
  subtitle: string;
  onClose: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-2 border-b border-white/10 p-4">
      <div className="min-w-0">
        <h2 className="text-base font-semibold text-white">별지도 AI 도우미</h2>
        <p className="mt-0.5 text-xs text-white/40">{subtitle}</p>
      </div>
      <div className="flex shrink-0 items-center gap-1">
        {children}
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
  );
}

/**
 * 패널 틀. 로그인한 대화(AiChat)는 '켜짐' 상태에서만 따로 마운트한다 —
 * 세션이 끝나면 대화 컴포넌트가 내려가며 요청·별지도 실행·읽기 음성을 모두 정리한다.
 * 패널을 닫아도 대화가 남도록 숨기기만 한다.
 */
export function StarmapAiChatPanel(props: StarmapAiChatPanelProps) {
  const { open, onClose, availability, onRetryStatus, checkingStatus } = props;
  const router = useRouter();

  const goLogin = useCallback(() => {
    rememberReturnPath(STARMAP_PATH);
    router.push("/login");
  }, [router]);

  return (
    <section
      aria-label="별지도 AI 도우미"
      className={`fixed z-40 flex-col overflow-hidden bg-gray-950/95 backdrop-blur-sm inset-x-0 bottom-16 h-[50vh] border-t border-white/10 md:inset-x-auto md:right-0 md:top-0 md:bottom-0 md:h-full md:w-80 md:border-l md:border-t-0 ${
        open ? "flex" : "hidden"
      }`}
    >
      {availability === "enabled" ? (
        <AiChat {...props} />
      ) : (
        <>
          <PanelHeader subtitle="궁금한 별자리를 물어보세요" onClose={onClose} />
          <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6 text-center">
            {availability === "error" ? (
              <>
                <p role="alert" className="text-sm text-white/70">
                  AI 도우미 상태를 불러오지 못했어요.
                </p>
                <button
                  type="button"
                  onClick={onRetryStatus}
                  disabled={checkingStatus}
                  className="rounded-lg border border-white/20 px-4 py-2 text-sm text-white/80 transition-colors hover:bg-white/10 disabled:opacity-40"
                >
                  {checkingStatus ? "확인하는 중..." : "다시 시도"}
                </button>
              </>
            ) : (
              <>
                <p className="text-sm text-white/70">로그인하면 별지도에 바로 물어볼 수 있어요</p>
                <button
                  type="button"
                  onClick={goLogin}
                  className="rounded-lg bg-indigo-600 px-4 py-2 text-sm text-white transition-colors hover:bg-indigo-500"
                >
                  로그인
                </button>
              </>
            )}
          </div>
        </>
      )}
    </section>
  );
}

function AiChat({
  open,
  onClose,
  remainingToday,
  onRemainingChange,
  stelReady,
  isEducationActive,
  registerCancel,
  getControl,
  onClearOverlays,
}: StarmapAiChatPanelProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [readAloud, setReadAloud] = useState(false);
  const [voiceSupported, setVoiceSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const nextIdRef = useRef(1);
  const requestRef = useRef<AbortController | null>(null); // 진행 중인 질문 요청
  const runRef = useRef<AbortController | null>(null); // 진행 중인 별지도 스텝 실행
  const utteranceRef = useRef<SpeechSynthesisUtterance | null>(null); // AI 가 읽고 있는 발화
  const aiLockRef = useRef<number | null>(null); // AI 의 camera-move 가 잡은 카메라 추적 대상
  const aiZoomRef = useRef(false); // 진행 중인 실행에서 AI 가 시야(fov) 애니메이션을 시작했는지
  const recognitionRef = useRef<RecognitionLike | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const openRef = useRef(open);
  const readAloudRef = useRef(false);
  const stelReadyRef = useRef(stelReady);

  useEffect(() => {
    const stored = readStoredFlag(READ_ALOUD_KEY);
    readAloudRef.current = stored;
    setReadAloud(stored);
    setVoiceSupported(speechRecognitionCtor<RecognitionCtor>(window) !== null);
  }, []);

  useEffect(() => {
    stelReadyRef.current = stelReady;
  }, [stelReady]);

  /** AI 가 읽던 답변만 멈춘다(교육 나레이션이 읽는 중이면 건드리지 않는다). */
  const cancelAiSpeech = useCallback(() => {
    if (!utteranceRef.current) return;
    utteranceRef.current = null;
    cancelNarration();
  }, []);

  /**
   * AI 가 잡아 둔 카메라 추적(lock)을 푼다. 실행이 끝난 뒤에도 카메라는 그 대상을 계속 따라가므로
   * 기록을 남겨 두었다가, 아직 그 대상을 따라가고 있을 때만 푼다(다른 사람이 잡은 lock 은 그대로).
   */
  const releaseAiCamera = useCallback(() => {
    const lockId = aiLockRef.current;
    aiLockRef.current = null;
    if (lockId !== null) getControl()?.releaseLockIf(lockId);
  }, [getControl]);

  /**
   * AI 가 바꿔 둔 시간 배속을 실시간으로 되돌린다(빨리 도는 하늘이 남거나 교육 프로그램이 그 상태로
   * 시작하지 않게). 기록은 모듈 전역이라 패널이 내려간 뒤에는 교육 시작이 대신 되돌린다.
   */
  const restoreAiTimeSpeed = useCallback(() => {
    if (takeAiTimeSpeedChange()) getControl()?.setTimeSpeed(REAL_TIME_SPEED);
  }, [getControl]);

  /**
   * 진행 중인 스텝 실행을 멈춘다. 실행 중이었다면 AI 가 시작한 카메라 이동·확대를 그 자리에서 세우고
   * 바꿔 둔 시간 배속도 실시간으로 되돌린다(끝까지 실행된 뒤의 배속은 사용자가 보도록 둔다).
   */
  const cancelRun = useCallback(() => {
    const run = runRef.current;
    if (!run) return;
    runRef.current = null;
    run.abort();
    releaseAiCamera();
    if (aiZoomRef.current) getControl()?.stopZoom();
    aiZoomRef.current = false;
    restoreAiTimeSpeed();
  }, [releaseAiCamera, restoreAiTimeSpeed, getControl]);

  // 교육 프로그램이 시작되면 페이지가 이 함수를 (오버레이를 지우기 전에) 동기로 부른다.
  // 기다리던 질문도 끊는다 — 교육이 끝난 뒤 늦게 온 답이 별지도를 움직이거나 말하지 않게.
  useEffect(() => {
    const takeOver = () => {
      requestRef.current?.abort(EDUCATION_TAKEOVER);
      cancelRun();
      releaseAiCamera();
      restoreAiTimeSpeed();
      cancelAiSpeech();
    };
    registerCancel(takeOver);
    return () => registerCancel(null);
  }, [registerCancel, cancelRun, releaseAiCamera, restoreAiTimeSpeed, cancelAiSpeech]);

  // 패널을 닫으면 듣기와 읽기를 멈춘다(별지도 스텝은 계속 — 닫고 하늘을 보는 경우).
  useEffect(() => {
    openRef.current = open;
    if (!open) {
      recognitionRef.current?.abort();
      cancelAiSpeech();
    }
  }, [open, cancelAiSpeech]);

  // 세션이 끝나 내려가거나 화면을 떠나면 요청·실행·음성을 모두 정리한다.
  useEffect(
    () => () => {
      requestRef.current?.abort();
      requestRef.current = null;
      cancelRun();
      releaseAiCamera();
      restoreAiTimeSpeed();
      cancelAiSpeech();
      recognitionRef.current?.abort();
    },
    [cancelRun, releaseAiCamera, restoreAiTimeSpeed, cancelAiSpeech],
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

  const speakAnswer = useCallback(
    (text: string) => {
      // 응답을 기다리는 사이 바뀌었을 수 있으니 말하기 직전의 설정·화면 상태를 본다.
      if (!readAloudRef.current || !openRef.current || isEducationActive()) return;
      const utterance = speakText(text);
      if (!utterance) return;
      utteranceRef.current = utterance;
      const release = () => {
        if (utteranceRef.current === utterance) utteranceRef.current = null;
      };
      utterance.addEventListener("end", release);
      utterance.addEventListener("error", release);
    },
    [isEducationActive],
  );

  const runSteps = useCallback(
    async (steps: EduStep[], messageId: number) => {
      if (steps.length === 0) return;
      if (isEducationActive()) {
        setNote(messageId, "교육 프로그램이 진행 중이라 별지도는 그대로 두었어요.");
        return;
      }
      const control = getControl();
      if (!control || !stelReadyRef.current) {
        setNote(messageId, "별지도가 준비되지 않아 화면은 움직이지 않았어요.");
        return;
      }
      cancelRun();
      const run = new AbortController();
      runRef.current = run;
      aiZoomRef.current = false;
      const { signal } = run;
      let warnings = 0;
      try {
        onClearOverlays();
        await untilAborted(
          control.waitForCatalog().then(() => undefined),
          signal,
        );
        if (signal.aborted) return;
        await runStepsInOrder(
          steps,
          (step) => {
            const lockBefore = control.currentLockId();
            noteAiTimeSpeed(step);
            if (step.type === "camera-move" && step.fov !== undefined) aiZoomRef.current = true;
            const done = executeStep(step, control, {
              // 허용한 스텝에는 글·이미지가 없다. 답변은 채팅창에만 보인다.
              onText: () => {},
              onImage: () => {},
              onClearOverlays: () => {
                if (!signal.aborted) onClearOverlays();
              },
              onDrawLine: (from, to, color) =>
                signal.aborted ? true : control.drawLine(from, to, color),
              onStepWarning: (message) => {
                warnings++;
                console.warn("[StarMap AI]", message);
              },
            });
            // camera-move 는 executeStep 이 처음 기다리기 전에 lock 을 잡는다. 이 스텝이 새로 잡은
            // lock 만 AI 몫으로 기록한다(실행이 끝나도 남겨 두어 교육 시작 때 풀 수 있게).
            const lockAfter = control.currentLockId();
            if (lockAfter !== null && lockAfter !== lockBefore) aiLockRef.current = lockAfter;
            return done;
          },
          signal,
          (e) => console.error("[StarMap AI] 스텝 실행 실패:", e),
        );
        if (warnings > 0 && !signal.aborted) {
          setNote(messageId, "일부 천체는 별지도에서 찾지 못했어요.");
        }
      } finally {
        if (runRef.current === run) {
          runRef.current = null;
          // camera-move 는 확대 시간만큼 기다린 뒤 끝나므로 끝까지 실행됐으면 진행 중인 확대가 없다
          aiZoomRef.current = false;
        }
      }
    },
    [isEducationActive, getControl, cancelRun, onClearOverlays, setNote],
  );

  const send = useCallback(
    async (text: string) => {
      if (sending) return;
      const body = buildChatRequest(text, completedTurns(messages));
      if (!body) return;

      // 듣던 중이면 버린다(stop 은 늦게 도착한 결과로 비운 입력창을 다시 채운다).
      recognitionRef.current?.abort();
      cancelRun(); // 이전 답변의 스텝이 아직 돌고 있으면 멈춘다
      cancelAiSpeech();
      setVoiceError(null);
      addMessage({ role: "user", text: body.message });
      setInput("");
      setSending(true);

      const controller = new AbortController();
      requestRef.current = controller;
      let answer: StarmapAiChatResponse;
      try {
        answer = await sendStarmapAiChat(body, controller.signal);
      } catch (e) {
        if (controller.signal.aborted) {
          if (controller.signal.reason === EDUCATION_TAKEOVER) {
            addMessage({
              role: "error",
              text: "교육 프로그램이 시작되어 질문을 멈췄어요. 다시 물어봐 주세요.",
            });
          }
          return;
        }
        // 세션이 끝났다(다른 탭 로그아웃 포함) — 로그인 안내로 바뀌며 대화가 지워진다.
        if (isUnauthorized(e)) {
          notifySessionExpired();
          return;
        }
        if (isDailyLimitError(e)) onRemainingChange(0);
        else console.warn("[StarMap AI] 질문 실패:", e);
        addMessage({ role: "error", text: aiErrorMessage(e) });
        return;
      } finally {
        if (requestRef.current === controller) requestRef.current = null;
        setSending(false); // 내려간 뒤라면 아무 일도 하지 않는다
      }
      // 기다리는 사이 교육이 시작됐거나 세션이 끝났거나 화면을 떠났으면(요청이 끊겼으면) 결과를 버린다.
      if (controller.signal.aborted) return;

      const id = addMessage({ role: "assistant", text: answer.answer });
      onRemainingChange(remainingAfterAnswer(answer.remainingToday, remainingToday));
      speakAnswer(answer.answer);
      await runSteps(answer.steps, id);
    },
    [
      sending,
      messages,
      cancelRun,
      cancelAiSpeech,
      addMessage,
      onRemainingChange,
      remainingToday,
      speakAnswer,
      runSteps,
    ],
  );

  const toggleReadAloud = useCallback(() => {
    const next = !readAloudRef.current;
    readAloudRef.current = next;
    setReadAloud(next);
    storeFlag(READ_ALOUD_KEY, next);
    if (next) warmupVoices();
    else cancelAiSpeech();
  }, [cancelAiSpeech]);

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
        if (recognitionRef.current !== rec) return;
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

  const limitReached = remainingToday === 0;
  const canSend = !sending && !limitReached && input.trim() !== "";

  return (
    <>
      <PanelHeader
        subtitle={
          remainingToday !== null
            ? `오늘 ${remainingToday}번 더 물어볼 수 있어요`
            : "궁금한 별자리를 물어보세요"
        }
        onClose={onClose}
      >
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
      </PanelHeader>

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
        <div className="mt-1 flex justify-between text-[11px] text-white/60">
          <span>AI 답변은 틀릴 수 있어요.</span>
          <span aria-live="off">
            {input.length}/{MAX_MESSAGE_LENGTH}
          </span>
        </div>
      </form>
    </>
  );
}
