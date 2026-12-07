"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { StellariumControl } from "@/lib/stellarium-control";
import { executeStep } from "@/lib/education-engine";
import { readProgramId } from "@/lib/starmap-query";
import { REAL_TIME_SPEED, takeAiTimeSpeedChange } from "@/lib/starmap-ai";
import { viewerStepLabel } from "@/lib/education-step-label";
import { loadProgramById } from "@/lib/education-program-loader";
import {
  listPrograms,
  incrementProgramView,
  submitQuizAttempt,
  type ProgramSummary,
} from "@/lib/api/education-program";
import { ApiError } from "@/lib/api/client";
import { getAccessToken } from "@/lib/auth/token";
import { QuizCard } from "@/components/education/quiz-card";
import {
  StarmapAiChatPanel,
  useStarmapAiAvailability,
} from "@/components/starmap/ai-chat-panel";
import { Live2DCharacter } from "@/components/live2d-character";
import { characterManager } from "@/lib/character-manager";
import {
  speak,
  cancelNarration,
  warmupVoices,
  isNarrationEnabled,
  setNarrationEnabled,
} from "@/lib/narration";
import { toast } from "sonner";
import type {
  CharacterPosition,
  EducationProgram,
  EduStep,
  ImagePosition,
} from "@/types/education";

// 별도리 캐릭터 위치. "hidden"은 렌더 자체를 생략하므로 맵에 없다.
// 모바일은 별지도를 덜 가리도록 기본(h-64 w-48)의 75% 크기로 두고, 데스크톱은 기본과 같다.
// 캔버스 크기는 Live2D 초기화 시점에 고정되므로 교육 모드의 추가 축소는 크기가 아닌 scale 로 한다.
const CHARACTER_BASE = "pointer-events-none fixed z-40 h-48 w-36 origin-bottom md:h-80 md:w-64";
// 수평(x)만 담는다 — 수직(bottom)은 모바일 하단 시트 유무에 따라 런타임에 결정한다.
const CHARACTER_X: Record<Exclude<CharacterPosition, "hidden">, string> = {
  "bottom-right": "right-0",
  "bottom-left": "left-0",
  "bottom-center": "left-1/2 -translate-x-1/2",
};

// 말풍선은 캐릭터와 같은 축(x)을 따라간다. 캐릭터가 숨겨져도 자막은 읽혀야 하므로 중앙.
const BUBBLE_X: Record<CharacterPosition, string> = {
  "bottom-right": "right-[16px] md:right-[20px]",
  "bottom-left": "left-[16px] md:left-[20px]",
  "bottom-center": "left-1/2 -translate-x-1/2",
  hidden: "left-1/2 -translate-x-1/2",
};
// 데스크톱에서 말풍선 수직 위치(캐릭터 머리 위). 모바일은 하단 시트 위로 도킹한다.
const BUBBLE_Y_DESKTOP: Record<CharacterPosition, string> = {
  "bottom-right": "md:bottom-[340px]",
  "bottom-left": "md:bottom-[340px]",
  "bottom-center": "md:bottom-[340px]",
  hidden: "md:bottom-6",
};

const IMAGE_POS: Record<ImagePosition, string> = {
  "top-left": "top-4 left-4",
  "top-center": "top-4 left-1/2 -translate-x-1/2",
  "top-right": "top-4 right-4",
  "bottom-left": "bottom-36 left-4",
  "bottom-center": "bottom-36 left-1/2 -translate-x-1/2",
  "bottom-right": "bottom-36 right-4",
  "center-left": "top-1/2 -translate-y-1/2 left-4",
  "center-right": "top-1/2 -translate-y-1/2 right-4",
};

const PROGRAM_PAGE_SIZE = 20;

const DIFF_LABEL: Record<string, string> = {
  BEGINNER: "입문",
  INTERMEDIATE: "중급",
  ADVANCED: "고급",
};

const DIFF_COLOR: Record<string, string> = {
  BEGINNER: "text-green-400",
  INTERMEDIATE: "text-yellow-400",
  ADVANCED: "text-red-400",
};

type ImageOverlay = { url: string; position: ImagePosition; width: string };

// 프로그램을 마친 뒤 교육 패널에 보여줄 퀴즈 결과.
// recorded: true=서버에 기록됨, false=기록 안 됨(미발행 미리보기), null=비로그인이라 제출 안 함
type QuizSummary = {
  title: string;
  score: number;
  total: number;
  recorded: boolean | null;
  failed?: boolean;
};

function quizStepsOf(program: EducationProgram): EduStep[] {
  return program.steps.filter((s) => s.type === "quiz" && s.id);
}

