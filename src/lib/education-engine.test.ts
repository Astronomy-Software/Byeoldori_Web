import { test } from "node:test";
import assert from "node:assert/strict";
import { executeStep, type StepCallbacks } from "./education-engine.ts";
import type { StellariumControl } from "./stellarium-control.ts";

// 별지도 엔진 대신 호출만 기록하는 가짜 제어기
function fakeControl(found = true) {
  const calls: unknown[][] = [];
  const control = {
    gotoStar: (name: string, duration: number) => {
      calls.push(["gotoStar", name, duration]);
      return found;
    },
    zoomTo: (fov: number, duration: number) => calls.push(["zoomTo", fov, duration]),
    lookAt: (view: { az: number; alt: number; fov?: number }) => calls.push(["lookAt", view]),
    setTime: (d: Date) => calls.push(["setTime", d]),
    setTimeSpeed: (s: number) => calls.push(["setTimeSpeed", s]),
  } as unknown as StellariumControl;
  return { control, calls };
}

function callbacks(warnings: string[] = []): StepCallbacks {
  return {
    onText: () => {},
    onImage: () => {},
    onClearOverlays: () => {},
    onDrawLine: () => true,
    onStepWarning: (m) => warnings.push(m),
  };
}

test("camera-move: fov 가 있으면 이동 시간 동안 그 시야로 확대한다", async () => {
  const { control, calls } = fakeControl();
  await executeStep({ type: "camera-move", target: "Jupiter", duration: 0.5, fov: 3 }, control, callbacks());
  assert.deepEqual(calls, [
    ["gotoStar", "Jupiter", 0.5],
    ["zoomTo", 3, 0.5],
  ]);
});

test("camera-move: fov 가 없거나 대상을 못 찾으면 확대하지 않는다", async () => {
  const a = fakeControl();
  await executeStep({ type: "camera-move", target: "Vega", duration: 0.5 }, a.control, callbacks());
  assert.deepEqual(a.calls, [["gotoStar", "Vega", 0.5]]);

  const b = fakeControl(false);
  const warnings: string[] = [];
  await executeStep({ type: "camera-move", target: "Nope", duration: 0.5, fov: 3 }, b.control, callbacks(warnings));
  assert.deepEqual(b.calls, [["gotoStar", "Nope", 0.5]]);
  assert.equal(warnings.length, 1);
});

test("look-at: 방위각·고도·시야를 그대로 넘긴다", async () => {
  const { control, calls } = fakeControl();
  await executeStep({ type: "look-at", az: 180, alt: 30, fov: 90 }, control, callbacks());
  assert.deepEqual(calls, [["lookAt", { az: 180, alt: 30, fov: 90 }]]);
});

test("set-time: now 프리셋은 지금 시각, 배속은 따로 반영한다", async () => {
  const { control, calls } = fakeControl();
  const before = Date.now();
  await executeStep({ type: "set-time", time: "now", timeSpeed: 600 }, control, callbacks());
  const after = Date.now();
  assert.equal(calls.length, 2);
  assert.equal(calls[0][0], "setTime");
  const t = (calls[0][1] as Date).getTime();
  assert.ok(t >= before && t <= after);
  assert.deepEqual(calls[1], ["setTimeSpeed", 600]);
});

test("set-time: ISO 시각은 그 시각, 배속만 있으면 시각은 건드리지 않는다", async () => {
  const a = fakeControl();
  await executeStep({ type: "set-time", time: "2026-12-24T12:00:00Z" }, a.control, callbacks());
  assert.deepEqual(a.calls, [["setTime", new Date("2026-12-24T12:00:00Z")]]);

  const b = fakeControl();
  await executeStep({ type: "set-time", timeSpeed: 0 }, b.control, callbacks());
  assert.deepEqual(b.calls, [["setTimeSpeed", 0]]);

  // 엔진이 모르는 문자열은 무시한다
  const c = fakeControl();
  await executeStep({ type: "set-time", time: "sunset" }, c.control, callbacks());
  assert.deepEqual(c.calls, []);
});
