import type { Metadata } from "next";
import { NOT_FOUND_METADATA } from "@/lib/seo";
import PostNotFoundClient from "./post-not-found-client";

export const metadata: Metadata = NOT_FOUND_METADATA;

// 없는 글은 HTTP 404. 작성자 본인의 임시저장 글이면 클라이언트가 로그인 토큰으로 받아 보여 준다.
export default function PostNotFound() {
  return <PostNotFoundClient />;
}
