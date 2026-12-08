// 사진 업로드 입력 근처에 두는 한 줄 안내. 서버는 사진 원본의 촬영 위치(EXIF GPS)를 올린 본인만 볼 수 있게
// 따로 보관하고, 공개되는 사진 파일에서는 지운다(개인정보처리방침 1·3항과 같은 내용).
export const PHOTO_LOCATION_NOTICE =
  "사진에 촬영 위치가 있으면 위치는 따로 보관되고(본인만 확인), 공개되는 사진에서는 지워집니다.";

export function PhotoLocationNotice({ className = "" }: { className?: string }) {
  return <p className={`text-xs text-text-tertiary ${className}`.trim()}>{PHOTO_LOCATION_NOTICE}</p>;
}
