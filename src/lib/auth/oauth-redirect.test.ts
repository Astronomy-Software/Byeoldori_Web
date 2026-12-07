import { test, afterEach } from "node:test";
import assert from "node:assert/strict";
import { installBrowserEnv } from "../../../tests/support/browser-env.mjs";
import { getOAuthRedirectUri } from "./oauth-redirect.ts";

const ORIGINAL = process.env.NEXT_PUBLIC_SITE_URL;
afterEach(() => {
  if (ORIGINAL === undefined) delete process.env.NEXT_PUBLIC_SITE_URL;
  else process.env.NEXT_PUBLIC_SITE_URL = ORIGINAL;
});

test("배포 환경에서는 현재 주소(www·프리뷰·임의 호스트)와 관계없이 canonical 도메인으로 고정한다", () => {
  process.env.NEXT_PUBLIC_SITE_URL = "https://byeoldori.app";
  for (const href of [
    "https://www.byeoldori.app/login",
    "https://byeoldori-git-feature.vercel.app/login",
    "https://evil.example/login",
  ]) {
    installBrowserEnv(href);
    assert.equal(getOAuthRedirectUri("google"), "https://byeoldori.app/auth/google/callback");
  }
});

test("canonical 값 끝의 슬래시·공백은 정리한다", () => {
  process.env.NEXT_PUBLIC_SITE_URL = "  https://byeoldori.app///  ";
  installBrowserEnv("https://www.byeoldori.app/login");
  assert.equal(getOAuthRedirectUri("kakao"), "https://byeoldori.app/auth/kakao/callback");
});

test("로컬 개발(localhost·127.0.0.1·[::1])은 실제 origin 으로 돌아온다", () => {
  process.env.NEXT_PUBLIC_SITE_URL = "https://byeoldori.app";
  for (const origin of ["http://localhost:3000", "http://127.0.0.1:3000", "http://[::1]:3000"]) {
    installBrowserEnv(`${origin}/login`);
    assert.equal(getOAuthRedirectUri("naver"), `${origin}/auth/naver/callback`);
  }
});

test("canonical 이 없으면 현재 origin 을 쓴다", () => {
  delete process.env.NEXT_PUBLIC_SITE_URL;
  installBrowserEnv("https://byeoldori.test/login");
  assert.equal(getOAuthRedirectUri("google"), "https://byeoldori.test/auth/google/callback");
});
