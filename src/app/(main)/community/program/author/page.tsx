"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { StellariumControl } from "@/lib/stellarium-control";
import { executeStep } from "@/lib/education-engine";
import { Live2DCharacter } from "@/components/live2d-character";
import { characterManager } from "@/lib/character-manager";
import { speak, cancelNarration, warmupVoices } from "@/lib/narration";
import {
  getProgram,
  createProgram,
  updateProgram,
  submitProgram,
  publishProgram,
  getProgramModeration,
  type ProgramDifficulty,
  type ProgramStatus,
} from "@/lib/api/education-program";
import { ApiError } from "@/lib/api/client";
import { clientErrorMessage } from "@/lib/api/error-message";
import { goBack } from "@/lib/navigation/in-app-history";
import { useAuthStore } from "@/stores/auth-store";
import {
  authoringDraftKey,
  migrateLegacyAuthoringDraft,
  nextAuthoringOwner,
  type AuthoringOwner,
} from "@/lib/authoring-draft";
import {
  authorStage,
  reviewWithdrawnBySave,
} from "@/lib/education-program-status";
import { buildProgramSavePayload } from "@/lib/education-program-payload";
import {
  isInAppLeaveClick,
  UNSAVED_LEAVE_MESSAGE,
} from "@/lib/navigation/leave-guard";
import {
  SkyImageEditor,
  QuizEditor,
  quizProblem,
} from "@/components/education/step-editors";
import type {
  CharacterMotion,
  CharacterPosition,
  EduStep,
} from "@/types/education";
import { toast } from "sonner";
import {
  ArrowLeft,
  ArrowUp,
  ArrowDown,
  ChevronDown,
  ChevronUp,
  Plus,
  Trash2,
  Play,
  Square,
} from "lucide-react";

const MOTIONS: CharacterMotion[] = [
  "Idle",
  "Happy",
  "Angry",
  "Crying",
  "Her",
  "Appearance",
  "Exit",
];

// 스텝 편집기의 "별도리 위치" 4지선다 + 미지정(직전 위치 유지)
const CHAR_POS_LABEL: Record<CharacterPosition, string> = {
  "bottom-left": "왼쪽",
  "bottom-center": "가운데",
  "bottom-right": "오른쪽",
  hidden: "숨김",
};

const CHAR_POS_OPTIONS: { value: CharacterPosition | ""; label: string }[] = [
  { value: "", label: "유지" },
  { value: "bottom-left", label: "왼쪽" },
  { value: "bottom-center", label: "가운데" },
  { value: "bottom-right", label: "오른쪽" },
  { value: "hidden", label: "숨김" },
];

// 저작 화면의 캐릭터는 우측 패널을 침범하면 안 되므로 좌측 별지도 영역 안에 absolute로 둔다
const AUTHOR_CHAR_BASE =
  "pointer-events-none absolute bottom-0 z-30 h-44 w-32 md:h-64 md:w-48";
const AUTHOR_CHAR_POS: Record<Exclude<CharacterPosition, "hidden">, string> = {
  "bottom-right": "right-0",
  "bottom-left": "left-0",
  "bottom-center": "left-1/2 -translate-x-1/2",
};

// starmap의 stepLabel과 동일한 규칙 + 저작 전용 타입(look-at/set-time/toggle-constellation) 추가
function stepLabel(step: EduStep): string {
  switch (step.type) {
    case "camera-move":
      return `📷 ${step.target ?? "이동"}`;
    case "look-at":
      return `📷 시점 (az ${step.az ?? 0}° / alt ${step.alt ?? 0}° / fov ${step.fov ?? "-"}°)`;
    case "highlight-stars":
      return `✦ 별 강조 (${step.stars?.length ?? 0}개)`;
    case "draw-line":
      return `— ${step.from ?? "?"} → ${step.to ?? "?"}`;
    case "show-text":
      return `💬 ${step.text ? step.text.slice(0, 22) + "…" : "텍스트"}`;
    case "show-image":
      return `🖼 이미지`;
    case "set-time":
      return `🕐 ${step.time ? new Date(step.time).toLocaleString("ko-KR") : "시간"}`;
    case "toggle-constellation":
      return `✨ 별자리 토글`;
    case "clear-overlays":
      return `○ 오버레이 초기화`;
    case "wait":
      return `⏸ 대기 ${step.waitMs ?? 0}ms`;
    case "composite":
      return `◈ 복합 (${step.steps?.length ?? 0}개)`;
    case "sky-image":
      return `🌌 하늘 이미지${step.imageUrl ? "" : " (이미지 없음)"}`;
    case "quiz":
      return `❓ ${step.question ? step.question.slice(0, 20) + "…" : "퀴즈"}`;
    default:
      return step.type;
  }
}

// ISO 문자열 ↔ <input type="datetime-local"> 값 변환 (로컬 시간대 기준)
function isoToLocalInput(iso?: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000)
    .toISOString()
    .slice(0, 16);
}

function localInputToIso(value: string): string | undefined {
  if (!value) return undefined;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? undefined : d.toISOString();
}

// 체크박스 3상태(미설정/켜기/끄기)를 select 값으로 표현
function triValue(v: boolean | undefined): string {
  return v === undefined ? "" : v ? "on" : "off";
}
function triParse(v: string): boolean | undefined {
  return v === "" ? undefined : v === "on";
}

// 서버가 준 실패 사유(4xx)를 보여준다. 401은 로그인 안내로 치환하고,
// 5xx·네트워크 오류·HTML 본문(nginx 502 등)은 기본 문구로 대신한다.
function apiMessage(e: unknown, fallback: string): string {
  if (e instanceof ApiError && e.status === 401) {
    return "로그인이 필요합니다. 로그인 상태를 확인해주세요.";
  }
  return clientErrorMessage(e, fallback);
}

const INPUT_CLS =
  "border-border-default bg-surface-1 text-text-primary placeholder:text-text-tertiary";
const SELECT_CLS =
  "w-full rounded-md border border-border-default bg-surface-1 px-3 py-2 text-sm text-text-primary";

// 저작 중 작업 유실 방지용 로컬 스냅샷(서버에 아직 저장 안 된 새 초안만 보호).
// 키는 계정별(authoringDraftKey)이고, 로그아웃하면 지운다(auth-store).

type DraftSnapshot = {
  title: string;
  subtitle: string;
  difficulty: ProgramDifficulty;
  steps: EduStep[];
  savedAt: number;
};

