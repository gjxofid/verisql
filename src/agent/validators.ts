// 결정적 검증기. LLM이 자기 답을 채점하지 않고, 코드가 판정한다.
// 각 검증기는 실패 사유를 에이전트가 고칠 수 있는 문장으로 돌려준다.

import type {
  AnswerSubmission,
  Cell,
  Database,
  QueryResult,
  TableInfo,
  ValidationResult,
  ValidatorId,
} from "./types";
import { assertReadOnly } from "./sqlGuard";

export const MAX_RESULT_ROWS = 5000;
/** 합계 비교 허용 오차 (상대) */
const TOTAL_REL_TOLERANCE = 1e-6;
const NULL_RATIO_LIMIT = 0.5;

function isNumber(v: Cell): v is number {
  return typeof v === "number";
}

export function checkSize(result: QueryResult): ValidationResult {
  if (result.rows.length > MAX_RESULT_ROWS) {
    return {
      id: "size",
      ok: false,
      message: `결과가 ${result.rows.length}행으로 너무 큽니다(최대 ${MAX_RESULT_ROWS}). 집계하거나 범위를 좁히세요.`,
    };
  }
  return { id: "size", ok: true, message: `${result.rows.length}행` };
}

export function checkEmpty(result: QueryResult, sub: AnswerSubmission): ValidationResult {
  if (result.rows.length === 0 && !sub.expect_empty) {
    return {
      id: "empty",
      ok: false,
      message:
        "결과가 비어 있습니다. 필터 값의 철자·대소문자, 날짜 형식과 범위를 sample_rows로 확인하세요. 정말 빈 결과가 정답이면 expect_empty를 true로 제출하세요.",
    };
  }
  return { id: "empty", ok: true, message: "빈 결과 아님" };
}

export function checkFanout(result: QueryResult, tables: TableInfo[]): ValidationResult {
  const largest = Math.max(0, ...tables.map((t) => t.rowCount));
  if (largest > 0 && result.rows.length > largest) {
    return {
      id: "fanout",
      ok: false,
      message: `결과 행 수(${result.rows.length})가 가장 큰 테이블(${largest}행)보다 많습니다. 조인 조건이 빠졌거나 1:N 조인으로 행이 중복됐을 수 있습니다.`,
    };
  }
  return { id: "fanout", ok: true, message: "행 수 정상" };
}

export function checkNulls(result: QueryResult): ValidationResult {
  const n = result.rows.length;
  if (n === 0) return { id: "nulls", ok: true, message: "검사할 행 없음", skipped: true };
  const bad: string[] = [];
  for (const col of result.columns) {
    const nulls = result.rows.filter((r) => r[col.name] === null).length;
    if (nulls === n || (n >= 4 && nulls / n > NULL_RATIO_LIMIT)) {
      bad.push(`${col.name}(${nulls}/${n})`);
    }
  }
  if (bad.length) {
    return {
      id: "nulls",
      ok: false,
      message: `NULL이 지나치게 많은 열: ${bad.join(", ")}. 조인 키 불일치, 형 변환 실패, 빈 집합 집계를 확인하세요.`,
    };
  }
  return { id: "nulls", ok: true, message: "NULL 비율 정상" };
}

export function checkRange(result: QueryResult, sub: AnswerSubmission): ValidationResult {
  const problems: string[] = [];
  for (const col of result.columns) {
    const vals = result.rows.map((r) => r[col.name]).filter(isNumber);
    if (vals.some((v) => !Number.isFinite(v))) problems.push(`${col.name}에 NaN/무한대`);
  }
  for (const name of sub.non_negative_columns ?? []) {
    if (!result.columns.some((c) => c.name === name)) {
      problems.push(`non_negative_columns의 ${name} 열이 결과에 없음`);
      continue;
    }
    const neg = result.rows.filter((r) => isNumber(r[name]) && (r[name] as number) < 0).length;
    if (neg > 0) problems.push(`${name}에 음수 ${neg}개`);
  }
  if (problems.length) {
    return { id: "range", ok: false, message: `값 범위 이상: ${problems.join(", ")}.` };
  }
  return { id: "range", ok: true, message: "값 범위 정상" };
}

