// 별지도(Stellarium) 한글 폰트를 필요한 글자만 남긴 TTF 로 줄인다(6.2MB → 약 0.6MB).
// 엔진(core_add_font, stb_truetype)은 TTF/OTF 만 읽으므로 WOFF2 가 아니라 TTF 서브셋을 쓴다.
// 남기는 글자: ASCII·라틴·그리스·키릴·기호, KS X 1001 완성형 한글 2,350자,
//              그리고 넘겨준 파일(앱 JS·skyculture ko.po 등)에 실제로 나오는 한글·한자.
//
// 사용법(원본 폰트는 Google Fonts 의 Noto Sans KR Bold 또는 git 기록 f98a3ac 의 파일):
//   npm install --no-save subset-font@2
//   S=public/stellarium
//   node scripts/subset-starmap-font.mjs <원본 NotoSansKR-Bold.ttf> $S/fonts/NotoSansKR-Bold.ttf \
//     $S/js/app.*.js $S/js/chunk-vendors.*.js $S/skydata/skycultures/western/ko.po \
//     $S/skydata/skycultures/western/po/ko.po $S/skydata/landscapes/guereins/description.ko.utf8
import fs from "node:fs";
import subsetFont from "subset-font";

const [src, out, ...sources] = process.argv.slice(2);
const chars = new Set();
const addRange = (a, b) => {
  for (let c = a; c <= b; c++) chars.add(String.fromCodePoint(c));
};
addRange(0x20, 0x7e); // ASCII
addRange(0xa0, 0xff); // Latin-1
addRange(0x100, 0x17f); // Latin Extended-A (별 이름의 발음 구별 기호)
addRange(0x370, 0x3ff); // Greek (바이어 명칭 α β …)
addRange(0x400, 0x4ff); // Cyrillic
addRange(0x2000, 0x206f); // 일반 문장부호(′ ″ … 등)
addRange(0x2100, 0x218f); // 문자형 기호(℃ 등)
addRange(0x2190, 0x21ff); // 화살표
addRange(0x2200, 0x22ff); // 수학 기호
addRange(0x2600, 0x26ff); // 기타 기호(☉ ☽ ♈ …)
addRange(0x3000, 0x303f); // CJK 문장부호
addRange(0x3131, 0x318e); // 한글 호환 자모
// KS X 1001 완성형 한글 2,350자
const dec = new TextDecoder("euc-kr");
for (let hi = 0xb0; hi <= 0xc8; hi++) {
  for (let lo = 0xa1; lo <= 0xfe; lo++) {
    const s = dec.decode(new Uint8Array([hi, lo]));
    if (/^[가-힣]$/.test(s)) chars.add(s);
  }
}
const before = chars.size;
// 실제 데이터·앱이 쓰는 글자(완성형 밖 한글·한자 포함)
for (const f of sources) {
  const text = fs.readFileSync(f, "utf8");
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp >= 0xac00 && cp <= 0xd7a3) chars.add(ch); // 한글 음절
    else if (cp >= 0x4e00 && cp <= 0x9fff) chars.add(ch); // 한자
  }
}
console.log(`base ${before}, with data ${chars.size}`);
const input = fs.readFileSync(src);
const subset = await subsetFont(input, [...chars].join(""), {
  targetFormat: "truetype",
});
fs.writeFileSync(out, subset);
console.log(`${src} ${input.length} -> ${out} ${subset.length}`);
