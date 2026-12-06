"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { NotFoundView } from "@/components/not-found-view";
import { getPostDetail } from "@/lib/api/community";
import { decidePostRoute } from "@/lib/community/post-route";
import { useAuthStore } from "@/stores/auth-store";
import type { PostDetailResponse } from "@/types/api";
import PostDetailClient from "./post-detail-client";

// 공개 API 가 404 인 글은 HTTP 404 로 응답한다. 다만 작성자 본인의 임시저장 글은
// 로그인 토큰으로 받으면 보이므로, 로그인 상태면 한 번 더 받아 유형이 맞을 때만 상세를 보여 준다.
export default function PostNotFoundClient() {
  const params = useParams<{ type: string; id: string }>();
  const isSignedIn = useAuthStore((s) => s.isSignedIn);
  const [post, setPost] = useState<PostDetailResponse | null>(null);

  useEffect(() => {
    if (!isSignedIn) return;
    if (decidePostRoute(params.type, params.id, null).kind === "not-found") return;
    let cancelled = false;
    getPostDetail(Number(params.id))
      .then((p) => {
        const d = decidePostRoute(params.type, params.id, { kind: "found", post: p });
        if (!cancelled && d.kind === "render" && d.post) setPost(d.post);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isSignedIn, params.type, params.id]);

  return post ? <PostDetailClient initialPost={post} /> : <NotFoundView />;
}
