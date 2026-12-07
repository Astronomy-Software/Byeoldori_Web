import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import crypto from "node:crypto";
import { syncBuiltinESMExports } from "node:module";
import { verifyVercelSignature } from "./vercel-signature.ts";

const SECRET = "whsec_test";
const BODY = JSON.stringify({ type: "deployment.succeeded", payload: {} });
const sign = (body: string, secret = SECRET) => createHmac("sha1", secret).update(body).digest("hex");

test("올바른 HMAC-SHA1(hex) 서명은 통과한다", () => {
  assert.equal(verifyVercelSignature(BODY, sign(BODY), SECRET), true);
});

test("본문·비밀이 다르거나 같은 길이의 위조 서명은 거부한다", () => {
  assert.equal(verifyVercelSignature(BODY + " ", sign(BODY), SECRET), false);
  assert.equal(verifyVercelSignature(BODY, sign(BODY, "other"), SECRET), false);
  const forged = sign(BODY).replace(/.$/, (c) => (c === "0" ? "1" : "0"));
  assert.equal(verifyVercelSignature(BODY, forged, SECRET), false);
  assert.equal(verifyVercelSignature(BODY, sign(BODY).toUpperCase(), SECRET), false);
});

test("길이가 다른 서명(빈 값·잘림·멀티바이트)은 예외 없이 거부한다", () => {
  const good = sign(BODY);
  assert.equal(verifyVercelSignature(BODY, "", SECRET), false);
  assert.equal(verifyVercelSignature(BODY, good.slice(0, -1), SECRET), false);
  assert.equal(verifyVercelSignature(BODY, good + "0", SECRET), false);
  // 문자 수는 같지만 바이트 수가 다른 값(Buffer 길이 비교로 걸러야 timingSafeEqual 이 던지지 않는다)
  assert.equal(verifyVercelSignature(BODY, "별" + good.slice(1), SECRET), false);
});

test("같은 길이 비교는 crypto.timingSafeEqual(상수 시간)로 한다", () => {
  const original = crypto.timingSafeEqual;
  let used = 0;
  crypto.timingSafeEqual = ((a: NodeJS.ArrayBufferView, b: NodeJS.ArrayBufferView) => {
    used += 1;
    return original(a, b);
  }) as typeof crypto.timingSafeEqual;
  syncBuiltinESMExports();
  try {
    verifyVercelSignature(BODY, sign(BODY), SECRET);
    verifyVercelSignature(BODY, sign(BODY, "other"), SECRET);
  } finally {
    crypto.timingSafeEqual = original;
    syncBuiltinESMExports();
  }
  assert.equal(used, 2);
});