// 프로그램 로드 실패를 사용자에게 설명 가능한 문구로 바꾼다.
// 403은 아직 PUBLISHED 가 아닌 프로그램(작성자 외 접근 불가)이 대부분이다.
function programErrorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    // 서버는 비로그인으로 미발행 프로그램을 열면 401, 로그인했지만 권한이 없으면 403 을 준다
    if (e.status === 401) return "로그인이 필요한 프로그램입니다.";
    if (e.status === 403) return "아직 발행되지 않은 프로그램입니다.";
    if (e.status === 404) return "프로그램을 찾을 수 없습니다.";
  }
  return "프로그램을 불러오지 못했습니다.";
}

export default function StarMapPage() {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const controlRef = useRef<StellariumControl | null>(null);
  const closingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [stelReady, setStelReady] = useState(false);
  // 마스코트(Live2D)는 별지도 엔진이 준비된 뒤에 불러온다. 둘을 동시에 불러오면 첫 로딩에서 서로 느려진다.
  // 엔진이 실패해도 마스코트는 보여 주고, 한 번 띄운 뒤에는 다시 시도해도 내리지 않는다.
  const [mascotReady, setMascotReady] = useState(false);
  // 엔진이 제한 시간 안에 준비되지 않음(WebGL 미지원·로드 실패 등). 다시 시도하면 iframe을 새로 띄운다.
  const [stelFailed, setStelFailed] = useState(false);
  const [stelAttempt, setStelAttempt] = useState(0);
  const [eduMode, setEduMode] = useState(false);
  const [programs, setPrograms] = useState<ProgramSummary[]>([]);
  const [programPage, setProgramPage] = useState<{ page: number; totalPages: number } | null>(null);
  const [loadingMorePrograms, setLoadingMorePrograms] = useState(false);
  // 목록 로드 실패한 페이지 번호(재시도용). null이면 오류 없음.
  const [programsFailedPage, setProgramsFailedPage] = useState<number | null>(null);
  const [activeProgram, setActiveProgram] = useState<EducationProgram | null>(null);
  const [stepIndex, setStepIndex] = useState(0);
  const [charText, setCharText] = useState<string | null>(null);
  const [imageOverlay, setImageOverlay] = useState<ImageOverlay | null>(null);
  const [selectedStar, setSelectedStar] = useState<string | null>(null);
  const [loadingProgram, setLoadingProgram] = useState(false);
  const [programError, setProgramError] = useState<string | null>(null);
  const [characterPosition, setCharacterPosition] =
    useState<CharacterPosition>("bottom-right");
  // 나레이션 음소거(WCAG 1.4.2). 초기값은 마운트 후 localStorage에서 읽어 하이드레이션 불일치를 피한다.
  const [narrationMuted, setNarrationMuted] = useState(false);
  // 퀴즈 스텝 id → 고른 보기. 첫 응답만 기록한다(되돌리기 없음).
  const [quizAnswers, setQuizAnswers] = useState<Record<string, number>>({});
  const [quizSummary, setQuizSummary] = useState<QuizSummary | null>(null);
  // 별지도 AI 도우미 — 로그인 전에는 로그인 안내, 상태를 못 읽으면 다시 시도 안내, 서버가 꺼 두었으면 숨긴다.
  const [aiOpen, setAiOpen] = useState(false);
  const ai = useStarmapAiAvailability(aiOpen);
  const aiVisible =
    ai.availability === "signed-out" ||
    ai.availability === "enabled" ||
    ai.availability === "error";
  // 교육 패널과 같은 자리(데스크톱 오른쪽·모바일 하단 시트)를 쓰므로 교육 패널이 열리면 가린다.
  const aiPanelOpen = aiOpen && aiVisible && !eduMode;
  const sheetOpen = eduMode || aiPanelOpen;
  const getControl = useCallback(() => controlRef.current, []);
  const aiTriggerRef = useRef<HTMLButtonElement>(null);
  // 패널 안에서 닫으면 포커스를 여는 버튼으로 되돌린다(숨겨진 버튼에 포커스가 남지 않게).
  const closeAi = useCallback(() => {
    setAiOpen(false);
    aiTriggerRef.current?.focus();
  }, []);
  // 교육 프로그램이 별지도를 쓰는 중인지(시작 준비 중 포함). AI 스텝 실행·읽기를 막는 데 쓴다.
  const eduOwnsMapRef = useRef(false);
  const isEducationActive = useCallback(() => eduOwnsMapRef.current, []);
  // AI 도우미가 등록한 '즉시 멈춤' 함수. 교육 프로그램을 시작할 때 가장 먼저 부른다.
  const aiCancelRef = useRef<(() => void) | null>(null);
  const registerAiCancel = useCallback((cancel: (() => void) | null) => {
    aiCancelRef.current = cancel;
  }, []);

  useEffect(() => {
    setNarrationMuted(!isNarrationEnabled());
  }, []);

  const toggleMute = useCallback(() => {
    setNarrationMuted((muted) => {
      const next = !muted;
      // enabled = !muted. off로 끄면 setNarrationEnabled 내부에서 cancelNarration까지 처리한다.
      setNarrationEnabled(!next);
      return next;
    });
  }, []);

  // 교육 프로그램(MongoDB) 공개 목록 로드 — 첫 페이지 이후는 '더 보기'로 이어 받는다.
  const loadProgramPage = useCallback((page: number) => {
    setLoadingMorePrograms(true);
    setProgramsFailedPage(null);
    listPrograms({ page, size: PROGRAM_PAGE_SIZE })
      .then((r) => {
        setPrograms((prev) => {
          const base = page === 0 ? [] : prev;
          const seen = new Set(base.map((p) => p.id));
          return [...base, ...r.content.filter((p) => !seen.has(p.id))];
        });
        setProgramPage({ page: r.page, totalPages: r.totalPages });
      })
      .catch((e) => {
        console.error("[StarMap] 교육 프로그램 목록 로드 실패:", e);
        setProgramsFailedPage(page);
      })
      .finally(() => setLoadingMorePrograms(false));
  }, []);

  useEffect(() => {
    loadProgramPage(0);
  }, [loadProgramPage]);

  // Stellarium 컨트롤 초기화 — stelAttempt가 바뀌면(다시 시도) 새 iframe에 다시 붙는다.
  useEffect(() => {
    if (!iframeRef.current) return;
    const ctrl = new StellariumControl(iframeRef.current);
    controlRef.current = ctrl;
    let cancelled = false;

    ctrl.waitForReady(60000).then((ready) => {
      if (cancelled) return;
      setMascotReady(true);
      if (!ready) {
        console.warn("[StarMap] Stellarium 준비 타임아웃");
        setStelFailed(true);
        // ?programId= 링크로 들어왔다면 프로그램이 왜 안 열리는지 교육 패널에도 알린다.
        if (readProgramId(window.location.search)) {
          setProgramError("별지도를 불러오지 못해 프로그램을 열 수 없습니다. 다시 시도해 주세요.");
          setEduMode(true);
        }
        return;
      }
      setStelReady(true);
      ctrl.onStarSelected((name) => setSelectedStar(name));
    });
    return () => {
      cancelled = true;
    };
  }, [stelAttempt]);

  const retryStellarium = useCallback(() => {
    setStelFailed(false);
    setProgramError(null);
    setStelAttempt((n) => n + 1);
  }, []);

  // iframe→parent postMessage 리스너
  useEffect(() => {
    const handler = (e: MessageEvent) => {
      // 같은 출처의 별지도 iframe 이 보낸 것만 받는다(다른 창이 보낸 메시지·문자열이 아닌 값은 무시)
      if (e.origin !== window.location.origin) return;
      if (e.data?.type === "BYEOLDORI_STAR_SELECTED") {
        setSelectedStar(typeof e.data.name === "string" && e.data.name ? e.data.name : null);
      }
    };
    window.addEventListener("message", handler);
    return () => window.removeEventListener("message", handler);
  }, []);

  // 프로그램이 끝나거나 닫히면 별지도를 다시 AI 도우미가 쓸 수 있다.
  useEffect(() => {
    eduOwnsMapRef.current = activeProgram !== null;
  }, [activeProgram]);

  const clearAllOverlays = useCallback(() => {
    controlRef.current?.clearOverlays();
    setImageOverlay(null);
  }, []);

  const startProgram = useCallback(
    async (program: EducationProgram) => {
      // 별지도를 교육이 넘겨받는다 — 오버레이를 지우거나 기다리기 전에 AI 실행·읽기를 동기로 멈춘다.
      eduOwnsMapRef.current = true;
      aiCancelRef.current?.();
      // AI 도우미가 내려간 뒤라도(로그아웃 등) AI 가 바꿔 둔 시간 배속이 남아 있으면 실시간으로 되돌린다.
      if (takeAiTimeSpeedChange()) controlRef.current?.setTimeSpeed(REAL_TIME_SPEED);
      warmupVoices(); // 사용자 제스처 시점에 음성 목록 로드
      clearAllOverlays();
      setCharText(null);
      setProgramError(null);
      setCharacterPosition("bottom-right"); // 프로그램마다 기본 위치에서 시작
      setQuizAnswers({});
      setQuizSummary(null);
      // 별 카탈로그가 아직 로드 중이면 getObj가 null을 반환해 카메라 이동·별 강조가
      // 조용히 실패한다. 첫 스텝 실행 전에 조회 가능해질 때까지 기다린다.
      await controlRef.current?.waitForCatalog();
      setActiveProgram(program);
      setStepIndex(0);
      setEduMode(true);
    },
    [clearAllOverlays],
  );

  // ?programId= 쿼리 처리 — stelReady 후 자동 실행
  useEffect(() => {
    const programId = readProgramId(window.location.search);
    if (!programId || !stelReady) return;

    setLoadingProgram(true);
    setProgramError(null);
    loadProgramById(programId)
      .then(async (program) => {
        await startProgram(program);
        incrementProgramView(programId).catch(() => {});
      })
      .catch((e) => {
        console.error("[StarMap] 프로그램 로드 실패:", e);
        const msg = programErrorMessage(e);
        setProgramError(msg);
        toast.error(msg);
        setEduMode(true); // 오류를 볼 수 있도록 교육 패널을 열어둔다
      })
      .finally(() => setLoadingProgram(false));
  // stelReady가 true로 바뀔 때 한 번만 실행
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stelReady]);

  // 스텝 실행
  useEffect(() => {
    if (!activeProgram || !controlRef.current) return;
    const step = activeProgram.steps[stepIndex];
    if (!step) return;

    // 스텝이 바뀌면 이전 스텝의 잔재(자막 숨김 타이머·재생 중 나레이션)를 반드시 걷어낸다.
    // 없으면 이전 타이머가 새 스텝의 자막을 지우고, 화면을 떠나도 TTS가 계속 재생된다.
    let cancelled = false;
    const timers: ReturnType<typeof setTimeout>[] = [];

    executeStep(step, controlRef.current, {
      onText: (text, motion, duration) => {
        if (cancelled) return;
        setCharText(text);
        speak(text); // 자막 + 음성 나레이션(ko-KR)
        if (motion) characterManager.playMotion(motion);
        if (duration && duration > 0) {
          timers.push(
            setTimeout(() => {
              if (!cancelled) setCharText(null);
            }, duration),
          );
        }
      },
      onImage: (url, position, width, duration) => {
        if (cancelled) return;
        setImageOverlay({ url, position: position ?? "top-right", width: width ?? "200px" });
        if (duration && duration > 0) {
          timers.push(
            setTimeout(() => {
              if (!cancelled) setImageOverlay(null);
            }, duration),
          );
        }
      },
      onClearOverlays: () => {
        if (cancelled) return;
        controlRef.current?.clearOverlays();
        setImageOverlay(null);
      },
      onDrawLine: (from, to, color) => {
        if (cancelled) return false;
        return controlRef.current?.drawLine(from, to, color) ?? false;
      },
      onCharacterPosition: (pos) => {
        if (!cancelled) setCharacterPosition(pos);
      },
      // 문제 카드는 현재 스텝이 quiz 인지로 렌더한다. 여기서는 문제를 읽어주기만 한다.
      onQuiz: (quiz) => {
        if (!cancelled && quiz.question) speak(quiz.question);
      },
      // 재생 화면에서는 경고를 콘솔에만 남긴다(관람자에게 저작 오류를 노출하지 않는다)
      onStepWarning: (message) => console.warn("[StarMap]", message),
    }).catch((e) => console.error("[StarMap] 스텝 실행 실패:", e));

    return () => {
      cancelled = true;
      timers.forEach(clearTimeout);
      cancelNarration();
    };
  }, [activeProgram, stepIndex]);

  // 페이지를 떠날 때 나레이션이 남아 다른 화면에서 계속 말하는 것을 막는다
  useEffect(
    () => () => {
      if (closingTimerRef.current) clearTimeout(closingTimerRef.current);
      cancelNarration();
    },
    [],
  );

  // 마지막 스텝을 넘기면 퀴즈 응답을 제출한다. 채점은 서버가 저장된 정답으로 다시 한다.
  const finishQuiz = useCallback(
    (program: EducationProgram, answers: Record<string, number>) => {
      const quizzes = quizStepsOf(program);
      if (quizzes.length === 0) return;
      const localScore = quizzes.filter(
        (q) => answers[q.id!] !== undefined && answers[q.id!] === q.answerIndex,
      ).length;
      const base = { title: program.title, score: localScore, total: quizzes.length };
      if (!getAccessToken()) {
        setQuizSummary({ ...base, recorded: null });
        return;
      }
      setQuizSummary({ ...base, recorded: null, failed: false });
      submitQuizAttempt(
        program.id,
        quizzes.map((q) => ({ quizId: q.id!, choice: answers[q.id!] ?? null })),
      )
        .then((res) =>
          setQuizSummary({ ...base, score: res.score, total: res.total, recorded: res.recorded }),
        )
        .catch((e) => {
          // 세션이 끝나 로그아웃된 경우는 실패가 아니라 '로그인하면 저장돼요' 안내를 보여준다.
          if (e instanceof ApiError && e.status === 401) {
            setQuizSummary({ ...base, recorded: null });
            return;
          }
          console.error("[StarMap] 퀴즈 제출 실패:", e);
          setQuizSummary({ ...base, recorded: false, failed: true });
        });
    },
    [],
  );

  const nextStep = useCallback(() => {
    if (!activeProgram) return;
    if (stepIndex < activeProgram.steps.length - 1) {
      setStepIndex((i) => i + 1);
    } else {
      finishQuiz(activeProgram, quizAnswers);
      setActiveProgram(null);
      setStepIndex(0);
      clearAllOverlays();
      // 마지막 스텝이 캐릭터를 숨겼을 수 있으므로 마무리 인사 전에 되돌린다
      setCharacterPosition("bottom-right");
      const closing = "수업이 끝났어! 정말 잘했어! 🌟";
      setCharText(closing);
      // activeProgram이 null이 되면서 스텝 effect의 cleanup(cancelNarration)이 곧 실행된다.
      // 마무리 인사가 그 취소에 휩쓸리지 않도록 다음 틱으로 미룬다.
      closingTimerRef.current = setTimeout(() => speak(closing), 0);
      characterManager.playMotion("happy");
      // programId 쿼리 파라미터 제거 — 네이티브 replaceState 는 Next 라우터와 동기화되면서
      // 서버 요청·리렌더 없이 URL 만 바꾼다(퀴즈 결과 요약 상태가 유지돼야 한다).
      window.history.replaceState(null, "", "/starmap");
    }
  }, [activeProgram, stepIndex, clearAllOverlays, finishQuiz, quizAnswers]);

  const prevStep = useCallback(() => {
    if (stepIndex > 0) {
      clearAllOverlays();
      setStepIndex((i) => i - 1);
    }
  }, [stepIndex, clearAllOverlays]);

  const exitProgram = useCallback(() => {
    cancelNarration();
    setActiveProgram(null);
    setStepIndex(0);
    setCharText(null);
    setCharacterPosition("bottom-right");
    clearAllOverlays();
    window.history.replaceState(null, "", "/starmap");
  }, [clearAllOverlays]);

  const jumpToStep = useCallback(
    (idx: number) => {
      // 같은 스텝을 다시 누르면 오버레이만 지워지고 재실행은 일어나지 않는다
      // (effect 의존성이 그대로라서). 그러면 화면이 영구히 빈 채로 남는다.
      if (idx === stepIndex) return;
      clearAllOverlays();
      setStepIndex(idx);
    },
    [stepIndex, clearAllOverlays],
  );

  const handleProgramSelect = useCallback(
    async (summary: ProgramSummary) => {
      if (!stelReady) return;
      setLoadingProgram(true);
      setProgramError(null);
      try {
        const program = await loadProgramById(summary.id);
        await startProgram(program);
        incrementProgramView(summary.id).catch(() => {});
      } catch (e) {
        console.error("[StarMap] 프로그램 로드 실패:", e);
        const msg = programErrorMessage(e);
        setProgramError(msg);
        toast.error(msg);
      } finally {
        setLoadingProgram(false);
      }
    },
    [stelReady, startProgram],
  );

  // 모바일 하단은 NavBar(약 4.25rem, fixed z-50) 위에 별지도 하단 툴바(3rem)가 오도록 iframe 높이를 줄인다.
  // 캐릭터는 탐색 중엔 툴바 위, 교육 패널(하단 시트 50vh)이 열리면 시트 위에서 작게(전신 유지) 보이고,
  // 말풍선은 캐릭터 머리 위에 둔다. 데스크톱(md+)은 기존 그대로.
  const bubbleMobileBottom = sheetOpen
    ? characterPosition === "hidden"
      ? "bottom-[calc(50vh+4.75rem)]"
      : "bottom-[calc(50vh+12.5rem)]"
    : characterPosition === "hidden"
      ? "bottom-[7.75rem]"
      : "bottom-[17.5rem]";
  const currentStep = activeProgram?.steps[stepIndex];
  const quizStep = currentStep?.type === "quiz" && currentStep.id ? currentStep : null;
  const chooseQuiz = useCallback((quizId: string, choice: number) => {
    // 첫 응답만 인정한다
    setQuizAnswers((prev) => (quizId in prev ? prev : { ...prev, [quizId]: choice }));
  }, []);

  const charVertical = sheetOpen
    ?"bottom-[calc(50vh+4.25rem)] scale-[0.73] md:bottom-0 md:scale-100" // 시트 위에서 작게, 데스크톱은 유지
    : "bottom-[7.5rem] md:bottom-0";

  return (
    <div className="relative h-screen w-full overflow-hidden bg-black">
      {/* Stellarium iframe */}
      <iframe
        key={stelAttempt}
        ref={iframeRef}
        src="/stellarium/index.html"
        className={`absolute left-0 top-0 h-[calc(100%-4.25rem)] border-0 transition-[width] duration-300 md:h-full ${
          sheetOpen ? "w-full md:w-[calc(100%-320px)]" : "w-full"
        }`}
        allow="gyroscope; accelerometer"
        title="Stellarium 별지도"
      />

      {/* 이미지 오버레이 */}
      {imageOverlay && (
        <div
          className={`absolute z-30 ${IMAGE_POS[imageOverlay.position]}`}
          style={{ width: imageOverlay.width }}
        >
          <img
            src={imageOverlay.url}
            alt="교육 이미지"
            className="rounded-xl shadow-2xl border border-white/20"
          />
        </div>
      )}

      {/* 퀴즈 카드 — 별지도 상단 중앙(교육 패널 폭을 뺀 영역) */}
      {quizStep && (
        <div
          className={`fixed top-16 z-50 flex justify-center ${
            sheetOpen ? "inset-x-0 md:right-80" : "inset-x-0"
          }`}
        >
          <QuizCard
            step={quizStep}
            chosen={quizAnswers[quizStep.id!]}
            onChoose={(c) => chooseQuiz(quizStep.id!, c)}
          />
        </div>
      )}

      {/* 캐릭터 말풍선 — 별도리 대사가 스크린리더로 읽히도록 status 라이브 영역 */}
      {charText && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed z-50 w-[220px] rounded-2xl border border-white/20 bg-black/85 p-3 shadow-2xl backdrop-blur-sm ${bubbleMobileBottom} ${BUBBLE_Y_DESKTOP[characterPosition]} ${BUBBLE_X[characterPosition]}`}
        >
          <p className="text-sm leading-relaxed text-white">{charText}</p>
          <button
            className="mt-2 text-[11px] text-white/40 hover:text-white/80 transition-colors"
            onClick={() => setCharText(null)}
          >
            닫기
          </button>
        </div>
      )}

      {/* Live2D 캐릭터 — 스텝이 지정한 위치로 이동, "hidden"이면 렌더 생략. 엔진 준비(또는 실패) 뒤에 띄운다 */}
      {mascotReady && characterPosition !== "hidden" && (
        <Live2DCharacter
          className={`${CHARACTER_BASE} ${CHARACTER_X[characterPosition]} ${charVertical}`}
        />
      )}

      {/* 교육 모드·AI 도우미 토글 — 모바일에서는 별지도 하단 툴바 위, 하단 시트가 열리면 시트 위로 올린다 */}
      <div
        className={`fixed left-4 z-50 flex gap-2 ${
          sheetOpen ? "bottom-[calc(50vh+5rem)] md:bottom-4" : "bottom-[7.75rem] md:bottom-4"
        }`}
      >
        <button
          className="rounded-full bg-indigo-600/90 px-4 py-2 text-sm text-white shadow-lg backdrop-blur-sm transition-colors hover:bg-indigo-500"
          onClick={() => {
            setEduMode((v) => !v);
            setAiOpen(false);
          }}
        >
          {eduMode ? "✕ 교육 모드 닫기" : "★ 교육 모드"}
        </button>
        {aiVisible && (
          <button
            ref={aiTriggerRef}
            aria-expanded={aiPanelOpen}
            className="rounded-full border border-white/20 bg-black/70 px-4 py-2 text-sm text-white shadow-lg backdrop-blur-sm transition-colors hover:bg-white/15"
            onClick={() => {
              setAiOpen(!aiPanelOpen);
              setEduMode(false);
            }}
          >
            {aiPanelOpen ? "✕ AI 닫기" : "✦ AI 질문"}
          </button>
        )}
      </div>

      {/* 선택된 별 배지 */}
      {selectedStar && (
        <div className="fixed top-4 left-1/2 z-40 -translate-x-1/2 rounded-full border border-white/20 bg-black/70 px-4 py-1.5 text-sm text-white backdrop-blur-sm">
          ✦ {selectedStar}
        </div>
      )}

      {/* 엔진 초기화 실패 안내 */}
      {stelFailed && !stelReady && (
        <div className="pointer-events-none fixed inset-0 z-20 flex items-center justify-center p-4">
          <div role="alert" className="pointer-events-auto rounded-xl border border-white/15 bg-black/80 px-5 py-4 text-center backdrop-blur-sm">
            <p className="text-sm text-white/80">별지도를 불러오지 못했습니다.</p>
            <p className="mt-1 text-xs text-white/40">
              네트워크 상태를 확인하거나, WebGL을 지원하는 브라우저에서 다시 시도해 주세요.
            </p>
            <button
              onClick={retryStellarium}
              className="mt-3 rounded-lg border border-white/20 px-3 py-1.5 text-xs text-white/80 transition-colors hover:bg-white/10"
            >
              다시 시도
            </button>
          </div>
        </div>
      )}

      {/* 로딩 표시 */}
      {((!stelReady && !stelFailed) || loadingProgram) && (
        <div className="pointer-events-none fixed inset-0 z-20 flex items-center justify-center">
          <span className="text-sm text-white/40">
            {loadingProgram ? "교육 프로그램 로딩 중..." : "별지도 초기화 중..."}
          </span>
        </div>
      )}

      {/* AI 도우미 패널 — 닫아도 대화가 남도록 마운트한 채 숨긴다. 실패해도 별지도는 그대로 동작한다 */}
      {aiVisible && (
        <StarmapAiChatPanel
          open={aiPanelOpen}
          onClose={closeAi}
          availability={ai.availability}
          remainingToday={ai.remainingToday}
          onRemainingChange={ai.setRemainingToday}
          onRetryStatus={ai.retry}
          checkingStatus={ai.checking}
          stelReady={stelReady}
          isEducationActive={isEducationActive}
          registerCancel={registerAiCancel}
          getControl={getControl}
          onClearOverlays={clearAllOverlays}
        />
      )}

      {/* 교육 패널 */}
      {eduMode && (
        <div className="fixed z-40 flex flex-col overflow-hidden bg-gray-950/95 backdrop-blur-sm inset-x-0 bottom-16 h-[50vh] border-t border-white/10 md:inset-x-auto md:right-0 md:top-0 md:bottom-0 md:h-full md:w-80 md:border-l md:border-t-0">
          {!activeProgram ? (
            /* 프로그램 선택 */
            <>
              <div className="border-b border-white/10 p-4">
                <h2 className="text-base font-semibold text-white">교육 프로그램</h2>
                <p className="mt-0.5 text-xs text-white/40">
                  {stelReady
                    ? "프로그램을 선택하세요"
                    : stelFailed
                      ? "별지도를 불러오지 못했습니다"
                      : "별지도 로딩 중..."}
                </p>
              </div>
              <div className="flex-1 space-y-2 overflow-y-auto p-3">
                {programError && (
                  <div className="rounded-xl border border-red-400/40 bg-red-500/10 p-3">
                    <p className="text-xs leading-relaxed text-red-300">
                      {programError}
                    </p>
                    <button
                      onClick={() => setProgramError(null)}
                      className="mt-2 text-[11px] text-white/40 transition-colors hover:text-white/80"
                    >
                      닫기
                    </button>
                  </div>
                )}
                {quizSummary && (
                  <div
                    role="status"
                    className="rounded-xl border border-indigo-400/40 bg-indigo-500/10 p-3"
                  >
                    <p className="text-xs text-white/50">{quizSummary.title} · 퀴즈 결과</p>
                    <p className="mt-1 text-lg font-semibold text-white">
                      {quizSummary.score} / {quizSummary.total}
                      <span className="ml-1 text-xs font-normal text-white/50">문제 정답</span>
                    </p>
                    <p className="mt-1 text-[11px] leading-relaxed text-white/50">
                      {quizSummary.failed
                        ? "기록 저장에 실패했어요. 결과는 이 화면에서만 볼 수 있어요."
                        : quizSummary.recorded === true
                          ? "학습 기록에 저장했어요. 마이페이지에서 볼 수 있어요."
                          : quizSummary.recorded === false
                            ? "발행 전 미리보기라 기록하지 않았어요."
                            : getAccessToken()
                              ? "기록을 저장하는 중..."
                              : "로그인하면 학습 기록이 저장돼요."}
                    </p>
                    <button
                      onClick={() => setQuizSummary(null)}
                      className="mt-2 text-[11px] text-white/40 transition-colors hover:text-white/80"
                    >
                      닫기
                    </button>
                  </div>
                )}
                {programsFailedPage !== null ? (
                  <div role="alert" className="pt-8 text-center">
                    <p className="text-xs text-white/50">교육 프로그램 목록을 불러오지 못했습니다.</p>
                    <button
                      onClick={() => loadProgramPage(programsFailedPage)}
                      disabled={loadingMorePrograms}
                      className="mt-2 rounded-lg border border-white/20 px-3 py-1.5 text-xs text-white/70 transition-colors hover:bg-white/10 disabled:opacity-40"
                    >
                      다시 시도
                    </button>
                  </div>
                ) : programPage === null ? (
                  <p className="pt-8 text-center text-xs text-white/30">불러오는 중...</p>
                ) : (
                  programs.length === 0 && (
                    <p className="text-center text-xs text-white/30 pt-8">등록된 교육 프로그램이 없습니다.</p>
                  )
                )}
                {programs.map((prog) => (
                  <button
                    key={prog.id}
                    onClick={() => handleProgramSelect(prog)}
                    disabled={!stelReady || loadingProgram}
                    className="w-full rounded-xl border border-white/10 bg-white/5 p-3 text-left transition-colors hover:bg-white/10 disabled:opacity-40"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-sm font-medium text-white">{prog.title}</span>
                      {prog.difficulty && (
                        <span className={`shrink-0 text-xs ${DIFF_COLOR[prog.difficulty]}`}>
                          {DIFF_LABEL[prog.difficulty]}
                        </span>
                      )}
                    </div>
                    <p className="mt-1 text-xs text-white/40">
                      {prog.authorName ?? "별도리"} · 조회 {prog.viewCount}
                    </p>
                  </button>
                ))}
                {programsFailedPage === null && programPage && programPage.page + 1 < programPage.totalPages && (
                  <button
                    onClick={() => loadProgramPage(programPage.page + 1)}
                    disabled={loadingMorePrograms}
                    className="w-full rounded-xl border border-white/10 py-2 text-xs text-white/60 transition-colors hover:bg-white/10 disabled:opacity-40"
                  >
                    {loadingMorePrograms ? "불러오는 중..." : "더 보기"}
                  </button>
                )}
              </div>
            </>
          ) : (
            /* 진행 중 프로그램 패널 */
            <>
              <div className="border-b border-white/10 p-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-white">
                    {activeProgram.title}
                  </h2>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      onClick={toggleMute}
                      aria-pressed={narrationMuted}
                      aria-label={
                        narrationMuted ? "나레이션 음소거 해제" : "나레이션 음소거"
                      }
                      title={
                        narrationMuted ? "나레이션 음소거 해제" : "나레이션 음소거"
                      }
                      className="flex h-8 w-8 items-center justify-center rounded-full text-base text-white/70 transition-colors hover:bg-white/10 hover:text-white"
                    >
                      {narrationMuted ? "🔇" : "🔊"}
                    </button>
                    <button
                      onClick={exitProgram}
                      className="text-xs text-white/40 transition-colors hover:text-white"
                    >
                      닫기
                    </button>
                  </div>
                </div>
                <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/10">
                  <div
                    className="h-full rounded-full bg-indigo-400 transition-all duration-300"
                    style={{
                      width: `${((stepIndex + 1) / activeProgram.steps.length) * 100}%`,
                    }}
                  />
                </div>
                <p
                  role="status"
                  aria-live="polite"
                  className="mt-1 text-xs text-white/40"
                >
                  {stepIndex + 1} / {activeProgram.steps.length}
                </p>
              </div>

              {/* 스텝 목록 */}
              <div className="flex-1 space-y-0.5 overflow-y-auto p-2">
                {activeProgram.steps.map((step, idx) => (
                  <button
                    key={idx}
                    onClick={() => jumpToStep(idx)}
                    className={`w-full rounded-lg px-3 py-2 text-left text-xs transition-colors ${
                      idx === stepIndex
                        ? "border border-indigo-400/40 bg-indigo-600/50 text-white"
                        : idx < stepIndex
                        ? "text-white/30 hover:bg-white/5"
                        : "text-white/60 hover:bg-white/5"
                    }`}
                  >
                    <span className="mr-1.5 opacity-50">{idx + 1}.</span>
                    {viewerStepLabel(step)}
                  </button>
                ))}
              </div>

              {/* 이전/다음 버튼 */}
              <div className="flex gap-2 border-t border-white/10 p-3">
                <button
                  onClick={prevStep}
                  disabled={stepIndex === 0}
                  className="flex-1 rounded-lg bg-white/10 py-2 text-sm text-white transition-colors hover:bg-white/20 disabled:opacity-30"
                >
                  ← 이전
                </button>
                <button
                  onClick={nextStep}
                  className="flex-1 rounded-lg bg-indigo-600 py-2 text-sm text-white transition-colors hover:bg-indigo-500"
                >
                  {stepIndex === activeProgram.steps.length - 1 ? "완료 ✓" : "다음 →"}
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
