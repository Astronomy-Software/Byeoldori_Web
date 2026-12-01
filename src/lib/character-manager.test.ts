import { test } from "node:test";
import assert from "node:assert/strict";
import { CharacterManagerSingleton } from "./character-manager.ts";

test("불러오는 동안 온 모션은 마지막 것만 준비된 뒤 한 번 재생한다", () => {
  const m = new CharacterManagerSingleton();
  const played: string[] = [];
  m.beginLoading();
  m.playMotion("happy");
  m.playMotion("crying");
  m.register((name) => played.push(name));
  assert.deepEqual(played, ["Crying"]);
  m.playMotion("angry");
  assert.deepEqual(played, ["Crying", "Angry"]);
});

test("캐릭터가 화면에 없을 때(숨김) 온 모션은 나중에 재생하지 않는다", () => {
  const m = new CharacterManagerSingleton();
  const played: string[] = [];
  m.playMotion("happy");
  m.beginLoading();
  m.register((name) => played.push(name));
  m.unregister();
  m.playMotion("angry");
  m.beginLoading();
  m.register((name) => played.push(name));
  assert.deepEqual(played, []);
});

test("불러오다가 내려가면 기억한 모션을 버린다", () => {
  const m = new CharacterManagerSingleton();
  const played: string[] = [];
  m.beginLoading();
  m.playMotion("happy");
  m.unregister();
  m.register((name) => played.push(name));
  assert.deepEqual(played, []);
});
