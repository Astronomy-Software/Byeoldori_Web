// 싱글턴 캐릭터 매니저 — Live2DCharacter 컴포넌트와 교육 엔진을 연결

type MotionFn = (motionName: string) => void;

// byeoldori.model3.json의 실제 모션 그룹명(대문자). model.motion()은 정확일치라
// 스키마의 소문자/별칭을 여기서 표준 그룹명으로 정규화해야 재생된다.
const MOTION_GROUPS = [
  "Idle",
  "Happy",
  "Angry",
  "Crying",
  "Her",
  "Appearance",
  "Exit",
] as const;

// 콘텐츠·스키마 하위호환 별칭 → 표준 그룹명
const MOTION_ALIASES: Record<string, string> = {
  standing: "Idle", // 'standing'은 실존 그룹 아님 → 중립(Idle)
  neutral: "Idle",
};

function normalizeMotion(name: string): string {
  const key = (name ?? "").trim().toLowerCase();
  if (!key) return "Idle";
  if (MOTION_ALIASES[key]) return MOTION_ALIASES[key];
  const match = MOTION_GROUPS.find((g) => g.toLowerCase() === key);
  return match ?? "Idle"; // 알 수 없는 모션은 중립으로 폴백
}

export class CharacterManagerSingleton {
  private motionFn: MotionFn | null = null;
  private loading = false;
  // 모델을 불러오는 동안 들어온 마지막 모션(준비되면 한 번 재생)
  private pendingMotion: string | null = null;

  /** Live2DCharacter가 화면에 붙어 모델을 불러오기 시작할 때 */
  beginLoading(): void {
    this.loading = true;
    this.pendingMotion = null;
  }

  /** Live2DCharacter 컴포넌트에서 모델 로드 후 등록 */
  register(fn: MotionFn): void {
    this.motionFn = fn;
    this.loading = false;
    const pending = this.pendingMotion;
    this.pendingMotion = null;
    if (pending) fn(pending);
  }

  /** 컴포넌트 언마운트 시 해제 */
  unregister(): void {
    this.motionFn = null;
    this.loading = false;
    this.pendingMotion = null;
  }

  /**
   * 모션 재생 — 그룹명 대소문자/별칭을 표준화 후 재생.
   * 모델을 불러오는 중이면 마지막 것만 기억했다가 준비되면 재생하고, 캐릭터가 화면에 없으면(숨김) 버린다.
   */
  playMotion(name: string): void {
    const motion = normalizeMotion(name);
    if (this.motionFn) this.motionFn(motion);
    else if (this.loading) this.pendingMotion = motion;
  }
}

export const characterManager = new CharacterManagerSingleton();
