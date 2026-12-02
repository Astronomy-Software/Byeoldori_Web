// 서버 공통 응답 래퍼 — 모든 REST 엔드포인트가 { success, message, data, code } 구조.
// apiFetch가 data를 자동 unwrap 하므로 caller는 보통 이 타입을 직접 다루지 않는다.
export interface ApiResponse<T> {
  success: boolean;
  message: string;
  data: T;
  code?: string | null;
}

// 레거시 별칭 (기존 코드 호환용)
export type BaseResponse<T> = ApiResponse<T>;

// 서버 공통 페이지네이션 응답 (요청/응답 모두 0-based)
export interface PageResponse<T> {
  content: T[];
  page: number; // 0-based 현재 페이지
  size: number;
  totalElements: number;
  totalPages: number;
}

// Auth
export interface LoginRequest {
  email: string;
  password: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresAt: string;
  refreshTokenExpiresAt: string;
}

// apiFetch 자동 unwrap 이후 LoginResponse는 AuthTokens 자체
export type LoginResponse = AuthTokens;

// SignupRequestDto: nickname optional, phone required (생년월일은 수집 중단)
export interface SignUpRequest {
  email: string;
  password: string;
  passwordConfirm: string;
  name: string;
  phone: string;
  nickname?: string;
}

export interface SignUpResponse {
  message: string;
}

// FindEmailRequestDto: name + phone 필수
export interface FindEmailRequest {
  name: string;
  phone: string;
}

export interface FindEmailResponse {
  email: string;
}

export interface ResetPasswordToEmailRequest {
  email: string;
}

// ChangePasswordRequest
export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
  confirmNewPassword: string;
}

// UserMeResponseDto
export interface UserProfile {
  id: number;
  email: string;
  name: string;
  phone: string;
  nickname?: string | null;
  emailVerified: boolean;
  lastLoginAt?: string | null;
  roles: string[];
  createdAt: string;
  updatedAt: string;
  profileImageUrl?: string | null;
  onboardingRequired: boolean;
}

// UserUpdateRequestDto
export interface UpdateUserProfile {
  nickname?: string;
  phone?: string;
}

// 서버 ProfileImageUploadResponse
export interface ProfileImageResponse {
  profileImageUrl: string;
}

// Community — PostSummaryResponse (통합 목록 응답)
export interface PostSummary {
  id: number;
  type: string;
  title: string;
  contentSummary: string;
  authorId: number;
  // 탈퇴 회원·닉네임 미설정(소셜 가입 후 온보딩 건너뜀)이면 서버가 null을 보낸다
  authorNickname: string | null;
  authorProfileImageUrl?: string | null;
  observationSiteId?: number | null;
  viewCount: number;
  likeCount: number;
  commentCount: number;
  createdAt: string;
  liked: boolean;
  score?: number | null;
  thumbnailUrl?: string | null;
}

// 타입별 별칭 (API는 통합 스키마 사용)
export type ReviewPostSummary = PostSummary;
export type EducationPostSummary = PostSummary;

// GET /community/{type}/posts → data: PageResponse<PostSummaryResponse> (0-based)
export type PostResponse = PageResponse<PostSummary>;

export type ReviewPostResponse = PostResponse;
export type EducationPostResponse = PostResponse;

export interface ReviewDto {
  location?: string;
  observationSiteId?: number;
  targets?: string[];
  equipment?: string;
  observationDate?: string;
  score?: number;
}

export interface EducationDto {
  difficulty?: "BEGINNER" | "INTERMEDIATE" | "ADVANCED";
  targets?: string[];
  tags?: string;
  status?: "DRAFT" | "PUBLISHED";
  averageScore?: number;
  // 교육 프로그램(MongoDB) 문서 id. 있으면 별지도에서 해당 프로그램을 실행할 수 있다.
  programId?: string;
}

export interface PostDetailResponse {
  id: number;
  type: string;
  title: string;
  content: string;
  authorId: number;
  authorNickname: string | null;
  authorProfileImageUrl?: string | null;
  createdAt: string;
  updatedAt: string;
  viewCount: number;
  likeCount: number;
  commentCount: number;
  liked: boolean;
  images: string[];
  review?: ReviewDto;
  education?: EducationDto;
}

export interface CreateFreeRequest {
  title: string;
  content: string;
  imageUrls: string[];
}

export interface CreateReviewRequest {
  title: string;
  content: string;
  siteName: string;
  rating: number;
  imageUrls: string[];
  // 등록된 관측지와 연결될 때만 보낸다(관측지 상세의 리뷰 목록·평점에 반영)
  observationSiteId?: number;
}

export interface CreateEducationRequest {
  title: string;
  content: string;
  objectName: string;
  difficulty: string;
  imageUrls: string[];
  // 저작 화면에서 만든 교육 프로그램(MongoDB) id — 게시글과 연결
  programId?: string;
}

// POST /community/{type}/posts → data: { id: <Long> }
export interface CreatedPostId {
  id: number;
}

// Comments — 서버는 트리가 아닌 평면 목록(작성 시각 오름차순)을 준다.
// 대댓글은 parentId/depth로 구분하고, 삭제는 soft delete(deleted=true, 본문 치환)다.
export interface CommentResponse {
  id: number;
  content: string;
  authorId: number;
  authorNickname: string | null;
  authorProfileImageUrl: string | null;
  createdAt: string;
  likeCount: number;
  liked: boolean;
  parentId: number | null;
  depth: number;
  deleted: boolean;
}

