"use client";

import { create } from "zustand";
import {
  getAccessToken,
  setAccessToken,
  clearTokens,
  SESSION_EXPIRED_EVENT,
  ACCESS_TOKEN_KEY,
} from "@/lib/auth/token";
import { decideTokenChange } from "@/lib/auth/token-sync";
import { clearAuthoringDrafts } from "@/lib/authoring-draft";
import { login as apiLogin } from "@/lib/api/auth";
import { getMyProfile, logOut as logoutOnServer } from "@/lib/api/user";
import { ApiError } from "@/lib/api/client";
import { clearReturnPath, rememberReturnPath } from "@/lib/auth/post-login";
import type { UserProfile, LoginRequest, AuthTokens } from "@/types/api";

interface AuthState {
  user: UserProfile | null;
  isSignedIn: boolean;
  isLoading: boolean;
  error: string | null;

  login: (req: LoginRequest) => Promise<void>;
  loginWithSocial: (tokens: AuthTokens) => void;
  logout: () => Promise<void>;
  // 프로필을 불러왔으면 true. 실패(401 포함)면 false — 화면이 오류 상태를 보여 줄 수 있게 한다.
  loadUser: () => Promise<boolean>;
  initAuth: () => void;
}

export const useAuthStore = create<AuthState>((set) => ({
  user: null,
  isSignedIn: false,
  isLoading: false,
  error: null,

  initAuth: () => {
    const token = getAccessToken();
    if (token) {
      set({ isSignedIn: true });
    }
  },

  loginWithSocial: (tokens: AuthTokens) => {
    // refresh는 httpOnly 쿠키로 세팅되므로 body의 refreshToken은 무시하고 access만 저장한다.
    setAccessToken(tokens.accessToken);
    set({ isSignedIn: true });
  },

  login: async (req: LoginRequest) => {
    set({ isLoading: true, error: null });
    try {
      const res = await apiLogin(req);
      // refresh는 httpOnly 쿠키로 세팅되므로 body의 refreshToken은 무시하고 access만 저장한다.
      setAccessToken(res.accessToken);
      set({ isSignedIn: true, isLoading: false });
    } catch (e) {
      set({
        isLoading: false,
        error: e instanceof ApiError ? e.body : "로그인에 실패했습니다.",
      });
      throw e;
    }
  },

  logout: async () => {
    // 서버의 refreshToken 무효화 시도 (실패해도 클라이언트 토큰은 지운다)
    try {
      await logoutOnServer();
    } catch {
      // 이미 만료된 토큰 등 — 로컬 정리만 진행
    }
    clearTokens();
    // 직접 로그아웃했다면 다음 로그인은 /home에서 시작한다.
    clearReturnPath();
    // 공용 PC에서 다음 사람이 앞사람의 저작 초안을 보지 않도록 지운다.
    try {
      clearAuthoringDrafts(localStorage);
    } catch {
      // 저장소 접근 불가 — 무시
    }
    set({ user: null, isSignedIn: false });
  },

  loadUser: async () => {
    try {
      const res = await getMyProfile();
      set({ user: res, isSignedIn: true });
      return true;
    } catch (e) {
      // 401만 실제 세션 만료 — 네트워크 오류·5xx는 로그아웃하지 않는다
      if (e instanceof ApiError && e.status === 401) {
        rememberCurrentPath();
        clearTokens();
        set({ user: null, isSignedIn: false });
      }
      return false;
    }
  },
}));

// 세션이 만료되면 다시 로그인한 뒤 보던 화면으로 돌아온다.
function rememberCurrentPath() {
  if (typeof window === "undefined") return;
  rememberReturnPath(window.location.pathname + window.location.search);
}

// apiFetch에서 refresh가 실패하면(세션 만료) 로그인 상태를 내린다.
// AuthGuard는 isSignedIn=false를 보고 /login으로 이동한다.
if (typeof window !== "undefined") {
  window.addEventListener(SESSION_EXPIRED_EVENT, () => {
    const { isSignedIn, user } = useAuthStore.getState();
    // 이미 로그아웃 상태면(비로그인 사용자의 401 등) 할 일이 없다.
    if (!isSignedIn && !user) return;
    rememberCurrentPath();
    useAuthStore.setState({ user: null, isSignedIn: false });
  });

  // 다른 탭에서 로그아웃하거나 다른 계정으로 로그인하면 이 탭의 상태도 맞춘다.
  window.addEventListener("storage", (e) => {
    if (e.storageArea && e.storageArea !== localStorage) return;
    const { isSignedIn, user, loadUser } = useAuthStore.getState();
    const action = decideTokenChange(e, ACCESS_TOKEN_KEY, {
      isSignedIn,
      userEmail: user?.email ?? null,
    });
    if (action === "sign-out") {
      // 직접 로그아웃한 것이므로 복귀 경로는 남기지 않는다.
      useAuthStore.setState({ user: null, isSignedIn: false });
    } else if (action === "reload-user") {
      // 이전 계정 정보가 화면에 섞이지 않도록 먼저 비우고 다시 불러온다.
      useAuthStore.setState({ user: null });
      void loadUser();
    }
  });
}
