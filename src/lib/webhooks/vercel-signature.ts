import { createHmac, timingSafeEqual } from "node:crypto";

// Vercel 웹훅 서명(x-vercel-signature) 검증: body 원문의 HMAC-SHA1(hex)과 상수 시간 비교한다.
// 길이가 다르면 timingSafeEqual 이 예외를 던지므로 먼저 걸러 낸다.
export function verifyVercelSignature(body: string, signature: string, secret: string): boolean {
  const expected = createHmac("sha1", secret).update(body).digest("hex");
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}