// 스텝에 부여하는 안정적 id — 순서 이동·삭제·편집 시 편집 대상이 인덱스로 어긋나지 않게 한다.
function makeStepId(): string {
  return `st_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

// 로드/복원한 스텝에 id를 채운다(composite 내부까지 재귀).
function withIds(steps: EduStep[]): EduStep[] {
  return steps.map((s) => ({
    ...s,
    id: s.id ?? makeStepId(),
    steps: s.type === "composite" && s.steps ? withIds(s.steps) : s.steps,
  }));
}

// dirty 판정·스냅샷 기준값. 저장 시점과 현재 상태를 같은 형식으로 직렬화해 비교한다.
function serializeContent(
  title: string,
  subtitle: string,
  difficulty: ProgramDifficulty,
  steps: EduStep[],
): string {
  return JSON.stringify({ title, subtitle, difficulty, steps });
}

// ownerId: 이 편집 화면이 묶인 계정(처음 확인된 계정). 다른 계정으로 바뀌면 부모가 화면을 새로 띄운다.
function ProgramAuthorInner({ ownerId }: { ownerId: number | null }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const isAdmin = useAuthStore((s) => !!s.user?.roles?.includes("ADMIN"));
  // 로컬 초안은 계정별 키에 둔다. 사용자 정보를 불러오기 전이나, 지금 로그인한 계정이 이 화면의 계정과
  // 다르면(다른 탭에서 계정 전환 중) 읽지도 쓰지도 않는다 — 앞 계정의 내용이 뒤 계정 초안을 덮지 않게.
  const liveUserId = useAuthStore((s) => s.user?.id ?? null);
  const draftKey =
    ownerId != null && liveUserId === ownerId ? authoringDraftKey(ownerId) : null;
  // 서버 저장·검수 요청·발행 직전에 계정이 바뀌었는지 확인한다(바뀌었으면 막는다).
  const accountChanged = useCallback(() => {
    if ((useAuthStore.getState().user?.id ?? null) === ownerId) return false;
    toast.error("로그인한 계정이 바뀌어 저장하지 않았습니다.");
    return true;
  }, [ownerId]);
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const controlRef = useRef<StellariumControl | null>(null);
  // 재생 세션 토큰 — 정지/재시작 시 이전 루프를 무효화한다
  const playTokenRef = useRef(0);
  // 미리보기 중 예약한 자막 숨김 타이머 — 정지·재시작·언마운트 시 모두 걷어낸다
  const playTimersRef = useRef<ReturnType<typeof setTimeout>[]>([]);

  const [stelReady, setStelReady] = useState(false);
  // 엔진이 제한 시간 안에 준비되지 않음(WebGL 미지원·로드 실패 등). 다시 시도하면 iframe을 새로 띄운다.
  const [stelFailed, setStelFailed] = useState(false);
  const [stelAttempt, setStelAttempt] = useState(0);
  const [selectedStar, setSelectedStar] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [subtitle, setSubtitle] = useState("");
  const [difficulty, setDifficulty] = useState<ProgramDifficulty>("BEGINNER");
  const [steps, setSteps] = useState<EduStep[]>([]);
  const [editIndex, setEditIndex] = useState<number | null>(null);

  const [programId, setProgramId] = useState<string | null>(null);
  const [status, setStatus] = useState<ProgramStatus | null>(null);
  // 관리자가 반려하며 남긴 사유 — DRAFT 로 돌아온 프로그램에 배너로 보여준다
  const [rejectReason, setRejectReason] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // 검수 설정(서버 moderation.required). 조회 전·실패 시에는 켜진 것으로 본다(서버 기본값).
  const [moderationRequired, setModerationRequired] = useState(true);

  const [playing, setPlaying] = useState(false);
  const [playIndex, setPlayIndex] = useState<number | null>(null);
  const [charText, setCharText] = useState<string | null>(null);
  // 미리보기 중 별도리가 어디에 서 있는지 — 스텝의 characterPosition을 그대로 반영한다
  const [charPos, setCharPos] = useState<CharacterPosition>("bottom-right");

  // 상단 메타(제목/부제/난이도) 접기 — 스텝 작업 중 세로 공간 확보용
  const [metaOpen, setMetaOpen] = useState(true);
  // 하단 "+ 스텝 추가" 팝오버
  const [addMenuOpen, setAddMenuOpen] = useState(false);

  // 마지막 저장(또는 로드) 시점의 직렬화 스냅샷 — dirty 판정 기준.
  const savedSnapshotRef = useRef<string>(
    serializeContent("", "", "BEGINNER", []),
  );
  // 새 스텝 추가 후 목록을 그 위치로 스크롤하기 위한 대상 id
  const pendingScrollRef = useRef<string | null>(null);
  // ?id 로드/스냅샷 복원을 한 번만 수행
  const initedRef = useRef(false);
  // 로컬 초안 복원 제안을 확인한 계정 키(계정마다 한 번만 확인)
  const restoreCheckedKeyRef = useRef<string | null>(null);
  // ?id 없이 진입했을 때 발견한 이전 작성 초안(복원 배너)
  const [restorable, setRestorable] = useState<DraftSnapshot | null>(null);

  // 저장 이후 변경이 있는지(dirty) — beforeunload/자동저장 판단에 쓴다.
  const serialized = serializeContent(title, subtitle, difficulty, steps);
  const dirty = serialized !== savedSnapshotRef.current;
  const dirtyRef = useRef(dirty);
  dirtyRef.current = dirty;

  // Stellarium 컨트롤 초기화 (starmap과 동일 패턴) — stelAttempt가 바뀌면(다시 시도) 새 iframe에 다시 붙는다.
  useEffect(() => {
    if (!iframeRef.current) return;
    const ctrl = new StellariumControl(iframeRef.current);
    controlRef.current = ctrl;
    let cancelled = false;

    ctrl.waitForReady(60000).then((ready) => {
      if (cancelled) return;
      if (!ready) {
        console.warn("[Author] Stellarium 준비 타임아웃");
        setStelFailed(true);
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
    setStelAttempt((n) => n + 1);
  }, []);

  // 검수가 꺼져 있으면 작성자도 PREVIEW 프로그램을 바로 발행할 수 있다
  useEffect(() => {
    let cancelled = false;
    getProgramModeration()
      .then((res) => {
        if (!cancelled) setModerationRequired(res?.required !== false);
      })
      .catch(() => {
        // 엔드포인트가 없거나 실패하면 검수가 켜진 것으로 둔다
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // iframe→parent postMessage 리스너 (별 선택)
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

  // 진입 초기화(1회): ?id=면 기존 프로그램 재편집, 아니면 로컬 스냅샷 복원 배너.
  useEffect(() => {
    if (initedRef.current) return;
    initedRef.current = true;
    const id = searchParams.get("id");
    if (id) {
      (async () => {
        try {
          const detail = await getProgram(id);
          const loadedSteps = withIds(detail.steps ?? []);
          const diff = detail.difficulty ?? "BEGINNER";
          setTitle(detail.title ?? "");
          setSubtitle(detail.subtitle ?? "");
          setDifficulty(diff);
          setSteps(loadedSteps);
          setProgramId(detail.id);
          setStatus(detail.status);
          setRejectReason(detail.rejectReason ?? null);
          savedSnapshotRef.current = serializeContent(
            detail.title ?? "",
            detail.subtitle ?? "",
            diff,
            loadedSteps,
          );
        } catch (e) {
          toast.error(apiMessage(e, "프로그램을 불러오지 못했습니다."));
        }
      })();
      return;
    }
  }, [searchParams]);

  // ?id 없음 → 이 계정이 이전에 작성 중이던 로컬 초안이 있으면 복원 제안(계정 정보를 불러온 뒤, 계정마다 1회).
  useEffect(() => {
    if (!draftKey || restoreCheckedKeyRef.current === draftKey) return;
    if (searchParams.get("id")) return;
    restoreCheckedKeyRef.current = draftKey;
    try {
      // 계정별 키 도입 전 공용 키에 남은 초안은 지금 계정으로 한 번 옮긴다.
      if (ownerId != null) migrateLegacyAuthoringDraft(localStorage, ownerId);
      const raw = localStorage.getItem(draftKey);
      if (raw) {
        const snap = JSON.parse(raw) as DraftSnapshot;
        if (snap && (snap.title?.trim() || snap.steps?.length)) {
          setRestorable(snap);
        }
      }
    } catch {
      // 손상된 스냅샷은 무시
    }
  }, [draftKey, ownerId, searchParams]);

  // 자동저장: 서버에 아직 저장 안 된 새 초안만 로컬 스냅샷으로 보호(디바운스 1.5s).
  useEffect(() => {
    if (!draftKey) return; // 계정을 알기 전에는 저장하지 않는다(계정별 키)
    if (programId) return; // 저장된 프로그램은 서버가 보관 + URL에 ?id 존재
    if (!title.trim() && !subtitle.trim() && steps.length === 0) return;
    const t = setTimeout(() => {
      try {
        localStorage.setItem(
          draftKey,
          JSON.stringify({
            title,
            subtitle,
            difficulty,
            steps,
            savedAt: Date.now(),
          } satisfies DraftSnapshot),
        );
      } catch {
        // 용량 초과 등은 조용히 무시
      }
    }, 1500);
    return () => clearTimeout(t);
  }, [title, subtitle, difficulty, steps, programId, draftKey]);

  // 저장되지 않은 변경이 있을 때만 이탈 경고
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (!dirtyRef.current) return;
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", handler);
    return () => window.removeEventListener("beforeunload", handler);
  }, []);

  // 앱 안 링크(NavBar 등) 이동은 beforeunload가 울리지 않으므로 클릭을 먼저(capture) 가로채 확인한다.
  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (!dirtyRef.current) return;
      const anchor =
        e.target instanceof Element
          ? e.target.closest<HTMLAnchorElement>("a[href]")
          : null;
      if (!isInAppLeaveClick(e, anchor, window.location)) return;
      if (window.confirm(UNSAVED_LEAVE_MESSAGE)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    document.addEventListener("click", handler, true);
    return () => document.removeEventListener("click", handler, true);
  }, []);

  // 새로 추가/삽입한 스텝을 목록에서 화면 안으로 스크롤
  useEffect(() => {
    const id = pendingScrollRef.current;
    if (!id) return;
    pendingScrollRef.current = null;
    requestAnimationFrame(() => {
      document
        .getElementById(`author-step-${id}`)
        ?.scrollIntoView({ block: "nearest" });
    });
  }, [steps]);

  const addStep = useCallback(
    (step: EduStep) => {
      const withId: EduStep = { ...step, id: step.id ?? makeStepId() };
      // 현재 편집 중인 스텝 바로 다음에 삽입(없으면 끝에 추가)
      const insertAt = editIndex !== null ? editIndex + 1 : steps.length;
      setSteps((prev) => {
        const copy = [...prev];
        copy.splice(Math.min(insertAt, copy.length), 0, withId);
        return copy;
      });
      setEditIndex(insertAt);
      pendingScrollRef.current = withId.id ?? null;
      setAddMenuOpen(false);
    },
    [editIndex, steps.length],
  );

  const updateStep = useCallback((idx: number, patch: Partial<EduStep>) => {
    setSteps((prev) =>
      prev.map((s, i) => (i === idx ? { ...s, ...patch } : s)),
    );
  }, []);

  const removeStep = useCallback(
    (idx: number) => {
      const removed = steps[idx];
      setSteps((prev) => prev.filter((_, i) => i !== idx));
      setEditIndex((cur) =>
        cur === idx ? null : cur !== null && cur > idx ? cur - 1 : cur,
      );
      if (!removed) return;
      // 실수 삭제 복구 — 삭제한 스텝과 위치를 잠시 보관했다가 실행취소로 복원
      toast("스텝을 삭제했어요.", {
        action: {
          label: "실행취소",
          onClick: () => {
            setSteps((prev) => {
              const copy = [...prev];
              copy.splice(Math.min(idx, copy.length), 0, removed);
              return copy;
            });
            setEditIndex((cur) =>
              cur !== null && cur >= idx ? cur + 1 : cur,
            );
          },
        },
      });
    },
    [steps],
  );

  const moveStep = useCallback(
    (idx: number, dir: -1 | 1) => {
      const next = idx + dir;
      if (next < 0 || next >= steps.length) return;
      setSteps((prev) => {
        const copy = [...prev];
        [copy[idx], copy[next]] = [copy[next], copy[idx]];
        return copy;
      });
      // 편집 중인 스텝이 이동에 따라 올바르게 따라가도록 보정(양쪽 다 처리)
      setEditIndex((cur) =>
        cur === idx ? next : cur === next ? idx : cur,
      );
    },
    [steps.length],
  );

  // 현재 화면 시점을 look-at 스텝으로 캡처 — 감독모드의 핵심
  const captureView = useCallback(() => {
    setAddMenuOpen(false);
    const view = controlRef.current?.getCurrentView();
    if (!view) {
      toast.error("현재 시점을 읽지 못했습니다. 별지도 로딩을 기다려주세요.");
      return;
    }
    addStep({ type: "look-at", az: view.az, alt: view.alt, fov: view.fov });
    toast.success(
      `시점 캡처: az ${view.az}° / alt ${view.alt}° / fov ${view.fov}°`,
    );
  }, [addStep]);

  const captureTime = useCallback(
    (idx: number) => {
      const view = controlRef.current?.getCurrentView();
      if (!view) {
        toast.error("현재 시각을 읽지 못했습니다.");
        return;
      }
      updateStep(idx, { time: view.time });
      toast.success("현재 별지도 시각을 담았습니다.");
    },
    [updateStep],
  );

  // ── 미리보기 재생 ──────────────────────────────────────────
  const clearPlayTimers = useCallback(() => {
    playTimersRef.current.forEach(clearTimeout);
    playTimersRef.current = [];
  }, []);

  const stopPlay = useCallback(() => {
    playTokenRef.current += 1;
    clearPlayTimers();
    cancelNarration();
    setPlaying(false);
    setPlayIndex(null);
    setCharText(null);
    setCharPos("bottom-right");
  }, [clearPlayTimers]);

  // 화면을 떠나도 타이머·나레이션이 살아남지 않도록 정리
  useEffect(
    () => () => {
      playTokenRef.current += 1;
      playTimersRef.current.forEach(clearTimeout);
      playTimersRef.current = [];
      cancelNarration();
    },
    [],
  );

  const playFrom = useCallback(
    async (start: number) => {
      const ctrl = controlRef.current;
      if (!ctrl) return;
      playTokenRef.current += 1;
      const token = playTokenRef.current;
      clearPlayTimers();
      cancelNarration();
      warmupVoices();
      setPlaying(true);
      setCharPos("bottom-right");

      // 별 카탈로그가 아직 로드 중이면 getObj가 null이라 카메라 이동·별 강조·선 긋기가
      // 조용히 무시된다. starmap과 동일하게 조회 가능해질 때까지 기다린다.
      const ok = await ctrl.waitForCatalog();
      if (playTokenRef.current !== token) return;
      if (!ok) {
        toast.error(
          "별 데이터 로딩이 끝나지 않았습니다. 잠시 후 다시 재생해주세요.",
        );
        setPlaying(false);
        setPlayIndex(null);
        return;
      }

      const alive = () => playTokenRef.current === token;

      const snapshot = steps;
      for (let i = start; i < snapshot.length; i++) {
        if (!alive()) return;
        setPlayIndex(i);
        await executeStep(snapshot[i], ctrl, {
          onText: (text, motion, duration) => {
            if (!alive()) return;
            setCharText(text);
            speak(text);
            if (motion) characterManager.playMotion(motion);
            if (duration && duration > 0) {
              playTimersRef.current.push(
                setTimeout(() => {
                  if (alive()) setCharText(null);
                }, duration),
              );
            }
          },
          onImage: () => {
            // 저작 화면에서는 이미지 스텝을 추가하지 않으므로 미리보기 생략
          },
          onClearOverlays: () => {
            if (alive()) ctrl.clearOverlays();
          },
          onDrawLine: (from, to, color) =>
            alive() ? ctrl.drawLine(from, to, color) : false,
          onCharacterPosition: (pos) => {
            if (alive()) setCharPos(pos);
          },
          // 미리보기는 응답을 기다리지 않는다 — 문제를 말풍선으로 보여주고 잠시 머문다
          onQuiz: (quiz) => {
            if (!alive()) return;
            setCharText(`Q. ${quiz.question ?? ""}`);
            if (quiz.question) speak(quiz.question);
          },
          // 별 이름 오타를 저작자가 즉시 알 수 있어야 한다
          onStepWarning: (message) => {
            if (alive()) toast.warning(message);
          },
        });
        if (snapshot[i].type === "quiz") {
          await new Promise((r) => setTimeout(r, 3000));
        }
      }
      if (alive()) {
        setPlaying(false);
        setPlayIndex(null);
      }
    },
    [steps, clearPlayTimers],
  );

  // ── 저장 ───────────────────────────────────────────────────
  // 성공하면 true. 검수 요청·발행 전에 저장되지 않은 편집을 먼저 올릴 때도 쓴다.
  const handleSave = useCallback(async (): Promise<boolean> => {
    if (accountChanged()) return false;
    if (!title.trim()) {
      toast.error("제목을 입력해주세요.");
      return false;
    }
    const problem = quizProblem(steps);
    if (problem) {
      toast.error(problem);
      return false;
    }
    setSaving(true);
    try {
      const content = { title, subtitle, difficulty, steps };
      const isNew = !programId;
      const statusBefore = status;
      const res = programId
        ? await updateProgram(programId, buildProgramSavePayload(content, "update"))
        : await createProgram(buildProgramSavePayload(content, "create"));
      setProgramId(res.id);
      setStatus(res.status);
      // 저장 성공 → dirty 기준 갱신 + 로컬 초안 정리 + URL 동기화(?id).
      // 이후 저장은 같은 프로그램을 update하고, 새로고침 시 서버에서 다시 로드된다.
      savedSnapshotRef.current = serializeContent(
        title,
        subtitle,
        difficulty,
        steps,
      );
      try {
        if (draftKey) localStorage.removeItem(draftKey);
      } catch {
        // no-op
      }
      if (isNew) router.replace(`${pathname}?id=${res.id}`);
      if (reviewWithdrawnBySave(statusBefore, res.status)) {
        // 서버는 검수 대기 중 수정된 프로그램을 DRAFT로 되돌린다(관리자가 본 버전과 달라지므로).
        toast.warning("수정해서 검수 요청이 취소되었습니다. 다시 검수를 요청해주세요.");
      } else {
        toast.success("임시저장되었습니다.");
      }
      return true;
    } catch (e) {
      toast.error(apiMessage(e, "저장에 실패했습니다."));
      return false;
    } finally {
      setSaving(false);
    }
  }, [title, subtitle, difficulty, steps, programId, status, router, pathname, draftKey, accountChanged]);

  // 검수 요청·발행은 서버에 저장된 버전을 대상으로 하므로, 화면에 저장 안 된 편집이 있으면
  // 먼저 저장한다. 저장이 실패하면 진행하지 않는다(옛 버전이 검수·발행되는 것을 막는다).
  const saveIfDirty = useCallback(async (): Promise<boolean> => {
    if (!dirtyRef.current) return true;
    return handleSave();
  }, [handleSave]);

  const handleSubmit = useCallback(async () => {
    if (accountChanged()) return;
    if (!programId) {
      toast.error("먼저 임시저장을 해주세요.");
      return;
    }
    if (!(await saveIfDirty())) return;
    setSaving(true);
    try {
      const res = await submitProgram(programId);
      setStatus(res.status);
      setRejectReason(null);
      toast.success("검수를 요청했습니다.");
    } catch (e) {
      toast.error(apiMessage(e, "검수 요청에 실패했습니다."));
    } finally {
      setSaving(false);
    }
  }, [programId, saveIfDirty, accountChanged]);

  // PREVIEW → PUBLISHED. moderation이 켜져 있으면 ADMIN만 통과하고,
  // 권한이 없으면 서버가 403을 주므로 그 메시지를 그대로 보여준다.
  const handlePublish = useCallback(async () => {
    if (accountChanged()) return;
    if (!programId) {
      toast.error("먼저 임시저장을 해주세요.");
      return;
    }
    if (!(await saveIfDirty())) return;
    setSaving(true);
    try {
      const res = await publishProgram(programId);
      setStatus(res.status);
      toast.success("발행되었습니다.");
    } catch (e) {
      toast.error(apiMessage(e, "발행에 실패했습니다."));
    } finally {
      setSaving(false);
    }
  }, [programId, saveIfDirty, accountChanged]);

  // 상태에 따라 하나의 진행 버튼이 다음 단계를 안내한다:
  // DRAFT → 검수 요청, PREVIEW → 발행(관리자·검수 꺼짐) 또는 비활성("검수 대기 중"), PUBLISHED → 비활성("발행됨")
  // 검수가 켜져 있으면(서버 기본값) PREVIEW 발행은 관리자만 할 수 있다.
  const published = status === "PUBLISHED";
  const stage = authorStage(status, isAdmin, moderationRequired);
  const stageAction: { label: string; onClick: () => void; disabled: boolean; title: string } =
    stage === "published"
      ? { label: "발행됨", onClick: () => {}, disabled: true, title: "이미 발행된 프로그램입니다" }
      : stage === "publish"
        ? { label: "발행", onClick: handlePublish, disabled: false, title: "발행하면 모두가 볼 수 있습니다" }
        : stage === "waiting"
          ? { label: "검수 대기 중", onClick: () => {}, disabled: true, title: "관리자가 검수한 뒤 발행됩니다" }
          : { label: "검수 요청", onClick: handleSubmit, disabled: false, title: "검수를 요청합니다" };

  const applyRestore = useCallback(() => {
    if (!restorable) return;
    const restoredSteps = withIds(restorable.steps ?? []);
    setTitle(restorable.title ?? "");
    setSubtitle(restorable.subtitle ?? "");
    setDifficulty(restorable.difficulty ?? "BEGINNER");
    setSteps(restoredSteps);
    setEditIndex(null);
    // 복원 내용은 아직 서버에 저장되지 않았으므로 dirty로 둔다(저장 유도 + 이탈 경고).
    savedSnapshotRef.current = "";
    setRestorable(null);
  }, [restorable]);

  const dismissRestore = useCallback(() => {
    setRestorable(null);
    try {
      if (draftKey) localStorage.removeItem(draftKey);
    } catch {
      // no-op
    }
  }, [draftKey]);

  const editing = editIndex !== null ? steps[editIndex] : undefined;

  // 하늘 이미지 스텝을 편집하는 동안 별지도에 실시간 미리보기(입력 디바운스 250ms).
  // 재생 중에는 스텝 실행기가 직접 붙이므로 미리보기를 끈다.
  const skyPreview =
    !playing &&
    editing?.type === "sky-image" &&
    editing.imageUrl &&
    editing.ra !== undefined &&
    editing.dec !== undefined
      ? {
          url: editing.imageUrl,
          ra: editing.ra,
          dec: editing.dec,
          sizeDeg: editing.sizeDeg ?? 10,
          rotation: editing.rotation ?? 0,
        }
      : null;
  const skyPreviewKey = skyPreview ? JSON.stringify(skyPreview) : "";
  useEffect(() => {
    const ctrl = controlRef.current;
    if (!ctrl || !stelReady) return;
    if (!skyPreviewKey) {
      ctrl.previewSkyImage(null);
      return;
    }
    const t = setTimeout(() => {
      ctrl.previewSkyImage(JSON.parse(skyPreviewKey)).then((ok) => {
        if (!ok) console.warn("[Author] 하늘 이미지 미리보기 실패");
      });
    }, 250);
    return () => clearTimeout(t);
  }, [skyPreviewKey, stelReady]);

  const hasQuiz = steps.some((s) => s.type === "quiz");

  return (
    <div className="flex min-h-screen flex-col bg-bg-page md:h-screen md:flex-row md:overflow-hidden">
      {/* 좌: Stellarium 미리보기 */}
      <div className="relative h-[45vh] w-full shrink-0 bg-black md:h-full md:flex-1">
        <iframe
          key={stelAttempt}
          ref={iframeRef}
          src="/stellarium/index.html"
          className="h-full w-full border-0"
          allow="gyroscope; accelerometer"
          title="Stellarium 별지도"
        />

        {!stelReady && !stelFailed && (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span className="text-sm text-white/40">별지도 초기화 중...</span>
          </div>
        )}

        {/* 엔진 초기화 실패 안내 — 미리보기·시점 담기가 왜 꺼져 있는지 알리고 iframe만 다시 띄운다(편집 내용은 그대로). */}
        {stelFailed && !stelReady && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center p-4">
            <div role="alert" className="pointer-events-auto rounded-xl border border-white/15 bg-black/80 px-5 py-4 text-center backdrop-blur-sm">
              <p className="text-sm text-white/80">별지도를 불러오지 못했습니다.</p>
              <p className="mt-1 text-xs text-white/40">
                미리보기와 시점 담기는 별지도가 준비된 뒤 쓸 수 있습니다. 네트워크 상태를 확인하거나, WebGL을 지원하는 브라우저에서 다시 시도해 주세요.
              </p>
              <button
                type="button"
                onClick={retryStellarium}
                className="mt-3 rounded-lg border border-white/20 px-3 py-1.5 text-xs text-white/80 transition-colors hover:bg-white/10"
              >
                다시 시도
              </button>
            </div>
          </div>
        )}

        {selectedStar && (
          <div className="absolute left-1/2 top-4 z-40 -translate-x-1/2 rounded-full border border-white/20 bg-black/70 px-4 py-1.5 text-sm text-white backdrop-blur-sm">
            ✦ 선택된 별: {selectedStar}
          </div>
        )}

        {charText && (
          <div className="absolute left-4 top-16 z-50 max-w-[280px] rounded-2xl border border-white/20 bg-black/85 p-3 shadow-2xl backdrop-blur-sm">
            <p className="text-sm leading-relaxed text-white">{charText}</p>
          </div>
        )}

        {/* 별도리는 별지도 영역 안에만 머문다 — 우측 저작 패널을 가리지 않도록 absolute 배치 */}
        {charPos !== "hidden" && (
          <Live2DCharacter
            className={`${AUTHOR_CHAR_BASE} ${AUTHOR_CHAR_POS[charPos]}`}
          />
        )}
      </div>

      {/* 우: 저작 패널 */}
      <div className="flex w-full flex-col border-t border-border-default md:h-full md:w-[400px] md:shrink-0 md:border-l md:border-t-0">
        {/* 이전 작성 초안 복원 배너 */}
        {restorable && (
          <div className="shrink-0 border-b border-interactive-primary/40 bg-surface-2 p-3">
            <p className="text-xs leading-relaxed text-text-secondary">
              이전에 작성 중이던 내용이 있습니다. 불러올까요?
            </p>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                onClick={applyRestore}
                className="rounded-md bg-interactive-primary px-3 py-1.5 text-xs font-medium text-white transition-colors hover:bg-interactive-primary/90"
              >
                불러오기
              </button>
              <button
                type="button"
                onClick={dismissRestore}
                className="rounded-md border border-border-default px-3 py-1.5 text-xs text-text-secondary transition-colors hover:text-text-primary"
              >
                새로 시작
              </button>
            </div>
          </div>
        )}
        {status === "DRAFT" && rejectReason && (
          <div
            role="status"
            className="shrink-0 border-b border-error/40 bg-surface-2 p-3"
          >
            <p className="text-xs font-medium text-error">검수에서 반려되었습니다</p>
            <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-text-secondary">
              {rejectReason}
            </p>
            <p className="mt-1 text-[11px] text-text-tertiary">
              수정한 뒤 다시 검수를 요청해주세요.
            </p>
          </div>
        )}
        {/* ① 상단(고정): 헤더 + 접히는 메타 정보 */}
        <div className="shrink-0 border-b border-border-default p-4">
          <div className="flex items-center gap-2">
            <button
              onClick={() => {
                if (dirtyRef.current && !window.confirm(UNSAVED_LEAVE_MESSAGE)) return;
                goBack(router, "/mypage/programs");
              }}
              aria-label="돌아가기"
              className="-ml-1.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-text-tertiary transition-colors hover:text-text-primary"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
            <h1 className="min-w-0 flex-1 truncate text-base font-bold tracking-tight text-text-primary">
              {metaOpen
                ? "교육 프로그램 제작"
                : title.trim() || "제목 없는 프로그램"}
            </h1>
            <button
              type="button"
              onClick={() => setMetaOpen((v) => !v)}
              aria-expanded={metaOpen}
              className="flex shrink-0 items-center gap-1 rounded-md px-2 py-1 text-xs text-text-tertiary transition-colors hover:text-text-primary"
            >
              {metaOpen ? (
                <>
                  접기 <ChevronUp className="h-3.5 w-3.5" />
                </>
              ) : (
                <>
                  정보 <ChevronDown className="h-3.5 w-3.5" />
                </>
              )}
            </button>
          </div>

          {metaOpen && (
            <div className="mt-3 space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="p-title" className="text-text-secondary">
                  제목
                </Label>
                <Input
                  id="p-title"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="여름철 대삼각형 찾기"
                  className={INPUT_CLS}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="p-subtitle" className="text-text-secondary">
                  부제
                </Label>
                <Input
                  id="p-subtitle"
                  value={subtitle}
                  onChange={(e) => setSubtitle(e.target.value)}
                  placeholder="선택 입력"
                  className={INPUT_CLS}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="p-difficulty" className="text-text-secondary">
                  난이도
                </Label>
                <select
                  id="p-difficulty"
                  value={difficulty}
                  onChange={(e) =>
                    setDifficulty(e.target.value as ProgramDifficulty)
                  }
                  className={SELECT_CLS}
                >
                  <option value="BEGINNER">입문</option>
                  <option value="INTERMEDIATE">중급</option>
                  <option value="ADVANCED">고급</option>
                </select>
              </div>

              {programId && (
                <p className="font-mono text-xs text-text-tertiary">
                  프로그램 ID: {programId}
                  {status ? ` · ${status}` : ""}
                </p>
              )}
            </div>
          )}
        </div>

        {/* ② 중앙(flex-1, 스크롤): 스텝 목록 — 저작의 주인공 */}
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="flex shrink-0 items-center justify-between border-b border-border-default px-3 py-2">
            <p className="text-xs font-medium text-text-secondary">
              스텝 <span className="font-mono text-aurora">{steps.length}</span>
            </p>
            <button
              type="button"
              onClick={() => (playing ? stopPlay() : playFrom(0))}
              disabled={!stelReady || steps.length === 0}
              className="flex items-center gap-1 text-xs text-text-secondary transition-colors hover:text-text-primary disabled:opacity-30"
            >
              {playing ? (
                <>
                  <Square className="h-3 w-3 text-error" /> 정지
                </>
              ) : (
                <>
                  <Play className="h-3 w-3" /> 처음부터 재생
                </>
              )}
            </button>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {steps.length === 0 && (
              <p className="py-8 text-center text-xs leading-relaxed text-text-tertiary">
                아직 스텝이 없습니다.
                <br />
                아래 <span className="text-text-secondary">＋ 스텝 추가</span>로
                시작하세요.
              </p>
            )}

            <div className="space-y-1.5">
              {steps.map((step, idx) => (
                <div
                  key={step.id ?? idx}
                  id={step.id ? `author-step-${step.id}` : undefined}
                  className={`rounded-xl border transition-colors ${
                    idx === playIndex
                      ? "border-aurora bg-surface-2"
                      : idx === editIndex
                        ? "border-interactive-primary bg-surface-1"
                        : "border-border-default bg-surface-1"
                  }`}
                >
                  <div className="flex items-center gap-1 p-2">
                    <button
                      type="button"
                      onClick={() =>
                        setEditIndex(idx === editIndex ? null : idx)
                      }
                      className="min-w-0 flex-1 truncate text-left text-xs text-text-primary"
                    >
                      <span className="mr-1.5 font-mono text-text-tertiary">
                        {idx + 1}.
                      </span>
                      {stepLabel(step)}
                      {step.characterPosition && (
                        <span className="ml-1.5 text-[10px] text-text-tertiary">
                          🙋{CHAR_POS_LABEL[step.characterPosition]}
                        </span>
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => playFrom(idx)}
                      aria-label="여기부터 재생"
                      title="여기부터 재생"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-text-tertiary transition-colors hover:text-aurora"
                    >
                      <Play className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveStep(idx, -1)}
                      disabled={idx === 0}
                      aria-label="위로"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-text-tertiary transition-colors hover:text-text-primary disabled:opacity-25"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveStep(idx, 1)}
                      disabled={idx === steps.length - 1}
                      aria-label="아래로"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-text-tertiary transition-colors hover:text-text-primary disabled:opacity-25"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => removeStep(idx)}
                      aria-label="삭제"
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-text-tertiary transition-colors hover:text-error"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  {idx === editIndex && editing && (
                    <div className="space-y-2 border-t border-border-default p-3">
                      <StepEditor
                        step={editing}
                        index={idx}
                        selectedStar={selectedStar}
                        onChange={updateStep}
                        onCaptureTime={captureTime}
                        control={controlRef.current}
                      />
                      {/* 캐릭터 위치는 모든 스텝 타입에서 지정할 수 있다 */}
                      <div className="space-y-1 pt-1">
                        <Label className="text-[11px] text-text-secondary">
                          별도리 위치
                        </Label>
                        <div className="grid grid-cols-5 gap-1">
                          {CHAR_POS_OPTIONS.map((opt) => {
                            const active =
                              (editing.characterPosition ?? "") === opt.value;
                            return (
                              <button
                                key={opt.value || "keep"}
                                type="button"
                                onClick={() =>
                                  updateStep(idx, {
                                    characterPosition: opt.value || undefined,
                                  })
                                }
                                className={`rounded-md border px-1 py-1.5 text-[10px] transition-colors ${
                                  active
                                    ? "border-interactive-primary bg-surface-2 text-text-primary"
                                    : "border-border-default bg-surface-1 text-text-tertiary hover:border-interactive-primary"
                                }`}
                              >
                                {opt.label}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* ③ 하단(고정): 캡처 · 스텝 추가 팝오버 · 액션 바 */}
        <div className="shrink-0 space-y-2 border-t border-border-default p-3">
          {/* 가장 자주 쓰는 동작 — 항상 노출 */}
          <button
            type="button"
            onClick={captureView}
            disabled={!stelReady}
            className="glow-primary w-full rounded-lg bg-interactive-primary px-3 py-2.5 text-sm font-medium text-white transition-colors hover:bg-interactive-primary/90 disabled:opacity-40"
          >
            📷 현재 장면 캡처
          </button>

          <div className="relative">
            {addMenuOpen && (
              <>
                {/* 바깥 클릭 시 닫힘 */}
                <div
                  className="fixed inset-0 z-40"
                  onClick={() => setAddMenuOpen(false)}
                />
                <div className="absolute bottom-full left-0 z-50 mb-2 w-full overflow-hidden rounded-xl border border-border-default bg-surface-1 shadow-2xl">
                  <AddMenuItem onClick={captureView} disabled={!stelReady}>
                    📷 현재 장면 캡처
                  </AddMenuItem>
                  <AddMenuItem
                    onClick={() =>
                      addStep({ type: "show-text", text: "", motion: "Idle" })
                    }
                  >
                    💬 나레이션
                  </AddMenuItem>
                  <AddMenuItem
                    onClick={() =>
                      addStep({
                        type: "highlight-stars",
                        stars: selectedStar ? [selectedStar] : [],
                      })
                    }
                  >
                    ✦ 별 강조
                  </AddMenuItem>
                  <AddMenuItem
                    onClick={() =>
                      addStep({
                        type: "draw-line",
                        from: selectedStar ?? "",
                        to: "",
                      })
                    }
                  >
                    — 선 긋기
                  </AddMenuItem>
                  <AddMenuItem
                    onClick={() => addStep({ type: "set-time", timeSpeed: 0 })}
                  >
                    🕐 시간 설정
                  </AddMenuItem>
                  <AddMenuItem
                    onClick={() =>
                      addStep({
                        type: "toggle-constellation",
                        constellationLines: true,
                      })
                    }
                  >
                    ✨ 별자리 토글
                  </AddMenuItem>
                  <AddMenuItem
                    onClick={() => {
                      // 지금 보고 있는 화면 중심에 놓고 시작한다
                      const c = controlRef.current?.getViewCenterRaDec();
                      addStep({
                        type: "sky-image",
                        ra: c?.ra,
                        dec: c?.dec,
                        sizeDeg: 10,
                        rotation: 0,
                      });
                    }}
                  >
                    🌌 하늘 이미지
                  </AddMenuItem>
                  <AddMenuItem
                    onClick={() =>
                      addStep({
                        type: "quiz",
                        question: "",
                        choices: ["", "", ""],
                        answerIndex: 0,
                      })
                    }
                  >
                    ❓ 퀴즈
                  </AddMenuItem>
                  <AddMenuItem
                    onClick={() => addStep({ type: "wait", waitMs: 1000 })}
                  >
                    ⏸ 대기
                  </AddMenuItem>
                  <AddMenuItem
                    onClick={() => addStep({ type: "clear-overlays" })}
                  >
                    ○ 오버레이 초기화
                  </AddMenuItem>
                </div>
              </>
            )}
            <button
              type="button"
              onClick={() => setAddMenuOpen((v) => !v)}
              aria-expanded={addMenuOpen}
              className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-border-default bg-surface-1 px-3 py-2 text-sm text-text-primary transition-colors hover:border-interactive-primary"
            >
              <Plus className="h-4 w-4" /> 스텝 추가
            </button>
          </div>

          <div className="flex gap-1.5">
            <Button
              type="button"
              onClick={handleSave}
              // 발행된 프로그램은 서버가 수정을 거부한다
              disabled={saving || published}
              title={published ? "발행된 프로그램은 수정할 수 없습니다" : undefined}
              size="sm"
              className="glow-primary flex-1 bg-interactive-primary text-xs text-white hover:bg-interactive-primary/90"
            >
              {saving ? "저장 중..." : "임시저장"}
            </Button>
            <Button
              type="button"
              onClick={stageAction.onClick}
              variant="outline"
              size="sm"
              disabled={!programId || saving || stageAction.disabled}
              title={stageAction.title}
              className="flex-1 border-border-default text-xs text-text-primary"
            >
              {stageAction.label}
            </Button>
            <Button
              type="button"
              onClick={() =>
                router.push(`/community/program/new?programId=${programId}`)
              }
              variant="outline"
              size="sm"
              // 미발행 프로그램은 백엔드가 글 연결을 400으로 거부한다 — UI에서 먼저 막는다
              disabled={!programId || !published}
              title={
                published ? "이 프로그램으로 글쓰기" : "발행 후 글을 쓸 수 있습니다"
              }
              className="flex-1 border-border-default text-xs text-text-primary"
            >
              글쓰기
            </Button>
          </div>

          {programId && published && hasQuiz && (
            <button
              type="button"
              onClick={() => router.push(`/community/program/stats?id=${programId}`)}
              className="w-full text-center text-[11px] text-text-secondary underline-offset-2 transition-colors hover:text-text-primary hover:underline"
            >
              📊 퀴즈 통계 보기
            </button>
          )}
          {programId && published && (
            <p className="text-center text-[11px] leading-relaxed text-text-tertiary">
              발행된 프로그램은 수정할 수 없습니다(읽기 전용).
            </p>
          )}
          {programId && !published && (
            <p className="text-center text-[11px] leading-relaxed text-text-tertiary">
              {status === "PREVIEW"
                ? isAdmin
                  ? "검수 대기 중입니다. 발행 후 글을 쓸 수 있습니다."
                  : "검수 대기 중입니다. 지금 수정해 저장하면 검수 요청이 취소됩니다."
                : "검수 요청 → 발행을 마쳐야 다른 사람이 볼 수 있고, 글을 쓸 수 있습니다."}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export default function ProgramAuthorPage() {
  // 편집 화면을 처음 확인된 계정에 묶는다. 다른 탭에서 다른 계정으로 바뀌면 key 를 바꿔 편집 화면을 새로 띄우므로
  // 앞 계정의 제목·스텝이 뒤 계정 이름으로 저장되지 않는다(앞 계정 초안은 그 계정 키에 남아 있다).
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const [owner, setOwner] = useState<AuthoringOwner>({ ownerId: null, epoch: 0 });
  const nextOwner = nextAuthoringOwner(owner, userId);
  if (nextOwner !== owner) setOwner(nextOwner);
  useEffect(() => {
    if (owner.epoch > 0) toast.info("로그인한 계정이 바뀌어 편집 화면을 새로 열었습니다.");
  }, [owner.epoch]);
  return (
    <Suspense>
      <ProgramAuthorInner key={owner.epoch} ownerId={owner.ownerId} />
    </Suspense>
  );
}

function AddMenuItem({
  onClick,
  disabled,
  children,
}: {
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="block w-full border-b border-border-default px-3 py-2.5 text-left text-sm text-text-primary transition-colors last:border-b-0 hover:bg-surface-2 disabled:opacity-40"
    >
      {children}
    </button>
  );
}

function StepEditor({
  step,
  index,
  selectedStar,
  onChange,
  onCaptureTime,
  control,
}: {
  step: EduStep;
  index: number;
  selectedStar: string | null;
  onChange: (idx: number, patch: Partial<EduStep>) => void;
  onCaptureTime: (idx: number) => void;
  control: StellariumControl | null;
}) {
  switch (step.type) {
    case "sky-image":
      return (
        <SkyImageEditor
          step={step}
          onChange={(patch) => onChange(index, patch)}
          control={control}
          selectedStar={selectedStar}
        />
      );

    case "quiz":
      return <QuizEditor step={step} onChange={(patch) => onChange(index, patch)} />;

    case "look-at":
      return (
        <div className="grid grid-cols-3 gap-2">
          {(["az", "alt", "fov"] as const).map((k) => (
            <div key={k} className="space-y-1">
              <Label className="text-[11px] text-text-secondary">{k} (°)</Label>
              <Input
                type="number"
                value={step[k] ?? ""}
                onChange={(e) =>
                  onChange(index, {
                    [k]:
                      e.target.value === ""
                        ? undefined
                        : Number(e.target.value),
                  })
                }
                className={INPUT_CLS}
              />
            </div>
          ))}
        </div>
      );

    case "show-text":
      return (
        <>
          <div className="space-y-1">
            <Label className="text-[11px] text-text-secondary">
              나레이션 텍스트
            </Label>
            <Textarea
              value={step.text ?? ""}
              onChange={(e) => onChange(index, { text: e.target.value })}
              placeholder="여기 보이는 밝은 별이 직녀성이야!"
              className={`min-h-[70px] ${INPUT_CLS}`}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div className="space-y-1">
              <Label className="text-[11px] text-text-secondary">
                캐릭터 모션
              </Label>
              <select
                value={step.motion ?? "Idle"}
                onChange={(e) =>
                  onChange(index, { motion: e.target.value as CharacterMotion })
                }
                className={SELECT_CLS}
              >
                {MOTIONS.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1">
              <Label className="text-[11px] text-text-secondary">
                표시 시간(ms)
              </Label>
              <Input
                type="number"
                value={step.textDuration ?? ""}
                onChange={(e) =>
                  onChange(index, {
                    textDuration:
                      e.target.value === ""
                        ? undefined
                        : Number(e.target.value),
                  })
                }
                placeholder="4000"
                className={INPUT_CLS}
              />
            </div>
          </div>
        </>
      );

    case "highlight-stars": {
      const stars = step.stars ?? [];
      return (
        <>
          <Label className="text-[11px] text-text-secondary">강조할 별</Label>
          <div className="flex flex-wrap gap-1.5">
            {stars.map((s, i) => (
              <span
                key={`${s}-${i}`}
                className="flex items-center gap-1 rounded-full bg-surface-2 px-2 py-0.5 text-xs text-text-secondary"
              >
                {s}
                <button
                  type="button"
                  aria-label={`${s} 제거`}
                  onClick={() =>
                    onChange(index, { stars: stars.filter((_, j) => j !== i) })
                  }
                  className="text-text-tertiary hover:text-error"
                >
                  ×
                </button>
              </span>
            ))}
            {stars.length === 0 && (
              <span className="text-xs text-text-tertiary">
                별지도에서 별을 클릭한 뒤 아래 버튼을 누르세요.
              </span>
            )}
          </div>
          <button
            type="button"
            disabled={!selectedStar}
            onClick={() =>
              selectedStar &&
              onChange(index, { stars: [...stars, selectedStar] })
            }
            className="w-full rounded-lg border border-border-default bg-surface-1 px-2 py-1.5 text-xs text-text-primary transition-colors hover:border-interactive-primary disabled:opacity-40"
          >
            + 선택된 별 추가 {selectedStar ? `(${selectedStar})` : ""}
          </button>
        </>
      );
    }

    case "draw-line":
      return (
        <div className="space-y-2">
          {(["from", "to"] as const).map((k) => (
            <div key={k} className="space-y-1">
              <Label className="text-[11px] text-text-secondary">
                {k === "from" ? "시작 별" : "끝 별"}
              </Label>
              <div className="flex gap-1.5">
                <Input
                  value={step[k] ?? ""}
                  onChange={(e) => onChange(index, { [k]: e.target.value })}
                  placeholder="Vega"
                  className={INPUT_CLS}
                />
                <button
                  type="button"
                  disabled={!selectedStar}
                  onClick={() =>
                    selectedStar && onChange(index, { [k]: selectedStar })
                  }
                  className="shrink-0 rounded-lg border border-border-default px-2 text-xs text-text-secondary transition-colors hover:border-interactive-primary disabled:opacity-40"
                >
                  선택 별
                </button>
              </div>
            </div>
          ))}
        </div>
      );

    case "set-time":
      return (
        <>
          <div className="space-y-1">
            <Label className="text-[11px] text-text-secondary">관측 시각</Label>
            <Input
              type="datetime-local"
              value={isoToLocalInput(step.time)}
              onChange={(e) =>
                onChange(index, { time: localInputToIso(e.target.value) })
              }
              className={INPUT_CLS}
            />
          </div>
          <button
            type="button"
            onClick={() => onCaptureTime(index)}
            className="w-full rounded-lg border border-border-default bg-surface-1 px-2 py-1.5 text-xs text-text-primary transition-colors hover:border-interactive-primary"
          >
            🕐 현재 별지도 시각 캡처
          </button>
          <div className="space-y-1">
            <Label className="text-[11px] text-text-secondary">
              시간 배속 (0=정지, 1=실시간, 3600=1초에 1시간)
            </Label>
            <Input
              type="number"
              value={step.timeSpeed ?? ""}
              onChange={(e) =>
                onChange(index, {
                  timeSpeed:
                    e.target.value === "" ? undefined : Number(e.target.value),
                })
              }
              className={INPUT_CLS}
            />
          </div>
        </>
      );

    case "toggle-constellation":
      return (
        <div className="space-y-2">
          {(
            [
              ["constellationLines", "별자리 선"],
              ["constellationLabels", "별자리 이름"],
              ["constellationImages", "별자리 그림"],
            ] as const
          ).map(([key, label]) => (
            <div key={key} className="space-y-1">
              <Label className="text-[11px] text-text-secondary">{label}</Label>
              <select
                value={triValue(step[key])}
                onChange={(e) =>
                  onChange(index, { [key]: triParse(e.target.value) })
                }
                className={SELECT_CLS}
              >
                <option value="">변경 안 함</option>
                <option value="on">켜기</option>
                <option value="off">끄기</option>
              </select>
            </div>
          ))}
        </div>
      );

    case "wait":
      return (
        <div className="space-y-1">
          <Label className="text-[11px] text-text-secondary">
            대기 시간(ms)
          </Label>
          <Input
            type="number"
            value={step.waitMs ?? ""}
            onChange={(e) =>
              onChange(index, {
                waitMs:
                  e.target.value === "" ? undefined : Number(e.target.value),
              })
            }
            className={INPUT_CLS}
          />
        </div>
      );

    default:
      // 이 타입은 타입별 설정이 없다 — 아래 "별도리 위치"만 지정할 수 있다
      return null;
  }
}
