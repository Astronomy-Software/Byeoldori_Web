import { test } from "node:test";
import assert from "node:assert/strict";
import { StellariumControl, viewVector } from "./stellarium-control.ts";

const D = Math.PI / 180;

// iframe 안의 엔진 대신 core 값과 zoomTo 호출만 기록하는 가짜
function fakeEngine(fovDeg: number) {
  const zooms: [number, number][] = [];
  const core = { fov: fovDeg * D, lock: { v: 1 }, observer: { yaw: 0, pitch: 0 } };
  const stel = { core, zoomTo: (fov: number, duration: number) => zooms.push([fov, duration]) };
  const iframe = { contentWindow: { __stellariumAPI: { stel, eduLayer: {} } } } as unknown as HTMLIFrameElement;
  return { control: new StellariumControl(iframe), core, zooms };
}

test("stopZoom: 진행 중인 확대를 지금 시야에서 아주 짧게 끝낸다", () => {
  const e = fakeEngine(37);
  e.control.stopZoom();
  assert.equal(e.zooms.length, 1);
  assert.ok(Math.abs(e.zooms[0][0] - 37 * D) < 1e-12);
  assert.ok(e.zooms[0][1] > 0 && e.zooms[0][1] < 0.01); // 0 은 엔진 애니메이션을 지우지 않는다

  // 투영의 UI 최대 시야보다 넓으면 zoomTo 가 시야를 줄이므로 건드리지 않는다
  const wide = fakeEngine(250);
  wide.control.stopZoom();
  assert.equal(wide.zooms.length, 0);
});

test("lookAt: 시야를 쓰면서 남은 확대 애니메이션의 목표도 그 시야로 바꾼다", () => {
  const e = fakeEngine(10);
  e.control.lookAt({ az: 180, alt: 30, fov: 90 });
  assert.equal(e.core.lock, null);
  assert.ok(Math.abs(e.core.observer.yaw - 180 * D) < 1e-12);
  assert.ok(Math.abs(e.core.observer.pitch - 30 * D) < 1e-12);
  assert.ok(Math.abs(e.core.fov - 90 * D) < 1e-12);
  assert.equal(e.zooms.length, 1);
  assert.ok(Math.abs(e.zooms[0][0] - 90 * D) < 1e-12);

  // 시야가 없으면 확대는 건드리지 않는다
  const noFov = fakeEngine(10);
  noFov.control.lookAt({ az: 0, alt: 0 });
  assert.equal(noFov.zooms.length, 0);
  assert.ok(Math.abs(noFov.core.fov - 10 * D) < 1e-12);
});

const close = (a: number[], b: number[]) =>
  a.every((v, i) => Math.abs(v - b[i]) < 1e-12);

test("viewVector: 방위·고도(라디안)를 엔진 방향 벡터로 바꾼다", () => {
  assert.ok(close(viewVector(0, 0)!, [1, 0, 0]));
  assert.ok(close(viewVector(Math.PI / 2, 0)!, [0, 1, 0]));
  assert.ok(close(viewVector(0, Math.PI / 2)!, [0, 0, 1]));
  const v = viewVector(1.2, -0.4)!;
  // 단위 벡터이고, 엔진 vec3_to_sphe(atan2) 로 되돌리면 같은 각이 나온다
  assert.ok(Math.abs(Math.hypot(...v) - 1) < 1e-12);
  assert.ok(Math.abs(Math.atan2(v[1], v[0]) - 1.2) < 1e-12);
  assert.ok(Math.abs(Math.atan2(v[2], Math.hypot(v[0], v[1])) + 0.4) < 1e-12);
});

test("viewVector: 숫자가 아니면 null", () => {
  assert.equal(viewVector(undefined, 0), null);
  assert.equal(viewVector(0, Number.NaN), null);
  assert.equal(viewVector("1", 0), null);
});
