import { test } from "node:test";
import assert from "node:assert/strict";
import { viewVector } from "./stellarium-control.ts";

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
