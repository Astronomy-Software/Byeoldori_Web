#!/usr/bin/env bash
# Cloudflare 용으로 빌드한 Worker 를 로컬(workerd)에서 실제로 띄워 주요 응답을 확인한다. 배포하지 않으며 시크릿도 필요 없다.
#   npm run cf:build && bash scripts/cf-smoke.sh
# 왜: 빌드·업로드는 성공했는데 실행하면 SSR 이 전부 500 나던 회귀(open-next.config.ts 주석)는 빌드와 단위 테스트로 잡히지 않는다.
set -uo pipefail
PORT="${CF_SMOKE_PORT:-8787}"
BASE="http://127.0.0.1:$PORT"
LOG="${CF_SMOKE_LOG:-cf-smoke.log}"
BODY="$(mktemp)"

npx opennextjs-cloudflare preview --port "$PORT" --ip 127.0.0.1 > "$LOG" 2>&1 &
PID=$!
cleanup() { kill "$PID" 2>/dev/null; pkill -P "$PID" 2>/dev/null; pkill workerd 2>/dev/null; rm -f "$BODY"; }
trap cleanup EXIT

for _ in $(seq 1 90); do
  curl -s -o /dev/null --max-time 5 "$BASE/robots.txt" && break
  kill -0 "$PID" 2>/dev/null || { echo "Worker 가 뜨지 않았다"; tail -40 "$LOG"; exit 1; }
  sleep 2
done

FAIL=0
# check <경로> <기대 상태> <기대 content-type 앞부분> <본문에 있어야 할 문자열(없으면 -)> <최소 크기(바이트)>
check() {
  local out code type size
  out=$(curl -s -o "$BODY" --max-time 40 -w '%{http_code}|%{content_type}|%{size_download}' "$BASE$1")
  IFS='|' read -r code type size <<< "$out"
  local why=""
  [ "$code" = "$2" ] || why="상태 $code(기대 $2)"
  [[ "$type" == "$3"* ]] || why="$why 형식 '$type'(기대 $3)"
  [ "$4" = "-" ] || grep -q -- "$4" "$BODY" || why="$why 본문에 '$4' 없음"
  [ "${size:-0}" -ge "$5" ] || why="$why 크기 $size(최소 $5)"
  if [ -n "$why" ]; then echo "FAIL $1: $why"; FAIL=1; else echo "ok   $1 $code $type $size"; fi
}

# 미리 만들어 둔 페이지
check / 200 text/html '별도리' 5000
check /starmap 200 text/html '/stellarium/index.html' 5000
check /privacy 200 text/html '개인정보' 5000
check /terms 200 text/html '약관' 5000
# 그 밖의 앱 화면(로그인·관측지·커뮤니티)과 요청마다 렌더링하는 화면
check /login 200 text/html '별도리' 5000
check /community 200 text/html '별도리' 5000
check /observatory 200 text/html '별도리' 5000
check /observatory/1 200 text/html '별도리' 5000
# 글 상세는 실제로 있는 글이어야 200 이다(없는 글은 404). 공개 API(운영) 데이터를 쓰므로 사이트맵에 실린 글 하나를 고른다.
POST_PATH=$(curl -s --max-time 40 "$BASE/sitemap.xml" | grep -oE 'https://byeoldori\.com/community/(review|program|free)/[0-9]+' | head -1 | sed 's#^https://byeoldori\.com##')
if [ -n "$POST_PATH" ]; then
  check "$POST_PATH" 200 text/html '별도리' 5000
else
  echo "FAIL 사이트맵에 글 주소가 없어 글 상세를 확인하지 못했다"; FAIL=1
fi
# 없는 글·관측지는 404(빈 200 이 아니어야 한다)
check /community/free/999999999 404 text/html '-' 1000
check /observatory/999999999 404 text/html '-' 1000
check /no-such-page 404 text/html '-' 1000
# 메타데이터·정적 파일·이미지
check /sitemap.xml 200 application/xml 'https://byeoldori.com' 200
check /robots.txt 200 text/plain 'sitemap.xml' 50
check /og-image.jpg 200 image/jpeg '-' 10000
check '/_next/image?url=%2Fog-image.jpg&w=640&q=75' 200 image/ '-' 10000
check /live2d/byeoldori/byeoldori.model3.json 200 application/json 'Moc' 100

# 페이지가 참조하는 JS·CSS 가 실제로 받아지는지
curl -s --max-time 40 "$BASE/login" > "$BODY"
ASSETS=$(grep -oE '/_next/static/[^"\\ ]+\.(js|css)' "$BODY" | sort -u | head -12)
[ -n "$ASSETS" ] || { echo "FAIL /login 에 정적 파일 참조가 없다"; FAIL=1; }
for a in $ASSETS; do
  code=$(curl -s -o /dev/null --max-time 20 -w '%{http_code}' "$BASE$a")
  [ "$code" = "200" ] || { echo "FAIL $a 상태 $code"; FAIL=1; }
done
echo "정적 파일 $(echo "$ASSETS" | wc -l)개 확인"

# 보안 헤더가 그대로 붙는지
HEADERS=$(curl -s -I --max-time 20 "$BASE/login" | tr -d '\r' | tr 'A-Z' 'a-z')
for h in content-security-policy x-frame-options x-content-type-options; do
  echo "$HEADERS" | grep -q "^$h:" || { echo "FAIL /login 응답에 $h 헤더가 없다"; FAIL=1; }
done

if grep -nE "ChunkLoadError|Failed to load chunk|Uncaught|TypeError|ReferenceError" "$LOG" | head -10 | grep .; then
  echo "FAIL Worker 로그에 실행 오류가 있다(위 줄)"
  FAIL=1
fi
[ "$FAIL" -eq 0 ] && echo "Cloudflare 실행 확인 통과" || { echo "--- Worker 로그 끝부분"; tail -40 "$LOG"; }
exit "$FAIL"
