"use client";

import { useEffect, useRef } from "react";
import { characterManager } from "@/lib/character-manager";

function loadCubism4Core(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof window !== "undefined" && "Live2DCubismCore" in window) {
      resolve();
      return;
    }
    const existing = document.querySelector('script[src*="live2dcubismcore"]');
    if (existing) {
      existing.addEventListener("load", () => resolve());
      existing.addEventListener("error", () => reject(new Error("Cubism4 코어 로드 실패")));
      return;
    }
    const script = document.createElement("script");
    script.src = "https://cubism.live2d.com/sdk-web/cubismcore/live2dcubismcore.min.js";
    script.onload = () => resolve();
    script.onerror = () => {
      // 실패한 태그를 남겨 두면 다음 마운트가 오지 않을 load 를 기다린다 → 걷어낸다
      script.remove();
      reject(new Error("Cubism4 코어 로드 실패"));
    };
    document.head.appendChild(script);
  });
}

/**
 * 브라우저가 한가해지고(첫 화면 그리기·데이터 요청이 끝난 뒤) 요소가 실제로 화면에 보일 때 start 를 한 번 부른다.
 * display:none 등으로 숨겨진 요소는 보이지 않으므로 불러오지 않는다. 돌려준 함수로 취소한다.
 */
function startWhenIdleAndVisible(el: Element, start: () => void): () => void {
  let idle = false;
  let visible = false;
  let done = false;
  let io: IntersectionObserver | null = null;
  let idleHandle: number | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  const tryStart = () => {
    if (done || !idle || !visible) return;
    done = true;
    io?.disconnect();
    start();
  };

  if ("requestIdleCallback" in window) {
    idleHandle = window.requestIdleCallback(
      () => {
        idle = true;
        tryStart();
      },
      { timeout: 4000 },
    );
  } else {
    timer = setTimeout(() => {
      idle = true;
      tryStart();
    }, 1500);
  }

  if (typeof IntersectionObserver === "undefined") {
    visible = true;
  } else {
    io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        visible = true;
        tryStart();
      }
    });
    io.observe(el);
  }

  return () => {
    done = true;
    io?.disconnect();
    if (idleHandle !== null && "cancelIdleCallback" in window) {
      window.cancelIdleCallback(idleHandle);
    }
    if (timer !== null) clearTimeout(timer);
  };
}

export function Live2DCharacter({
  className,
  scale = 0.9,
  lazy = false,
}: {
  className?: string;
  scale?: number;
  /** true 면 브라우저가 한가해지고 캔버스가 화면에 보일 때까지 모델 로딩을 미룬다(꾸미기용 전역 마스코트). */
  lazy?: boolean;
} = {}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;

    let app: import("pixi.js").Application | null = null;
    let cancelled = false;
    characterManager.beginLoading();

    const init = async () => {
      try {
        await loadCubism4Core();
        if (cancelled) return;

        const PIXI = await import("pixi.js");
        const { Live2DModel } = await import("pixi-live2d-display/cubism4");
        if (cancelled) return;

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        Live2DModel.registerTicker(PIXI.Ticker as any);

        const canvas = canvasRef.current;
        if (!canvas) return;

        app = new PIXI.Application({
          view: canvas,
          backgroundAlpha: 0,
          width: canvas.offsetWidth,
          height: canvas.offsetHeight,
          antialias: true,
        });

        app.stage.eventMode = "none";
        app.stage.interactiveChildren = false;

        const model = await Live2DModel.from(
          "/live2d/byeoldori/byeoldori.model3.json",
          { autoInteract: false },
        );
        if (cancelled) {
          // 불러오는 사이 화면을 떠났으면 stage 에 붙지 않은 모델을 직접 해제한다.
          // 텍스처는 URL 별 공용 캐시라 다른 캐릭터가 같이 쓸 수 있으므로 해제하지 않는다.
          model.destroy({ children: true });
          return;
        }

        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        app.stage.addChild(model as any);

        const fitScale = canvas.offsetHeight / model.height;
        model.scale.set(fitScale * scale);
        model.anchor.set(0.5, 1);
        model.position.set(canvas.offsetWidth / 2, canvas.offsetHeight);

        model.motion("Idle");

        // characterManager에 모션 제어 함수 등록
        characterManager.register((motionName: string) => {
          try {
            model.motion(motionName);
          } catch (e) {
            console.warn("[Live2D] 모션 재생 실패:", motionName, e);
          }
        });
      } catch (e) {
        console.warn("Live2D 초기화 실패:", e);
      }
    };

    const cancelDeferred = lazy
      ? startWhenIdleAndVisible(el, () => void init())
      : (void init(), null);

    return () => {
      cancelled = true;
      cancelDeferred?.();
      characterManager.unregister();
      // stage 의 모델까지 해제한다(화면을 오갈 때마다 모델·티커가 쌓이지 않게).
      // 텍스처는 URL 별 공용 캐시(같은 모델을 쓰는 다른 캐릭터와 공유)라 해제하지 않는다 — 렌더러를 없애면 GPU 쪽 자원은 함께 정리된다.
      app?.destroy(false, { children: true });
    };
  }, [lazy, scale]);

  return (
    <canvas
      ref={canvasRef}
      className={
        className ??
        // 모바일: 별지도와 같은 75% 크기로 하단 NavBar(약 4.25rem) 바로 위에 전신 표시. 데스크톱은 그대로
        "pointer-events-none fixed bottom-[4.25rem] right-0 z-40 h-48 w-36 md:bottom-0 md:h-80 md:w-64"
      }
    />
  );
}
