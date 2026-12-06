"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { NotFoundView } from "@/components/not-found-view";
import { getPostDetail } from "@/lib/api/community";
import { decidePostRoute } from "@/lib/community/post-route";
import { useAuthStore } from "@/stores/auth-store";
import type { PostDetailResponse } from "@/types/api";
import PostDetailClient from "./post-detail-client";

interface Draft {
  post: PostDetailResponse;
  // 이 글을 받은 계정과 주소. 지금 로그인한 계정·주소와 같을 때만 보여 준다.
  userId: number;
  type: string;
  id: string;
}

// 공개 API 가 404 인 글은 HTTP 404 로 응답한다. 다만 작성자 본인의 임시저장 글은
// 로그인 토큰으로 받으면 보이므로, 로그인 상태면 한 번 더 받아 유형이 맞을 때만 상세를 보여 준다.
// 로그아웃하거나 다른 계정으로 바뀌면 받은 글을 바로 버린다.
export default function PostNotFoundClient() {
  const params = useParams<{ type: string; id: string }>();
  const isSignedIn = useAuthStore((s) => s.isSignedIn);
  const userId = useAuthStore((s) => s.user?.id ?? null);
  const activeUser = isSignedIn ? userId : null;
  const [draft, setDraft] = useState<Draft | null>(null);

  if (
    draft &&
    (activeUser === null || draft.userId !== activeUser || draft.type !== params.type || draft.id !== params.id)
  ) {
    setDraft(null);
  }

  useEffect(() => {
    if (activeUser === null) return;
    if (decidePostRoute(params.type, params.id, null).kind === "not-found") return;
    let cancelled = false;
    getPostDetail(Number(params.id), { cache: "no-store" })
      .then((p) => {
        const d = decidePostRoute(params.type, params.id, { kind: "found", post: p });
        if (!cancelled && d.kind === "render") {
          setDraft({ post: d.post, userId: activeUser, type: params.type, id: params.id });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [activeUser, params.type, params.id]);

  const visible =
    draft && draft.userId === activeUser && draft.type === params.type && draft.id === params.id;
  return visible ? <PostDetailClient key={`${draft.userId}:${draft.id}`} initialPost={draft.post} /> : <NotFoundView />;
}