// GET /community/posts/{postId}/comments → data: PageResponse<CommentResponse> (0-based)
export type CommentsPageResponse = PageResponse<CommentResponse>;

export interface CreateCommentRequest {
  content: string;
  parentId?: number;
}

// 서버 LikeToggleResponse — 총 좋아요 수 필드명은 likeCount가 아니라 likes다.
export interface LikeToggleResponse {
  liked: boolean;
  likes: number;
}

// Weather — GET /weather/summary
export interface WeatherSummary {
  suitability: number;
  sky: string;
  temperature: number | null;
  nextGoodTime?: string | null;
}

export type ForecastResponse = WeatherSummary;

export interface UltraForecastItem {
  tmef: string;
  t1h: number | null;
  vec: number | null;
  wsd: number | null;
  pty: number | null;
  rn1: number | null;
  reh: number | null;
  sky: number | null;
  suitability: number;
  // 이 값을 받은 발표시각(YYYYMMDDHHmm). 기상청 응답이 늦어 이전 발표 값을 유지한 시각은 이전 발표시각이다. 예전 서버는 보내지 않는다.
  tmfc?: string | null;
}

export interface ShortForecastItem {
  tmef: string;
  tmp: number | null;
  tmx?: number | null;
  tmn?: number | null;
  vec: number | null;
  wsd: number | null;
  sky: number | null;
  pty: number | null;
  pop: number | null;
  pcp?: number | null;
  sno?: number | null;
  reh: number | null;
  suitability: number;
  // 이 값을 받은 발표시각(YYYYMMDDHHmm). 예전 서버는 보내지 않는다.
  tmfc?: string | null;
}

export interface MidForecastItem {
  tmFc: string;
  tmEf: string;
  sky: string | null;
  pre: string | null;
  rnSt: number | null;
  min: number | null;
  max: number | null;
  suitability: number;
}

export interface ForecastData {
  ultraForecastResponse: UltraForecastItem[];
  shortForecastResponse: ShortForecastItem[];
  midCombinedForecastDTO: MidForecastItem[];
}

// Observation Sites — ObservationSiteResponseDto
export interface ObservationSite {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  averageScore?: number | null;
}

// ObservationSiteDetailDto
export interface ObservationSiteDetail {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  reviewCount: number;
  totalLikes: number;
  averageScore: number;
}

// GET /observationsites → data: PageResponse<ObservationSiteResponseDto> (0-based)
export type ObservationSitePage = PageResponse<ObservationSite>;

// ObservationSiteDto (ADMIN 전용 등록/수정 바디)
export interface ObservationSiteRegisterRequest {
  name: string;
  latitude: number;
  longitude: number;
}

export interface ObservationSiteUpdateRequest {
  name?: string;
  latitude?: number;
  longitude?: number;
}

// Saved Sites — /me/saved-sites
export interface SavedSiteResponse {
  savedSiteId: number;
  siteId?: number | null;
  name: string;
  latitude: number;
  longitude: number;
  isCustom: boolean;
}

// Notifications — GET /notifications → data: PageResponse<NotificationResponse> (0-based)
export interface NotificationResponse {
  id: number;
  type: string;
  title: string;
  body: string;
  isRead: boolean;
  createdAt: string;
}

export type NotificationsPageResponse = PageResponse<NotificationResponse>;

// Calendar / Plan — EventResponse
export interface PhotoResponse {
  id: number;
  url: string;
  contentType?: string;
}

export interface PlanDetailDto {
  id: number;
  title: string;
  startAt: string;
  endAt?: string | null;
  targets: string[];
  observationSiteId?: number | null;
  observationSiteName?: string | null;
  lat?: number | null;
  lon?: number | null;
  placeName?: string | null;
  status: string;
  memo?: string | null;
  photos: PhotoResponse[];
  createdAt: string;
  updatedAt: string;
}

export interface MonthDaySummaryDto {
  date: string;
  planned: number;
  completed: number;
  canceled: number;
}

// CreateEventRequest
export interface CreatePlanRequest {
  title: string;
  startAt: string;
  endAt?: string;
  observationSiteId?: number;
  targets?: string[];
  lat?: number;
  lon?: number;
  placeName?: string;
  memo?: string;
  status?: string;
  imageUrls?: string[];
}

// UpdateEventRequest
export interface UpdatePlanRequest {
  title?: string;
  startAt?: string;
  endAt?: string;
  targets?: string[];
  observationSiteId?: number;
  lat?: number;
  lon?: number;
  placeName?: string;
  memo?: string;
  status?: string;
  removeImageIds?: number[];
  addImageUrls?: string[];
}

export interface ObservationCountDto {
  observationCount: number;
}

// Feedback / Evaluation — 서버 EvaluateEducationRequest(score 1~5 필수)
export interface FeedbackRequest {
  score: number;
  pros?: string;
  cons?: string;
}

// File — 백엔드 POST /files/upload · /files/image 응답.
// 실제 필드는 url·filename·size·contentType 4개다.
// imageUrl은 구 백엔드/일부 이미지 엔드포인트 호환용(선택).
export interface FileUploadResponse {
  url: string;
  filename: string;
  size: number;
  contentType: string;
  imageUrl?: string;
}

// Star
export interface ReviewResponse {
  id: number;
  title: string;
  content: string;
  authorNickname: string;
  rating: number;
}

export interface EducationResponse {
  id: number;
  title: string;
  content: string;
  objectName: string;
  difficulty: string;
}

export interface SocialLoginRequest {
  code: string;
  redirectUri: string;
}
