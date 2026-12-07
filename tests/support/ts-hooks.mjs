// 테스트 전용 모듈 훅: 앱 코드(src/**)를 node --test 에서 그대로 불러오기 위한 최소 장치.
// - "@/..." 경로 별칭(tsconfig paths)과 확장자 없는 상대 import 를 src 안의 .ts/.tsx 로 풀어 준다.
// - src 의 .ts/.tsx 는 TypeScript transpileModule 로 변환한다(생성자 매개변수 속성처럼
//   Node 의 타입 제거만으로는 실행되지 않는 문법이 있다).
// 정적 import 는 이 훅이 등록되기 전에 해석되므로, 테스트에서는 이 파일을 import 한 뒤
// 대상 모듈을 `await import(...)` 로 불러온다.
import { registerHooks } from "node:module";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import ts from "typescript";

const SRC_DIR = fileURLToPath(new URL("../../src/", import.meta.url));
const CANDIDATE_SUFFIXES = ["", ".ts", ".tsx", "/index.ts", "/index.tsx"];

function isFile(p) {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
}

function findSourceFile(base) {
  for (const suffix of CANDIDATE_SUFFIXES) {
    const candidate = base + suffix;
    if (isFile(candidate)) return candidate;
  }
  return null;
}

function isInsideSrc(filePath) {
  const rel = path.relative(SRC_DIR, filePath);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

registerHooks({
  resolve(specifier, context, nextResolve) {
    let base = null;
    if (specifier.startsWith("@/")) {
      base = path.join(SRC_DIR, specifier.slice(2));
    } else if (
      (specifier.startsWith("./") || specifier.startsWith("../")) &&
      context.parentURL?.startsWith("file:")
    ) {
      const parentPath = fileURLToPath(context.parentURL);
      if (isInsideSrc(parentPath)) {
        base = path.resolve(path.dirname(parentPath), specifier);
      }
    }
    if (base) {
      const file = findSourceFile(base);
      if (file) return { url: pathToFileURL(file).href, shortCircuit: true };
    }
    return nextResolve(specifier, context);
  },
  load(url, context, nextLoad) {
    if (url.startsWith("file:") && /\.tsx?$/.test(url)) {
      const filePath = fileURLToPath(url);
      if (isInsideSrc(filePath) && !/\.test\.tsx?$/.test(filePath)) {
        const { outputText } = ts.transpileModule(readFileSync(filePath, "utf8"), {
          fileName: filePath,
          compilerOptions: {
            module: ts.ModuleKind.ESNext,
            target: ts.ScriptTarget.ES2022,
            jsx: ts.JsxEmit.ReactJSX,
            isolatedModules: true,
          },
        });
        return { format: "module", source: outputText, shortCircuit: true };
      }
    }
    return nextLoad(url, context);
  },
});