export function checkChart(result: QueryResult, sub: AnswerSubmission): ValidationResult {
  const { chart } = sub;
  const names = new Set(result.columns.map((c) => c.name));
  if (chart.type === "table") return { id: "chart", ok: true, message: "표로 표시", skipped: true };
  const missing = [chart.x, ...(chart.y ?? [])].filter((c) => !c || !names.has(c));
  if (!chart.x || !chart.y?.length || missing.length) {
    return {
      id: "chart",
      ok: false,
      message: `차트 열이 결과에 없습니다: ${missing.filter(Boolean).join(", ") || "x 또는 y 누락"}. 결과 열 이름: ${[...names].join(", ")}.`,
    };
  }
  const nonNumeric = chart.y.filter((y) => result.rows.some((r) => r[y] !== null && !isNumber(r[y])));
  if (nonNumeric.length) {
    return { id: "chart", ok: false, message: `y 열은 숫자여야 합니다: ${nonNumeric.join(", ")}.` };
  }
  return { id: "chart", ok: true, message: `${chart.type} 차트` };
}

/**
 * 합계 불변식: 그룹별 결과의 측정값 합 = 그룹 없이 따로 계산한 전체 합.
 * 1:N 조인으로 인한 중복 집계, 그룹 누락, 필터 불일치를 잡는다.
 */
export async function checkTotal(
  result: QueryResult,
  sub: AnswerSubmission,
  db: Database,
): Promise<ValidationResult> {
  if (!sub.measure_column || !sub.total_check_sql) {
    return { id: "total", ok: true, message: "합계 검산 생략 (에이전트가 해당 없음으로 판단)", skipped: true };
  }
  const col = sub.measure_column;
  if (!result.columns.some((c) => c.name === col)) {
    return { id: "total", ok: false, message: `measure_column ${col} 열이 결과에 없습니다.` };
  }
  let check: QueryResult;
  try {
    check = await db.query(assertReadOnly(sub.total_check_sql));
  } catch (e) {
    return { id: "total", ok: false, message: `total_check_sql 실행 실패: ${errorText(e)}` };
  }
  const v = check.rows[0] ? Object.values(check.rows[0])[0] : null;
  if (check.rows.length !== 1 || check.columns.length !== 1 || !isNumber(v)) {
    return {
      id: "total",
      ok: false,
      message: "total_check_sql은 숫자 하나(1행 1열)를 돌려줘야 합니다.",
    };
  }
  const sum = result.rows.reduce((acc, r) => acc + (isNumber(r[col]) ? (r[col] as number) : 0), 0);
  const diff = Math.abs(sum - v);
  const scale = Math.max(1, Math.abs(v));
  if (diff / scale > TOTAL_REL_TOLERANCE) {
    const ratio = v !== 0 ? (sum / v).toFixed(3) : "∞";
    return {
      id: "total",
      ok: false,
      message: `그룹 합(${fmt(sum)})이 전체 합(${fmt(v)})과 다릅니다(비율 ${ratio}). 1:N 조인 뒤 상위 테이블 값을 합쳐 중복 집계했거나, 두 쿼리의 필터가 다를 수 있습니다.`,
    };
  }
  return { id: "total", ok: true, message: `그룹 합 = 전체 합 (${fmt(v)})` };
}

function fmt(n: number): string {
  return Number.isInteger(n) ? n.toLocaleString("en-US") : n.toFixed(4);
}

export function errorText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** 모든 검증 실행. disabled 검증기는 결과를 남기되 통과로 바꾼다(비교 실험용). */
export async function runValidators(
  result: QueryResult,
  sub: AnswerSubmission,
  db: Database,
  tables: TableInfo[],
  enabled: ValidatorId[],
): Promise<ValidationResult[]> {
  // 크기 초과여도 나머지 검사를 모두 돌린다: 조인 폭발은 크기 초과와 함께 오는 경우가 많고,
  // fanout 사유가 크기 사유보다 고칠 방향을 더 정확히 알려준다.
  const list: ValidationResult[] = [
    { id: "execution", ok: true, message: "실행 성공" },
    checkSize(result),
    checkEmpty(result, sub),
    checkFanout(result, tables),
    await checkTotal(result, sub, db),
    checkNulls(result),
    checkRange(result, sub),
    checkChart(result, sub),
  ];
  return list.map((v) =>
    enabled.includes(v.id) || v.ok ? v : { ...v, ok: true, message: `(검사 꺼짐) ${v.message}` },
  );
}
