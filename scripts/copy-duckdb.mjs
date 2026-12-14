// DuckDB-WASM 실행 파일(eh 번들)을 public/duckdb로 복사한다.
// 외부 CDN 의존 없이 같은 도메인에서 제공하기 위해서. 결과물은 git에 올리지 않는다.
import { copyFileSync, mkdirSync, statSync } from "node:fs";
import path from "node:path";

const src = path.join("node_modules", "@duckdb", "duckdb-wasm", "dist");
const dest = path.join("public", "duckdb");
mkdirSync(dest, { recursive: true });
for (const f of ["duckdb-eh.wasm", "duckdb-browser-eh.worker.js"]) {
  copyFileSync(path.join(src, f), path.join(dest, f));
  console.log(`copied ${f} (${(statSync(path.join(dest, f)).size / 1e6).toFixed(1)} MB)`);
}
