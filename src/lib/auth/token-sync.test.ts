import { test } from "node:test";
import assert from "node:assert/strict";
import { decideTokenChange, jwtSubject } from "./token-sync.ts";

const KEY = "byeoldori_access_token";

function fakeJwt(payload: object): string {
  const enc = (o: object) =>
    Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${enc({ alg: "HS256" })}.${enc(payload)}.sig`;
}

const signedIn = { isSignedIn: true, userEmail: "a@example.com" };

test("jwtSubject: payload 의 sub 를 꺼내고 형식이 다르면 null", () => {
  assert.equal(jwtSubject(fakeJwt({ sub: "a@example.com" })), "a@example.com");
  assert.equal(jwtSubject(fakeJwt({ sub: "별도리@example.com" })), "별도리@example.com");
  assert.equal(jwtSubject("not-a-jwt"), null);
  assert.equal(jwtSubject("a.%%%.c"), null);
  assert.equal(jwtSubject(null), null);
});

test("decideTokenChange: 다른 탭에서 토큰이 지워지면 이 탭도 로그아웃", () => {
  assert.equal(
    decideTokenChange({ key: KEY, oldValue: "x", newValue: null }, KEY, signedIn),
    "sign-out",
  );
  // localStorage.clear()
  assert.equal(
    decideTokenChange({ key: null, oldValue: null, newValue: null }, KEY, signedIn),
    "sign-out",
  );
});

test("decideTokenChange: 같은 계정의 토큰 갱신은 무시", () => {
  const t1 = fakeJwt({ sub: "a@example.com", iat: 1 });
  const t2 = fakeJwt({ sub: "a@example.com", iat: 2 });
  assert.equal(
    decideTokenChange({ key: KEY, oldValue: t1, newValue: t2 }, KEY, signedIn),
    "ignore",
  );
});

test("decideTokenChange: 다른 계정으로 바뀌거나 계정을 알 수 없으면 사용자 정보를 다시 불러온다", () => {
  const mine = fakeJwt({ sub: "a@example.com" });
  const other = fakeJwt({ sub: "b@example.com" });
  assert.equal(
    decideTokenChange({ key: KEY, oldValue: mine, newValue: other }, KEY, signedIn),
    "reload-user",
  );
  assert.equal(
    decideTokenChange({ key: KEY, oldValue: mine, newValue: "opaque" }, KEY, signedIn),
    "reload-user",
  );
  // 아직 사용자 정보를 못 불러왔으면 다시 불러온다
  assert.equal(
    decideTokenChange(
      { key: KEY, oldValue: mine, newValue: other },
      KEY,
      { isSignedIn: true, userEmail: null },
    ),
    "reload-user",
  );
});

test("decideTokenChange: 다른 키, 로그인 안 된 탭은 무시", () => {
  assert.equal(
    decideTokenChange({ key: "other", oldValue: "x", newValue: null }, KEY, signedIn),
    "ignore",
  );
  assert.equal(
    decideTokenChange(
      { key: KEY, oldValue: "x", newValue: null },
      KEY,
      { isSignedIn: false, userEmail: null },
    ),
    "ignore",
  );
});
