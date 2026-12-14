// DuckDB 값 → 화면·검증기가 다루기 쉬운 JSON 값으로 정규화.
// BIGINT·HUGEINT·DECIMAL은 드라이버에 따라 문자열/bigint로 오므로 숫자로 바꾼다.

import type { Cell } from "@/agent/types";

const NUMERIC = /^(TINYINT|SMALLINT|INTEGER|BIGINT|HUGEINT|UTINYINT|USMALLINT|UINTEGER|UBIGINT|UHUGEINT|FLOAT|DOUBLE|REAL|DECIMAL.*|INT\d*|UINT\d*|FLOAT\d*)$/i;

export function isNumericType(type: string): boolean {
  return NUMERIC.test(type.trim());
}

export function normalizeCell(v: unknown, type: string): Cell {
  if (v === null || v === undefined) return null;
  if (typeof v === "bigint") return Number(v);
  if (isNumericType(type)) {
    const n = typeof v === "number" ? v : Number(v);
    return Number.isNaN(n) && typeof v !== "number" ? String(v) : n;
  }
  if (typeof v === "number" || typeof v === "boolean" || typeof v === "string") return v;
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v);
}
