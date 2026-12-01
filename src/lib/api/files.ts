import { apiUpload } from "./client";
import type { FileUploadResponse } from "@/types/api";

// 응답에 URL 이 없으면 업로드 실패로 본다. 빈 URL 을 돌려주면 에디터가 깨진 이미지·첨부를 본문에 넣는다.
function withUrl(res: FileUploadResponse): FileUploadResponse {
  const url = res.url ?? res.imageUrl;
  if (!url) throw new Error("업로드 응답에 파일 주소가 없습니다.");
  return { ...res, url };
}

// 이미지 업로드 (POST /files/image). 백엔드가 url(신) 또는 imageUrl(구)로
// 응답할 수 있으므로 url 필드로 정규화해서 반환한다.
export async function uploadImage(file: File): Promise<FileUploadResponse> {
  const formData = new FormData();
  formData.append("file", file);
  const res = await apiUpload<FileUploadResponse>("files/image", formData);
  return withUrl(res);
}

// 일반 파일 업로드 (POST /files/upload — 확장자 화이트리스트 + 20MB 제한).
// 응답: { url, filename, size, contentType }
export async function uploadFile(file: File): Promise<FileUploadResponse> {
  const formData = new FormData();
  formData.append("file", file);
  const res = await apiUpload<FileUploadResponse>("files/upload", formData);
  return withUrl(res);
}
