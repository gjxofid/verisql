// 에이전트가 보낸 SQL이 읽기 전용 단일 조회문인지 검사한다.
// 브라우저 안 DuckDB라 데이터 유출 위험은 작지만, 파일·URL 읽기 함수와
// 설정 변경을 막아 "조회만 한다"는 약속을 코드로 보장한다.

const FORBIDDEN_KEYWORDS = [
  "insert",
  "update",
  "delete",
  "merge",
  "create",
  "drop",
  "alter",
  "truncate",
  "copy",
  "attach",
  "detach",
  "install",
  "load",
  "pragma",
  "set",
  "reset",
  "export",
  "import",
  "call",
  "checkpoint",
  "vacuum",
  "use",
];

const FORBIDDEN_FUNCTIONS = [
  /\bread_[a-z_]+\s*\(/, // read_csv, read_parquet, read_json, read_text, read_blob ...
  /\bglob\s*\(/,
  /\b(parquet|csv|json)_scan\s*\(/,
  /\bsniff_csv\s*\(/,
  /\bgetenv\s*\(/,
];

/** 문자열·식별자 따옴표 안과 주석을 지운 SQL (키워드 검사용) */
export function stripLiteralsAndComments(sql: string): string {
  let out = "";
  let i = 0;
  while (i < sql.length) {
    const ch = sql[i];
    const next = sql[i + 1];
    if (ch === "-" && next === "-") {
      while (i < sql.length && sql[i] !== "\n") i++;
      out += " ";
      continue;
    }
    if (ch === "/" && next === "*") {
      const end = sql.indexOf("*/", i + 2);
      i = end === -1 ? sql.length : end + 2;
      out += " ";
      continue;
    }
    if (ch === "'" || ch === '"') {
      const quote = ch;
      i++;
      while (i < sql.length) {
        if (sql[i] === quote) {
          if (sql[i + 1] === quote) {
            i += 2;
            continue;
          }
          break;
        }
        i++;
      }
      i++;
      // 식별자는 이름 자리를 남겨 문장 구조가 유지되게 한다
      out += quote === '"' ? " ident " : " '' ";
      continue;
    }
    out += ch;
    i++;
  }
  return out;
}

export class UnsafeSqlError extends Error {}

export function assertReadOnly(sql: string): string {
  const trimmed = sql.trim().replace(/;+\s*$/, "");
  if (!trimmed) throw new UnsafeSqlError("SQL이 비어 있습니다.");
  const bare = stripLiteralsAndComments(trimmed).toLowerCase();

  if (bare.includes(";")) {
    throw new UnsafeSqlError("SQL 문은 하나만 보낼 수 있습니다.");
  }
  const first = bare.trim().split(/\s+/)[0];
  if (first !== "select" && first !== "with" && first !== "from" && first !== "(") {
    throw new UnsafeSqlError("SELECT 또는 WITH로 시작하는 조회문만 실행할 수 있습니다.");
  }
  for (const kw of FORBIDDEN_KEYWORDS) {
    if (new RegExp(`\\b${kw}\\b`).test(bare)) {
      throw new UnsafeSqlError(`조회문에서 허용되지 않는 키워드입니다: ${kw.toUpperCase()}`);
    }
  }
  for (const re of FORBIDDEN_FUNCTIONS) {
    if (re.test(bare)) {
      throw new UnsafeSqlError("파일이나 URL을 읽는 함수는 쓸 수 없습니다. 로드된 테이블만 조회하세요.");
    }
  }
  return trimmed;
}
